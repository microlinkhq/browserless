'use strict'

const { createBrowser, getBrowserContext, runServer } = require('@browserless/test')
const { withOfflineArgs } = require('@browserless/test/offline')
const psList = require('ps-list')
const { default: test } = require('ava')
const browserless = require('..')

const getProcessTree = async rootPid => {
  const processes = await psList()
  const tree = new Set([rootPid])
  let size
  do {
    size = tree.size
    for (const { pid, ppid } of processes) if (tree.has(ppid)) tree.add(pid)
  } while (tree.size !== size)
  return processes.filter(({ pid }) => tree.has(pid)).map(({ pid }) => pid)
}

const isAlive = pid => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

const launchBrowserTree = async t => {
  const browserlessFactory = createBrowser()
  t.teardown(browserlessFactory.close)
  const browserPid = (await browserlessFactory.browser()).process().pid
  const pids = await getProcessTree(browserPid)
  return { browserlessFactory, browserPid, pids }
}

test('.close() kills the browser process and its subprocesses', async t => {
  const { browserlessFactory, browserPid, pids } = await launchBrowserTree(t)
  t.true(pids.includes(browserPid))
  t.true(pids.length > 1)

  const browserless = await browserlessFactory.createContext()
  await browserless.destroyContext()
  t.true(isAlive(browserPid))

  await browserlessFactory.close()

  t.deepEqual(pids.filter(isAlive), [])
})

test('.close() is idempotent', async t => {
  const { browserlessFactory, pids } = await launchBrowserTree(t)

  await browserlessFactory.close()
  await t.notThrowsAsync(browserlessFactory.close())

  t.deepEqual(pids.filter(isAlive), [])
})

test('default args keep standard Web APIs exposed', async t => {
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end('<!doctype html><title>apis</title>')
  })
  const browserless = await getBrowserContext(t)

  const apis = await browserless.evaluate(page =>
    page.evaluate(() => ({
      Notification: typeof Notification,
      speechSynthesis: typeof speechSynthesis,
      webkitSpeechRecognition: typeof webkitSpeechRecognition,
      PushManager: typeof PushManager,
      PaymentRequest: typeof PaymentRequest
    }))
  )(url)

  t.deepEqual(apis, {
    Notification: 'function',
    speechSynthesis: 'object',
    webkitSpeechRecognition: 'function',
    PushManager: 'function',
    PaymentRequest: 'function'
  })
})

test('.close() disconnect in connect mode', async t => {
  const remoteBrowser = await browserless.driver.spawn(withOfflineArgs())
  t.teardown(() => browserless.driver.close(remoteBrowser))

  const browserlessFactory = browserless({
    mode: 'connect',
    browserWSEndpoint: remoteBrowser.wsEndpoint()
  })
  t.teardown(browserlessFactory.close)

  const browser = await browserlessFactory.browser()

  t.true(browser.connected)

  await browserlessFactory.close()

  t.false(browser.connected)
})
