'use strict'

const { PuppeteerBlocker } = require('@ghostery/adblocker-puppeteer')
const { default: test } = require('ava')
const { runServer, getBrowserContext } = require('@browserless/test')

const GOTO_TIMEOUT = 3000
const ENABLE_FAILS_AFTER = GOTO_TIMEOUT
const SETTLE_MARGIN = 500

const enableFailures = []

const continueRequest = req => req.continue(req.continueRequestOverrides(), 0)

PuppeteerBlocker.prototype.enableBlockingInPage = async function (page) {
  this.contexts.set(page, { disable: async () => page.off('request', continueRequest) })
  const failure = new Promise((resolve, reject) =>
    setTimeout(() => reject(new Error('enable failed late')), ENABLE_FAILS_AFTER)
  )
  enableFailures.push(failure.catch(() => {}))
  await page.setRequestInterception(true)
  page.on('request', continueRequest)
  return failure
}

const delay = ms => new Promise(resolve => setTimeout(resolve, ms))

const htmlServer = t =>
  runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end('<html><body><h1>ok</h1></body></html>')
  })

test('an adblock enable that fails after an abortTypes goto returned leaves the page navigable', async t => {
  const browserless = await getBrowserContext(t)
  const url = await htmlServer(t)

  const navigate = browserless.withPage((page, goto) => async () => {
    await goto(page, {
      url: new URL('/first', url).href,
      abortTypes: ['image'],
      timeout: GOTO_TIMEOUT
    })
    await Promise.all(enableFailures)
    await delay(SETTLE_MARGIN)
    const { response } = await goto(page, {
      url: new URL('/second', url).href,
      adblock: false,
      timeout: GOTO_TIMEOUT
    })
    return response?.status()
  })

  t.is(await navigate(), 200)
})

test('an adblock enable that fails during a later abortTypes goto keeps that goto blocking', async t => {
  const browserless = await getBrowserContext(t)
  const imageRequests = []
  const url = await runServer(t, async ({ req, res }) => {
    if (req.url === '/pixel.png') {
      imageRequests.push(req.url)
      res.setHeader('content-type', 'image/png')
      return res.end()
    }
    if (req.url === '/second') await delay(ENABLE_FAILS_AFTER)
    res.setHeader('content-type', 'text/html')
    res.end('<html><body><img src="/pixel.png"></body></html>')
  })

  const navigate = browserless.withPage((page, goto) => async () => {
    await goto(page, {
      url: new URL('/first', url).href,
      abortTypes: ['image'],
      timeout: GOTO_TIMEOUT
    })
    imageRequests.length = 0
    const { response } = await goto(page, {
      url: new URL('/second', url).href,
      adblock: false,
      abortTypes: ['image'],
      timeout: GOTO_TIMEOUT * 3
    })
    return response?.status()
  })

  t.is(await navigate(), 200)
  t.deepEqual(imageRequests, [])
})

test('an adblock enable that fails after a goto without abortTypes returned leaves the page navigable', async t => {
  const browserless = await getBrowserContext(t)
  const url = await htmlServer(t)

  const navigate = browserless.withPage((page, goto) => async () => {
    enableFailures.length = 0
    await goto(page, { url: new URL('/first', url).href, timeout: GOTO_TIMEOUT })
    await Promise.all(enableFailures)
    await delay(SETTLE_MARGIN)
    const { response } = await goto(page, {
      url: new URL('/second', url).href,
      adblock: false,
      timeout: GOTO_TIMEOUT
    })
    return response?.status()
  })

  t.is(await navigate(), 200)
})

test('an adblock enable that fails while a later abortTypes goto turns interception on keeps that goto blocking', async t => {
  const browserless = await getBrowserContext(t)
  const imageRequests = []
  const url = await runServer(t, ({ req, res }) => {
    if (req.url === '/pixel.png') {
      imageRequests.push(req.url)
      res.setHeader('content-type', 'image/png')
      return res.end()
    }
    res.setHeader('content-type', 'text/html')
    res.end('<html><body><img src="/pixel.png"></body></html>')
  })

  const navigate = browserless.withPage((page, goto) => async () => {
    await goto(page, {
      url: new URL('/first', url).href,
      abortTypes: ['image'],
      timeout: GOTO_TIMEOUT
    })
    imageRequests.length = 0
    const setRequestInterception = page.setRequestInterception.bind(page)
    page.setRequestInterception = async enabled => {
      await setRequestInterception(enabled)
      if (!enabled) return
      await Promise.all(enableFailures)
      await delay(SETTLE_MARGIN)
    }
    const { response } = await goto(page, {
      url: new URL('/second', url).href,
      adblock: false,
      abortTypes: ['image'],
      timeout: GOTO_TIMEOUT
    })
    return response?.status()
  })

  t.is(await navigate(), 200)
  t.deepEqual(imageRequests, [])
})
