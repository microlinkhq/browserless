'use strict'

const { existsSync, mkdtempSync, readlinkSync, rmSync } = require('fs')
const { withOfflineArgs } = require('@browserless/test/offline')
const { setTimeout: delay } = require('timers/promises')
const { spawn, spawnSync } = require('child_process')
const { once } = require('events')
const { default: test } = require('ava')
const { tmpdir } = require('os')
const path = require('path')
const vm = require('vm')
const v8 = require('v8')

const withSingletonDirCleanup = require('../src/singleton-dir')
const driver = require('../src/driver')

v8.setFlagsFromString('--expose-gc')
const collectGarbage = vm.runInNewContext('gc')

const WAIT_STEP = 50
const WAIT_LIMIT = 10_000

const userDataDirOf = browser =>
  browser
    .process()
    .spawnargs.find(arg => arg.startsWith('--user-data-dir='))
    .split('=')[1]

const singletonDirOf = browser =>
  path.dirname(readlinkSync(path.join(userDataDirOf(browser), 'SingletonSocket')))

const waitFor = async condition => {
  for (let waited = 0; waited < WAIT_LIMIT; waited += WAIT_STEP) {
    const value = condition()
    if (value) return value
    await delay(WAIT_STEP)
  }
}

const isGone = dir => waitFor(() => !existsSync(dir))

const FAKE_CHROME = `
  const { mkdirSync, symlinkSync, writeFileSync } = require('fs')
  const { hostname } = require('os')
  const [profile, dir, owner, files] = process.argv.slice(1)
  const owners = {
    self: hostname() + '-' + process.pid,
    'another process': hostname() + '-9' + process.pid,
    'another host': 'other-' + hostname() + '-' + process.pid
  }
  mkdirSync(dir)
  for (const file of files.split(',')) writeFileSync(dir + '/' + file, '')
  symlinkSync(owners[owner], profile + '/SingletonLock')
  symlinkSync(dir + '/SingletonSocket', profile + '/SingletonSocket')
  process.stdout.write('ready')
  setInterval(() => {}, 1000)
`

const createRoot = t => {
  const root = mkdtempSync(path.join(tmpdir(), 'singleton-dir-'))
  t.teardown(() => rmSync(root, { recursive: true, force: true }))
  return root
}

const startFakeChrome = async (
  t,
  {
    files = ['SingletonSocket', 'SingletonCookie'],
    owner = 'self',
    flags = profile => [`--user-data-dir=${profile}`],
    run = withSingletonDirCleanup,
    settle = () => {},
    isReady = child => once(child.stdout, 'data')
  } = {}
) => {
  const profile = createRoot(t)
  const dir = path.join(createRoot(t), 'chrome')
  const args = [profile, dir, owner, files.join(','), ...flags(profile)]
  const deleteProfile = () => rmSync(profile, { recursive: true, force: true })
  let child
  await run(async () => {
    child = spawn(process.execPath, ['-e', FAKE_CHROME, '--', ...args])
    child.once('exit', deleteProfile)
    t.teardown(() => child.kill('SIGKILL'))
    await isReady(child)
    settle()
  }).catch(() => {})
  const kill = async () => {
    const exited = once(child, 'exit')
    child.kill('SIGKILL')
    await exited
  }
  return { child, dir, kill, deleteProfile }
}

for (const [how, stop] of [
  ['killed by a forced close', browser => driver.close(browser, { force: true })],
  ['killed by a signal', browser => browser.process().kill('SIGKILL')],
  ['closed', browser => driver.close(browser)]
]) {
  test(`a browser ${how} leaves no temp folder`, async t => {
    const browser = await driver.spawn(withOfflineArgs())
    const dir = singletonDirOf(browser)
    t.true(existsSync(dir))

    await stop(browser)

    t.true(await isGone(dir))
  })
}

for (const [when, launch] of [
  ['with its browser open', 'await driver.spawn(withOfflineArgs({ userDataDir }))'],
  ['during a launch', 'driver.spawn(withOfflineArgs({ userDataDir, puppeteer: neverSettles }))']
]) {
  test(`a process that exits ${when} leaves no temp folder`, async t => {
    const userDataDir = createRoot(t)
    const script = `
      const { readlinkSync, rmSync } = require('fs')
      const userDataDir = ${JSON.stringify(userDataDir)}
      const socketLink = userDataDir + '/SingletonSocket'
      process.on('exit', () => rmSync(socketLink, { force: true }))
      const { withOfflineArgs } = require('@browserless/test/offline')
      const { setTimeout: delay } = require('timers/promises')
      const puppeteer = require('puppeteer')
      const driver = require('./src/driver')
      const neverSettles = {
        launch: opts => puppeteer.launch(withOfflineArgs(opts)) && new Promise(() => {})
      }
      const readSocket = async () => {
        for (let waited = 0; waited < ${WAIT_LIMIT}; waited += 5) {
          try { return readlinkSync(socketLink) } catch { await delay(5) }
        }
        process.exit(1)
      }
      const run = async () => {
        ${launch}
        process.stdout.write(await readSocket(), () => process.exit(0))
      }
      run()
    `
    const { stdout } = spawnSync(process.execPath, ['-e', script], {
      cwd: path.join(__dirname, '..'),
      encoding: 'utf8'
    })

    t.is(path.basename(stdout), 'SingletonSocket')
    t.true(await isGone(path.dirname(stdout)))
  })
}

