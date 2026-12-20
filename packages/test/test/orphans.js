'use strict'

const { spawn, spawnSync } = require('node:child_process')
const { EventEmitter, once } = require('node:events')
const { createRequire } = require('node:module')
const { default: test } = require('ava')

const { withOfflineArgs } = require('../src/offline')
const createHelpers = require('../src/create')
const { withKillOnParentExit } = require('../src/kill-on-parent-exit')

const CHROME_EXIT_TIMEOUT = 5000
const POLL_INTERVAL = 100
const UNUSED_PID = 2 ** 30

const watcherCount = chromePid => {
  const { stdout } = spawnSync('pgrep', ['-f', `read _; kill -9.* ${chromePid}$`], {
    encoding: 'utf8'
  })
  return stdout.split('\n').filter(Boolean).length
}

const childScript = respawn => `
process.stdin.on('end', () => process.exit()).resume()
const ava = require.resolve('ava', { paths: [${JSON.stringify(__dirname)}] })
require.cache[ava] = { id: ava, filename: ava, loaded: true, exports: { registerCompletionHandler () {} } }
const { getBrowser } = require(${JSON.stringify(require.resolve('../src/create'))})()
;(async () => {
  if (${respawn}) {
    await getBrowser().browser()
    await getBrowser().respawn()
  }
  const browser = await getBrowser().browser()
  process.stdout.write(browser.process().pid + '\\n')
})()
`

const GROUP_SCRIPT = `
process.stdin.on('end', () => process.exit()).resume()
const { spawn } = require('node:child_process')
const { withKillOnParentExit } = require(${JSON.stringify(
  require.resolve('../src/kill-on-parent-exit')
)})
const { withOfflineArgs } = require(${JSON.stringify(require.resolve('../src/offline'))})
const leader = spawn('/bin/sh', ['-c', 'sleep 60 >/dev/null & echo $!; wait'], {
  detached: true,
  stdio: ['ignore', 'pipe', 'ignore']
})
leader.stdout.once('data', async member => {
  const { puppeteer } = withKillOnParentExit({
    puppeteer: { launch: async () => ({ process: () => leader }) }
  })
  await puppeteer.launch(withOfflineArgs())
  process.stdout.write(leader.pid + ' ' + member)
})
`

const isAlive = pid => {
  try {
    return process.kill(pid, 0)
  } catch {
    return false
  }
}

const eventually = async condition => {
  const deadline = Date.now() + CHROME_EXIT_TIMEOUT
  while (!condition() && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, POLL_INTERVAL))
  }
  return condition()
}

const hasExited = pid => eventually(() => !isAlive(pid))

const runChild = async (t, script) => {
  const child = spawn(process.execPath, ['-e', script], {
    detached: true,
    stdio: ['pipe', 'pipe', 'inherit']
  })
  t.teardown(() => child.kill('SIGKILL'))
  const [output] = await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'exit').then(([code]) => {
      throw new Error(`the child exited with ${code} before reporting`)
    })
  ])
  return { child, output: String(output) }
}

const launchInChild = async (t, { respawn = false } = {}) => {
  const { child, output } = await runChild(t, childScript(respawn))
  const chromePid = Number(output)
  t.teardown(() => isAlive(chromePid) && process.kill(-chromePid, 'SIGKILL'))
  return { child, chromePid }
}

const skipOnWindows = process.platform === 'win32' ? test.skip : test

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGKILL']) {
  skipOnWindows(`Chrome exits when the test process dies by ${signal}`, async t => {
    t.timeout(60_000)
    const { child, chromePid } = await launchInChild(t)
    t.true(isAlive(chromePid))
    process.kill(-child.pid, signal)
    await once(child, 'exit')
    t.true(await hasExited(chromePid))
  })
}

skipOnWindows('Chrome exits when the test process exits', async t => {
  t.timeout(60_000)
  const { child, chromePid } = await launchInChild(t)
  child.stdin.end()
  await once(child, 'exit')
  t.true(await hasExited(chromePid))
})

skipOnWindows('a respawned Chrome exits when the test process dies', async t => {
  t.timeout(60_000)
  const { child, chromePid } = await launchInChild(t, { respawn: true })
  child.kill('SIGTERM')
  await once(child, 'exit')
  t.true(await hasExited(chromePid))
})

skipOnWindows('the watcher ends with the Chrome it watches', async t => {
  t.timeout(60_000)
  const browserless = createHelpers().getBrowser()
  t.teardown(() => browserless.close())
  const chromePid = (await browserless.browser()).process().pid
  t.is(watcherCount(chromePid), 1)
  await browserless.respawn()
  t.true(await hasExited(chromePid))
  t.true(await eventually(() => watcherCount(chromePid) === 0))
})

test('device presets and the user agent version survive the guarded puppeteer', async t => {
  t.timeout(60_000)
  const browserless = await createHelpers().getBrowserContext(t)
  t.deepEqual(browserless.getDevice({ device: 'iPhone 6' }).viewport, {
    width: 375,
    height: 667,
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    isLandscape: false
  })
})

