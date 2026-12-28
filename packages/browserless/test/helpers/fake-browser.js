'use strict'

const { setTimeout } = require('timers/promises')
const { EventEmitter } = require('events')

const { withOfflineArgs } = require('@browserless/test/offline')

const browserless = require('../..')

const { driver } = browserless

const FAKE_PID_BASE = 9_999_999

const fakePage = browser => {
  let isClosed = false
  const events = new EventEmitter()
  return {
    once: (name, listener) => events.once(name, listener),
    _client: () => ({ id: () => 'page-id' }),
    browser: () => browser,
    close: async () => {
      isClosed = true
      events.emit('close')
    },
    isClosed: () => isClosed
  }
}

const installFakeDriver = (
  t,
  {
    createBrowserContext,
    newPage,
    spawnDelay = () => 0,
    waitForScreenshotOperations = async () => {},
    waitForTarget,
    closeTarget = async () => {}
  } = {}
) => {
  const originalSpawn = driver.spawn
  const originalClose = driver.close
  const state = {
    spawned: 0,
    closeCalls: [],
    contextsOpened: 0,
    contextsClosed: 0,
    closedTargets: [],
    connected: true
  }
  const factories = []

  const targets = []

  const createTarget = async browser => {
    const page = await (newPage ? newPage(browser, state) : fakePage(browser))
    const target = { _targetId: `target-${targets.length}`, page: async () => page }
    targets.push(target)
    return { targetId: target._targetId }
  }

  const newContext = browser => {
    state.contextsOpened += 1
    return {
      id: `ctx-${state.contextsOpened}`,
      close: async () => {
        state.contextsClosed += 1
      },
      browser: () => browser,
      waitForScreenshotOperations,
      waitForTarget: async isOpened => {
        if (waitForTarget) return waitForTarget(isOpened)
        const target = targets.find(isOpened)
        if (!target) {
          const message = 'Timed out after waiting 30000ms'
          throw Object.assign(new Error(message), { name: 'TimeoutError' })
        }
        return target
      }
    }
  }

  driver.spawn = async launchOpts => {
    const attempt = (state.spawned += 1)
    const delay = spawnDelay(launchOpts)
    if (delay) await setTimeout(delay)
    const browser = {
      process: () => ({ pid: FAKE_PID_BASE + attempt }),
      get connected () {
        return state.connected
      },
      once: () => {},
      _connection: {
        send: async (method, { url, targetId } = {}) => {
          if (method === 'Target.closeTarget') {
            state.closedTargets.push(targetId)
            return closeTarget()
          }
          if (method !== 'Target.createTarget' || !url) {
            throw new Error(`Protocol error (${method}): Invalid parameters`)
          }
          return createTarget(browser)
        }
      },
      version: async () => 'fake',
      createBrowserContext: () =>
        createBrowserContext
          ? createBrowserContext({ attempt, newContext: () => newContext(browser) })
          : Promise.resolve(newContext(browser)),
      close: async () => {},
      disconnect: async () => {}
    }
    return browser
  }

  driver.close = async (subprocess, opts) => {
    state.closeCalls.push(opts)
    await subprocess.close()
  }

  t.teardown(async () => {
    await Promise.all(factories.map(factory => factory.close()))
    driver.spawn = originalSpawn
    driver.close = originalClose
  })

  const launch = opts => {
    const factory = browserless(withOfflineArgs(opts))
    factories.push(factory)
    return factory
  }

  return { state, launch }
}

const createFakeBrowser = (t, { timeout = 3000, ...opts } = {}) => {
  const fake = installFakeDriver(t, opts)
  return { ...fake, browser: fake.launch({ timeout }) }
}

module.exports = { createFakeBrowser, installFakeDriver, fakePage }
