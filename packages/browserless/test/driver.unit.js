'use strict'

const { setTimeout } = require('timers/promises')
const { default: test } = require('ava')

const driver = require('../src/driver')

const createFakePuppeteer = onLaunch => ({
  launch: async options => {
    onLaunch(options)
    return {
      connected: true,
      close: async () => {},
      process: () => ({ pid: 1 })
    }
  }
})

const loadDriverOn = platform => {
  const driverPath = require.resolve('../src/driver')
  const descriptor = Object.getOwnPropertyDescriptor(process, 'platform')
  delete require.cache[driverPath]
  Object.defineProperty(process, 'platform', { ...descriptor, value: platform })
  try {
    return require(driverPath)
  } finally {
    Object.defineProperty(process, 'platform', descriptor)
    delete require.cache[driverPath]
  }
}

for (const [platform, routesWebGLThroughGL] of [
  ['linux', true],
  ['darwin', false],
  ['win32', false]
]) {
  test(`default args include --use-angle=gl only on Linux (${platform})`, t => {
    const { defaultArgs } = loadDriverOn(platform)
    t.is(defaultArgs.includes('--use-angle=gl'), routesWebGLThroughGL)
  })
}

test('spawn does not add capture extension launch args by default', async t => {
  let launchOptions
  const puppeteer = createFakePuppeteer(options => {
    launchOptions = options
  })

  await driver.spawn({ puppeteer })

  t.truthy(launchOptions)
  t.false(launchOptions.args.some(arg => arg.startsWith('--allowlisted-extension-id=')))
  t.false(launchOptions.args.some(arg => arg.startsWith('--disable-extensions-except=')))
  t.false(launchOptions.args.some(arg => arg.startsWith('--load-extension=')))
  t.is(launchOptions.ignoreDefaultArgs, undefined)
})

test('spawn does not override the browser user agent', async t => {
  let launchOptions
  const puppeteer = createFakePuppeteer(options => {
    launchOptions = options
  })

  await driver.spawn({ puppeteer })

  // `--user-agent` blanks Chrome's high entropy client hints browser wide, and
  // service worker scopes cannot get them back over CDP; see the worker client
  // hints test in @browserless/goto.
  t.false(launchOptions.args.some(arg => arg.startsWith('--user-agent=')))
})

test('spawn keeps user ignoreDefaultArgs as is', async t => {
  const launched = []
  const puppeteer = createFakePuppeteer(options => launched.push(options))

  await driver.spawn({ puppeteer, ignoreDefaultArgs: ['--foo'] })
  await driver.spawn({ puppeteer, ignoreDefaultArgs: true })

  t.deepEqual(
    launched.map(options => options.ignoreDefaultArgs),
    [['--foo'], true]
  )
})

test('force close kills the process instead of calling browser.close', async t => {
  let closed = false
  let killed
  const child = {
    pid: 2147483646,
    kill: signal => {
      killed = signal
    }
  }
  const browser = {
    process: () => child,
    close: async () => {
      closed = true
    }
  }

  await driver.close(browser, { force: true })

  t.false(closed)
  t.is(killed, 'SIGKILL')
})

test('spawn resolves puppeteer, then puppeteer-core, when none is given', async t => {
  const driverPath = require.resolve('../src/driver')
  const requireOneOfPath = require.resolve('require-one-of', { paths: [driverPath] })
  const original = require.cache[requireOneOfPath]
  let candidates
  require.cache[requireOneOfPath] = {
    ...original,
    exports: names => {
      candidates = names
      return createFakePuppeteer(() => {})
    }
  }
  delete require.cache[driverPath]
  try {
    await require(driverPath).spawn()
  } finally {
    require.cache[requireOneOfPath] = original
    delete require.cache[driverPath]
  }
  t.deepEqual(candidates, ['puppeteer', 'puppeteer-core'])
})

test('a failed launch does not leave an unhandled rejection', async t => {
  const unhandled = []
  const onUnhandledRejection = reason => unhandled.push(reason)
  process.on('unhandledRejection', onUnhandledRejection)
  t.teardown(() => process.off('unhandledRejection', onUnhandledRejection))

  const puppeteer = {
    launch: async () => {
      throw new Error('launch failed')
    }
  }
  const browserless = require('../src')({ puppeteer, timeout: 1000 })

  await t.throwsAsync(browserless.browser(), { message: 'launch failed' })
  await setTimeout(50)
  await browserless.close().catch(() => {})

  t.deepEqual(unhandled, [])
})

const fakeBrowser = pid => ({
  connected: true,
  once: () => {},
  version: async () => 'fake',
  close: async () => {},
  process: () => ({ pid })
})

const createFlakyPuppeteer = ({ failures }) => {
  const state = { launches: 0 }
  const puppeteer = {
    launch: async () => {
      state.launches += 1
      if (state.launches <= failures) throw new Error(`launch ${state.launches} failed`)
      return fakeBrowser(state.launches)
    }
  }
  return { state, puppeteer }
}

