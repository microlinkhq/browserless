'use strict'

const { createBrowser, getBrowserContext, runServer } = require('@browserless/test')
const { default: test } = require('ava')

const createScreenshot = require('..')
const { createGoto, createPage: createFakePage } = require('@browserless/test/fake')

const BOX = { x: 10, y: 20, width: 320, height: 120 }

const createPage = boxes => {
  const page = createFakePage({
    waitForSelectorCalls: 0,
    screenshots: [],
    waitForSelector: async () => {
      const box = boxes[Math.min(page.waitForSelectorCalls++, boxes.length - 1)]
      if (box instanceof Error) throw box
      return { boundingBox: async () => box, dispose: async () => {} }
    },
    screenshot: async opts => {
      page.screenshots.push(opts)
      return Buffer.from('shot')
    }
  })
  return page
}

const capture = page =>
  createScreenshot({ goto: createGoto() })(page)('https://example.com', {
    waitUntil: 'load',
    element: '#card',
    codeScheme: false
  })

test('element clip is read once when the matched node is stable', async t => {
  const page = createPage([BOX])
  await capture(page)
  t.is(page.waitForSelectorCalls, 1)
  t.deepEqual(page.screenshots[0].clip, { ...BOX, scale: 1 })
})

test('element clip re-queries when the matched node is replaced before it is measured', async t => {
  const page = createPage([null, BOX])
  await capture(page)
  t.is(page.waitForSelectorCalls, 2)
  t.is(page.screenshots.length, 1)
  t.deepEqual(page.screenshots[0].clip, { ...BOX, scale: 1 })
})

test('element screenshot throws instead of capturing the viewport when the node keeps detaching', async t => {
  const page = createPage([null])
  await t.throwsAsync(capture(page), { message: /#card/ })
  t.is(page.screenshots.length, 0)
})

test('element screenshot throws when the re-query fails after the node detached', async t => {
  const timedOut = new Error('Waiting for selector `#card` failed: Waiting failed: 1000ms exceeded')
  const page = createPage([null, timedOut])
  await t.throwsAsync(capture(page), { message: /detached/ })
  t.is(page.screenshots.length, 0)
})

test('a page gone during the re-query is not reported as a detached element', async t => {
  const page = createPage([null, new Error('Connection closed.')])
  await t.throwsAsync(capture(page), { message: 'Connection closed.' })
})

test('element screenshot throws instead of capturing the viewport when the selector never appears', async t => {
  const timedOut = new Error('Waiting for selector `#card` failed: Waiting failed: 1000ms exceeded')
  const page = createPage([timedOut])
  const error = await t.throwsAsync(capture(page))
  t.is(error.message, `Element \`#card\` was not visible: ${timedOut.message}`)
  t.is(error.cause, timedOut)
  t.is(page.screenshots.length, 0)
})

const HIDDEN_CARD = '<!doctype html><body><div id="card" style="display:none">card</div></body>'

const shootElement = async (t, element, waitUntil) => {
  const browserless = await getBrowserContext(t)
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(HIDDEN_CARD)
  })
  return browserless.withPage(
    (page, goto) => async () =>
      createScreenshot({ goto })(page)(url, { adblock: false, element, timeout: 5500, waitUntil })
  )()
}

const ACTION_TIMEOUT_MESSAGE = 'Promise timed out after 500 milliseconds'

for (const waitUntil of ['load', 'auto']) {
  for (const element of ['#card', '#card[']) {
    test(`a real page throws when \`${element}\` never becomes visible (waitUntil: ${waitUntil})`, async t => {
      const error = await t.throwsAsync(shootElement(t, element, waitUntil))
      t.is(error.message, `Element \`${element}\` was not visible: ${ACTION_TIMEOUT_MESSAGE}`)
      t.is(error.cause.message, ACTION_TIMEOUT_MESSAGE)
    })
  }
}

const GONE_DURING_WAIT_MS = 200
const MISSING_CARD = '<!doctype html><body><h1>no card yet</h1></body>'
const VISIBLE_CARD = '<!doctype html><body><div id="card">card</div></body>'