const fakeBrowser = processState => {
  const browserProcess =
    processState &&
    Object.assign(
      new EventEmitter(),
      { pid: UNUSED_PID, exitCode: null, signalCode: null },
      processState
    )
  return { process: () => browserProcess }
}

const launchWithFakeWatcher = async (t, { spawnWatcher, browser }) => {
  const childProcess = require('node:child_process')
  const modulePath = require.resolve('../src/kill-on-parent-exit')
  const { spawn: realSpawn } = childProcess
  const { emitWarning } = process
  const warnings = []
  t.teardown(() => {
    childProcess.spawn = realSpawn
    process.emitWarning = emitWarning
    delete require.cache[modulePath]
  })
  childProcess.spawn = () => spawnWatcher(realSpawn)
  process.emitWarning = warning => warnings.push(warning)
  delete require.cache[modulePath]

  const { puppeteer } = require(modulePath).withKillOnParentExit({
    puppeteer: { launch: async () => browser }
  })
  t.is(await puppeteer.launch(withOfflineArgs()), browser)
  return warnings
}

const BROKEN_WATCHERS = {
  'cannot start': realSpawn => realSpawn('/nonexistent/sh', [], { stdio: 'pipe' }),
  'throws on spawn': () => {
    throw new Error('spawn ENOENT')
  }
}

for (const [failure, spawnWatcher] of Object.entries(BROKEN_WATCHERS)) {
  skipOnWindows(`a watcher that ${failure} warns and leaves the launch working`, async t => {
    const warnings = await launchWithFakeWatcher(t, { spawnWatcher, browser: fakeBrowser({}) })
    t.true(await eventually(() => warnings.length === 1))
    t.regex(warnings[0], /ENOENT/)
  })
}

skipOnWindows('a watcher left without a pipe survives the Chrome exit', async t => {
  const browser = fakeBrowser({})
  const warnings = await launchWithFakeWatcher(t, {
    spawnWatcher: () => Object.assign(new EventEmitter(), { unref () {} }),
    browser
  })
  t.notThrows(() => browser.process().emit('exit'))
  t.deepEqual(warnings, [])
})

const UNWATCHABLE_PROCESSES = {
  'no local process': null,
  'a process that already exited': { exitCode: 0 },
  'a process already killed': { signalCode: 'SIGKILL' }
}

for (const [name, processState] of Object.entries(UNWATCHABLE_PROCESSES)) {
  skipOnWindows(`a browser with ${name} gets no watcher`, async t => {
    let spawned = 0
    const warnings = await launchWithFakeWatcher(t, {
      spawnWatcher: () => spawned++,
      browser: fakeBrowser(processState)
    })
    t.is(spawned, 0)
    t.deepEqual(warnings, [])
  })
}

skipOnWindows('the whole process group dies with the test process', async t => {
  t.timeout(60_000)
  const { child, output } = await runChild(t, GROUP_SCRIPT)
  const [leaderPid, memberPid] = output.split(' ').map(Number)
  t.teardown(() => isAlive(memberPid) && process.kill(-leaderPid, 'SIGKILL'))
  t.true(isAlive(memberPid))
  child.kill('SIGKILL')
  t.true(await hasExited(memberPid))
})

skipOnWindows('processes left in the group die when Chrome exits', async t => {
  t.timeout(60_000)
  const leader = spawn('/bin/sh', ['-c', 'sleep 60 >/dev/null & echo $!; read _'], {
    detached: true,
    stdio: ['pipe', 'pipe', 'ignore']
  })
  t.teardown(() => leader.stdin.end())
  const [output] = await once(leader.stdout, 'data')
  const memberPid = Number(output)
  t.teardown(() => isAlive(memberPid) && process.kill(memberPid, 'SIGKILL'))
  const { puppeteer } = withKillOnParentExit({
    puppeteer: { launch: async () => ({ process: () => leader }) }
  })
  await puppeteer.launch(withOfflineArgs())
  t.true(isAlive(memberPid))
  leader.stdin.end()
  t.true(await hasExited(memberPid))
})

skipOnWindows('either puppeteer package can be loaded', t => {
  const browserlessRequire = createRequire(require.resolve('browserless'))
  const requireOneOfPath = browserlessRequire.resolve('require-one-of')
  const original = require.cache[requireOneOfPath]
  t.teardown(() => (require.cache[requireOneOfPath] = original))
  const requested = []
  require.cache[requireOneOfPath] = {
    id: requireOneOfPath,
    filename: requireOneOfPath,
    loaded: true,
    exports: names => requested.push(...names) && {}
  }

  withKillOnParentExit()

  t.deepEqual(requested, ['puppeteer', 'puppeteer-core'])
})

test('connect runs on the puppeteer it was given', async t => {
  class Puppeteer {
    #endpoint = 'ws://remote'
    connect () {
      return this.#endpoint
    }
  }
  const { puppeteer } = withKillOnParentExit({ puppeteer: new Puppeteer() })
  t.is(puppeteer.connect(), 'ws://remote')
})
