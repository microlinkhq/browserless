'use strict'

const { default: test } = require('ava')
const { runServer, getBrowserContext } = require('@browserless/test')
const createGoto = require('../../src')

test('waitUntilAuto respects timeout', async t => {
  const page = {
    waitForNetworkIdle: () => new Promise(resolve => setTimeout(resolve, 10000))
  }

  const goto = createGoto({ timeout: 10000 })
  const { isRejected } = await goto.waitUntilAuto(page, { timeout: 50 })

  t.true(isRejected)
})

test('waitUntilAuto resolves when network becomes idle', async t => {
  const page = {
    waitForNetworkIdle: () => Promise.resolve()
  }

  const goto = createGoto({ timeout: 10000 })
  const result = await goto.waitUntilAuto(page, { timeout: 5000 })

  t.false(result.isRejected)
})

test('waitUntilAuto is overridable via goto options', async t => {
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end('<html><body><h1>ok</h1></body></html>')
  })
  const browserless = await getBrowserContext(t)
  const calls = []

  await browserless.withPage((page, goto) => async () => {
    await goto(page, {
      url,
      waitUntil: 'auto',
      adblock: false,
      waitUntilAuto: async (receivedPage, options) => {
        calls.push({ receivedPage, options })
      }
    })
    t.is(calls[0].receivedPage, page)
  })()

  t.is(calls.length, 1)
  t.true(calls[0].options.timeout > 0)
})