const createControlledPuppeteer = () => {
  const launches = []
  const puppeteer = {
    launch: () => new Promise((resolve, reject) => launches.push({ resolve, reject }))
  }
  const untilLaunches = async count => {
    while (launches.length < count) await setTimeout(1)
  }
  return { launches, puppeteer, untilLaunches }
}

test('the first browser() call shares the pending launch failure, the next one relaunches', async t => {
  const { state, puppeteer } = createFlakyPuppeteer({ failures: 1 })
  const browserless = require('../src')({ puppeteer, timeout: 1000 })
  t.teardown(() => browserless.close().catch(() => {}))

  await t.throwsAsync(browserless.browser(), { message: 'launch 1 failed' })
  const browser = await browserless.browser()

  t.is(state.launches, 2)
  t.is(driver.pid(browser), 2)
  t.is(await browserless.browser(), browser)
  t.is(state.launches, 2)
})

test('browser() makes one launch attempt per call while launching keeps failing', async t => {
  const { state, puppeteer } = createFlakyPuppeteer({ failures: Infinity })
  const browserless = require('../src')({ puppeteer, timeout: 1000 })
  t.teardown(() => browserless.close().catch(() => {}))

  await t.throwsAsync(browserless.browser(), { message: 'launch 1 failed' })
  await t.throwsAsync(browserless.browser(), { message: 'launch 2 failed' })
  await t.throwsAsync(browserless.browser(), { message: 'launch 3 failed' })
  t.is(state.launches, 3)
})

test('respawn() resolves when it replaces a failed launch', async t => {
  const { state, puppeteer } = createFlakyPuppeteer({ failures: 1 })
  const browserless = require('../src')({ puppeteer, timeout: 1000 })
  t.teardown(() => browserless.close().catch(() => {}))

  await t.notThrowsAsync(browserless.respawn())
  t.is(state.launches, 2)
  t.is(driver.pid(await browserless.browser()), 2)
})

test('close() resolves when the browser never launched', async t => {
  const { puppeteer } = createFlakyPuppeteer({ failures: Infinity })
  const browserless = require('../src')({ puppeteer, timeout: 1000 })

  await t.notThrowsAsync(browserless.close())
  t.true(browserless.isClosed())
})

test('concurrent browser() calls share one launch attempt while launching keeps failing', async t => {
  const { state, puppeteer } = createFlakyPuppeteer({ failures: Infinity })
  const browserless = require('../src')({ puppeteer, timeout: 1000 })
  t.teardown(() => browserless.close().catch(() => {}))

  await t.throwsAsync(browserless.browser(), { message: 'launch 1 failed' })
  const results = await Promise.allSettled(Array.from({ length: 5 }, () => browserless.browser()))

  t.deepEqual(
    results.map(({ reason }) => reason.message),
    Array(5).fill('launch 2 failed')
  )
  t.is(state.launches, 2)
})

test('a browser() call that arrives while a relaunch is pending shares its failure', async t => {
  t.timeout(5000)
  const { launches, puppeteer, untilLaunches } = createControlledPuppeteer()
  const browserless = require('../src')({ puppeteer, timeout: 1000 })
  t.teardown(() => browserless.close().catch(() => {}))

  await untilLaunches(1)
  launches[0].reject(new Error('launch 1 failed'))
  await t.throwsAsync(browserless.browser(), { message: 'launch 1 failed' })

  const relaunching = browserless.browser()
  await untilLaunches(2)
  const arrivingDuringRelaunch = browserless.browser()
  launches[1].reject(new Error('launch 2 failed'))

  await t.throwsAsync(relaunching, { message: 'launch 2 failed' })
  await t.throwsAsync(arrivingDuringRelaunch, { message: 'launch 2 failed' })
  t.is(launches.length, 2)

  const afterRelaunchSettled = browserless.browser()
  await untilLaunches(3)
  launches[2].resolve(fakeBrowser(3))
  t.is(driver.pid(await afterRelaunchSettled), 3)
})

test('a superseded launch that fails late does not stop browser() from relaunching', async t => {
  t.timeout(5000)
  const { launches, puppeteer, untilLaunches } = createControlledPuppeteer()
  const browserless = require('../src')({ puppeteer, timeout: 1000 })
  t.teardown(() => browserless.close().catch(() => {}))

  await untilLaunches(1)
  const respawning = browserless.respawn()
  await untilLaunches(2)
  launches[1].reject(new Error('launch 2 failed'))
  await t.throwsAsync(respawning, { message: 'launch 2 failed' })
  launches[0].reject(new Error('launch 1 failed'))
  await setTimeout(10)

  const relaunching = browserless.browser()
  await untilLaunches(3)
  launches[2].resolve(fakeBrowser(3))
  t.is(driver.pid(await relaunching), 3)
})
