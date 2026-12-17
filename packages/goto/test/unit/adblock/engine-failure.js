'use strict'

const fs = require('fs/promises')
const { default: test } = require('ava')
const { runServer, getBrowserContext } = require('@browserless/test')

const { readFile } = fs
fs.readFile = (file, ...args) =>
  String(file).endsWith('engine.bin')
    ? Promise.reject(new Error('engine.bin is unreadable'))
    : readFile(file, ...args)

test('an abortTypes goto turns interception off when the adblock engine failed to load', async t => {
  const browserless = await getBrowserContext(t)
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end('<html><body><h1>ok</h1></body></html>')
  })

  const navigate = browserless.withPage((page, goto) => async () => {
    await goto(page, { url: new URL('/first', url).href })
    await goto(page, { url: new URL('/second', url).href, adblock: false, abortTypes: ['image'] })
    const { response } = await goto(page, {
      url: new URL('/third', url).href,
      adblock: false,
      timeout: 5000
    })
    return response?.status()
  })

  t.is(await navigate(), 200)
})

test('an adblock engine that failed to load leaves interception the caller enabled on', async t => {
  const browserless = await getBrowserContext(t)
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end('<html><body><h1>ok</h1></body></html>')
  })
  const documentActions = []

  const navigate = browserless.withPage((page, goto) => async () => {
    await page.setRequestInterception(true)
    page.on('request', req => {
      if (req.resourceType() === 'document') {
        documentActions.push(req.interceptResolutionState().action)
      }
      return req.continue(req.continueRequestOverrides(), 0)
    })
    await goto(page, { url: new URL('/first', url).href })
    const { response } = await goto(page, { url: new URL('/second', url).href, adblock: false })
    return response?.status()
  })

  t.is(await navigate(), 200)
  t.deepEqual(documentActions, ['none', 'none'])
})