const onElementWait = (page, interrupt) => {
  const waitForSelector = page.waitForSelector.bind(page)
  page.waitForSelector = async (...args) => {
    await interrupt(page)
    return waitForSelector(...args)
  }
}

const shortlyAfter = endWait => page => {
  setTimeout(() => endWait(page).catch(() => {}), GONE_DURING_WAIT_MS)
}

const closePage = page => page.close()

const crashBrowser = async page => page.browser().process().kill('SIGKILL')

const shootElementEndingFirstWait = async (t, browserless, { interrupt, waitUntil }) => {
  const url = await runServer(t, ({ req, res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(req.url.includes('retried') ? VISIBLE_CARD : MISSING_CARD)
  })
  const attempts = []
  const screenshot = browserless.withPage((page, goto) => async () => {
    const isFirstAttempt = attempts.push(page) === 1
    if (isFirstAttempt) onElementWait(page, interrupt)
    return createScreenshot({ goto })(page)(isFirstAttempt ? url : `${url}retried`, {
      adblock: false,
      element: '#card',
      timeout: 5500,
      waitUntil
    })
  })()
  return { screenshot, attempts }
}

for (const waitUntil of ['load', 'auto']) {
  test(`a page closed during the element wait answers EBRWSRCONTEXTCONNRESET (waitUntil: ${waitUntil})`, async t => {
    const browserless = await getBrowserContext(t, { retry: 0 })
    const { screenshot } = await shootElementEndingFirstWait(t, browserless, {
      interrupt: shortlyAfter(closePage),
      waitUntil
    })
    const error = await t.throwsAsync(screenshot)
    t.is(error.code, 'EBRWSRCONTEXTCONNRESET', error.message)
  })

  test(`a page closed during the element wait is retried on a fresh page (waitUntil: ${waitUntil})`, async t => {
    const browserless = await getBrowserContext(t, { retry: 1 })
    const { screenshot, attempts } = await shootElementEndingFirstWait(t, browserless, {
      interrupt: shortlyAfter(closePage),
      waitUntil
    })
    t.true(Buffer.isBuffer(await screenshot))
    t.is(attempts.length, 2)
  })
}

test('a page closed before the element wait starts is retried on a fresh page', async t => {
  const browserless = await getBrowserContext(t, { retry: 1 })
  const { screenshot, attempts } = await shootElementEndingFirstWait(t, browserless, {
    interrupt: closePage,
    waitUntil: 'load'
  })
  t.true(Buffer.isBuffer(await screenshot))
  t.is(attempts.length, 2)
})

test('a connection closed during the element wait is not reported as not visible', async t => {
  const page = createPage([new Error('Connection closed.')])
  await t.throwsAsync(
    createScreenshot({ goto: createGoto() })(page)('https://example.com', { element: '#card' }),
    { message: 'Connection closed.' }
  )
})

test('a browser crash during the element wait is retried on a fresh browser', async t => {
  const browser = createBrowser()
  t.teardown(browser.close)
  const browserless = await browser.createContext({ retry: 1 })
  const { screenshot, attempts } = await shootElementEndingFirstWait(t, browserless, {
    interrupt: shortlyAfter(crashBrowser),
    waitUntil: 'load'
  })
  t.true(Buffer.isBuffer(await screenshot))
  t.is(attempts.length, 2)
})

test('a full page screenshot ignores an element that never appears', async t => {
  const page = createPage([new Error('Waiting failed: 1000ms exceeded')])
  await createScreenshot({ goto: createGoto() })(page)('https://example.com', {
    waitUntil: 'load',
    element: '#card',
    fullPage: true,
    codeScheme: false
  })
  t.is(page.waitForSelectorCalls, 0)
  t.is(page.screenshots.length, 1)
})

test('capture.prepare hands an element capture its clip as a viewport capture', async t => {
  const capture = createScreenshot.createCapture(createGoto())

  const { captureOpts } = await capture.prepare(createPage([BOX]), 'https://example.com', {
    waitUntil: 'load',
    element: '#card'
  })

  t.deepEqual(captureOpts, { clip: BOX, fullPage: false })
})