test('a process that exits in the same tick as the launch leaves no temp folder', t => {
  const profile = createRoot(t)
  const dir = path.join(createRoot(t), 'chrome')
  const script = `
    const withSingletonDirCleanup = require('./src/singleton-dir')
    const { spawn } = require('child_process')
    const { existsSync } = require('fs')
    withSingletonDirCleanup(() => {
      const child = spawn(process.execPath, process.argv.slice(1))
      process.on('exit', () => child.kill('SIGKILL'))
      const deadline = Date.now() + ${WAIT_LIMIT}
      while (!existsSync(${JSON.stringify(profile)} + '/SingletonSocket') && Date.now() < deadline);
      process.exit(existsSync(${JSON.stringify(dir)}) ? 0 : 1)
    })
  `
  const fakeChromeArgs = [
    '-e',
    FAKE_CHROME,
    '--',
    profile,
    dir,
    'self',
    'SingletonSocket,SingletonCookie',
    `--user-data-dir=${profile}`
  ]
  const { status } = spawnSync(process.execPath, ['-e', script, '--', ...fakeChromeArgs], {
    cwd: path.join(__dirname, '..')
  })

  t.is(status, 0)
  t.false(existsSync(dir))
})

for (const [what, launch, message] of [
  ['failed launch', "async () => { throw new Error('launch failed') }", /launch failed/],
  [
    'process that fails to start',
    "async () => { require('child_process').spawn('/does/not/exist') }",
    /ENOENT/
  ]
]) {
  test(`a ${what} that nobody handles is still reported`, t => {
    const script = `require('./src/singleton-dir')(${launch})`
    const { status, stderr } = spawnSync(process.execPath, ['-e', script], {
      cwd: path.join(__dirname, '..'),
      encoding: 'utf8'
    })

    t.is(status, 1)
    t.regex(stderr, message)
  })
}

test('a browser that could not be killed at first leaves no temp folder', async t => {
  const { child, dir, kill, deleteProfile } = await startFakeChrome(t)
  child.once('error', () => {})
  child.emit('error', new Error('kill EPERM'))

  deleteProfile()
  await kill()

  t.false(existsSync(dir))
})

test('a launch that times out leaves no temp folder', async t => {
  const userDataDir = createRoot(t)
  const socketLink = path.join(userDataDir, 'SingletonSocket')

  await t.throwsAsync(driver.spawn(withOfflineArgs({ timeout: 1, userDataDir })))

  const dir = await waitFor(() => {
    try {
      return path.dirname(readlinkSync(socketLink))
    } catch {}
  })
  t.truthy(dir)
  t.true(await isGone(dir))
})

test('the folder stays while its browser runs', async t => {
  const { dir, kill } = await startFakeChrome(t)
  t.true(existsSync(path.join(dir, 'SingletonSocket')))

  await kill()

  t.false(existsSync(dir))
})

for (const [outcome, settle] of [
  ['succeeded', () => {}],
  [
    'failed',
    () => {
      throw new Error('launch failed')
    }
  ]
]) {
  test(`a browser that hangs while quitting leaves no temp folder after a launch that ${outcome}`, async t => {
    const { dir, kill, deleteProfile } = await startFakeChrome(t, { settle })

    deleteProfile()
    await kill()

    t.false(existsSync(dir))
  })
}

test('a browser that creates its folder after the launch settles leaves no temp folder', async t => {
  const { child, dir, kill } = await startFakeChrome(t, { isReady: () => {} })
  await once(child.stdout, 'data')

  await kill()

  t.false(existsSync(dir))
})

test('a folder that holds anything else is kept', async t => {
  const { dir, kill } = await startFakeChrome(t, { files: ['SingletonSocket', 'notes.txt'] })

  await kill()

  t.true(existsSync(path.join(dir, 'notes.txt')))
})

for (const owner of ['another process', 'another host']) {
  test(`the folder of a browser from ${owner} on the same profile is kept`, async t => {
    const { dir, kill } = await startFakeChrome(t, { owner })

    await kill()

    t.true(existsSync(path.join(dir, 'SingletonSocket')))
  })
}

test('the last profile wins when it is given twice, as in Chrome', async t => {
  const { dir, kill } = await startFakeChrome(t, {
    flags: profile => ['--user-data-dir=/does/not/exist', `--user-data-dir=${profile}`]
  })

  await kill()

  t.false(existsSync(dir))
})

test('a process without a profile is ignored', async t => {
  const { dir, kill } = await startFakeChrome(t, { flags: () => [] })

  await kill()

  t.true(existsSync(dir))
})

test('a process started outside a launch is ignored', async t => {
  const { dir, kill } = await startFakeChrome(t, { run: start => start() })

  await kill()

  t.true(existsSync(dir))
})

for (const [how, command, event] of [
  ['exited', process.execPath, 'exit'],
  ['failed to start', '/does/not/exist', 'error']
]) {
  test(`a process that ${how} is not held in memory`, async t => {
    const startAndForget = async () => {
      let child
      await withSingletonDirCleanup(async () => {
        child = spawn(command, ['-e', ''])
        await once(child, event)
      })
      return new WeakRef(child)
    }
    const ref = await startAndForget()

    t.true(
      await waitFor(() => {
        collectGarbage()
        return ref.deref() === undefined
      })
    )
  })
}

test('spawn throws at once when puppeteer cannot start', t => {
  const puppeteer = {
    launch: () => {
      throw new TypeError('not installed')
    }
  }
  t.throws(() => driver.spawn(withOfflineArgs({ puppeteer })), { message: 'not installed' })
})
