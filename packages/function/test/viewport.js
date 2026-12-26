'use strict'

const { getBrowser, runServer } = require('@browserless/test')
const { default: test } = require('ava')

const browserlessFunction = require('..')()

const browserless = getBrowser()

const HTML =
  '<!doctype html><meta name="viewport" content="width=device-width"><title>viewport</title>'

const serve = async t => {
  let documents = 0
  const url = await runServer(t, ({ req, res }) => {
    if (req.url === '/') documents++
    res.setHeader('content-type', 'text/html')
    res.end(HTML)
  })
  return { url, documentsServed: () => documents }
}

const MOBILE_VIEWPORT = {
  width: 390,
  height: 844,
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true
}

const openPage = async (t, url, viewport) => {
  const context = await browserless.createContext()
  t.teardown(() => context.destroyContext())
  const page = await context.page('viewport')
  await page.setViewport(viewport)
  await page.goto(url)
  return page
}

const runWithPage = (url, code, supplied) =>
  browserlessFunction(code, { getPage: async () => supplied, timeout: 120000 })(url)

const READ_SCREEN = '({ innerWidth, width: screen.width, height: screen.height })'

const run = (url, code, gotoOpts) =>
  browserlessFunction(code, {
    getBrowserless: () => browserless,
    timeout: 120000,
    gotoOpts
  })(url)

const withoutTargetId = {
  createContext: async opts => {
    const context = await browserless.createContext(opts)
    const withPage = fn =>
      context.withPage((page, goto) => {
        page.createCDPSession = async () => {
          throw new Error('target id unavailable')
        }
        return fn(page, goto)
      })
    return { ...context, withPage }
  }
}

const READ_PAGE = `async ({ page, device }) => {
  const window = await page.evaluate(() => ({
    width: innerWidth,
    height: innerHeight,
    scale: devicePixelRatio,
    touch: navigator.maxTouchPoints > 0
  }))
  return { window, viewport: page.viewport(), device: device && device.viewport }
}`

test('a function runs in the viewport the page was opened with', async t => {
  const { url } = await serve(t)
  const { value } = await run(url, READ_PAGE, { viewport: { width: 500, height: 700 } })
  t.is(value.window.width, 500)
  t.is(value.window.height, 700)
  t.is(value.viewport.width, 500)
  t.is(value.viewport.height, 700)
})

test('without a viewport a function runs in the one of the default device', async t => {
  const { url } = await serve(t)
  const { value } = await run(url, READ_PAGE)
  t.is(value.window.width, value.device.width)
  t.is(value.window.height, value.device.height)
  t.is(value.window.scale, value.device.deviceScaleFactor)
  t.deepEqual(value.viewport, value.device)
})

test('a mobile device keeps its emulation and the page is not loaded again', async t => {
  const { url, documentsServed } = await serve(t)
  const { value } = await run(url, READ_PAGE, { device: 'iPhone 13' })
  t.is(value.window.width, 390)
  t.is(value.window.scale, 3)
  t.true(value.window.touch)
  t.true(value.viewport.isMobile)
  t.deepEqual(value.viewport, value.device)
  t.is(documentsServed(), 1)
})

test('a function can still change the viewport of a mobile page', async t => {
  const { url } = await serve(t)
  const { value } = await run(
    url,
    `async ({ page }) => {
      await page.setViewport({ width: 333, height: 444 })
      return { width: await page.evaluate(() => innerWidth), viewport: page.viewport() }
    }`,
    { device: 'iPhone 13' }
  )
  t.deepEqual(value, { width: 333, viewport: { width: 333, height: 444 } })
})

test('a page the function opens takes the same viewport', async t => {
  const { url } = await serve(t)
  const { value } = await run(
    url,
    `async ({ page }) => {
      const opened = await page.browser().newPage()
      const width = await opened.evaluate(() => innerWidth)
      const viewport = opened.viewport()
      await opened.close()
      return { width, viewport }
    }`,
    { viewport: { width: 500, height: 700 } }
  )
  t.is(value.width, 500)
  t.is(value.viewport.width, 500)
})

test('a page the function opens takes the emulation of a mobile page', async t => {
  const { url } = await serve(t)
  const { value } = await run(
    url,
    `async ({ page }) => {
      const read = async opened => {
        const touch = await opened.evaluate(() => navigator.maxTouchPoints > 0)
        const viewport = opened.viewport()
        await opened.close()
        return { touch, isSameViewport: JSON.stringify(viewport) === JSON.stringify(page.viewport()) }
      }
      const popup = new Promise(resolve => page.once('popup', resolve))
      await page.evaluate(() => { window.open('about:blank') })
      return [await read(await page.browser().newPage()), await read(await popup)]
    }`,
    { device: 'iPhone 13' }
  )
  const expected = { touch: true, isSameViewport: true }
  t.deepEqual(value, [expected, expected])
})

test('resizing a mobile page does not load it again', async t => {
  const { url, documentsServed } = await serve(t)
  const { value } = await run(
    url,
    `async ({ page }) => {
      await page.setViewport({ ...page.viewport(), width: 500 })
      await page.screenshot({ fullPage: true, captureBeyondViewport: false })
      return { width: await page.evaluate(() => innerWidth), viewport: page.viewport() }
    }`,
    { device: 'iPhone 13' }
  )
  t.is(value.width, 500)
  t.is(value.viewport.width, 500)
  t.is(documentsServed(), 1)
})

for (const [name, viewport] of [
  ['desktop', { width: 500, height: 700 }],
  ['mobile', MOBILE_VIEWPORT]
]) {
  test(`a function can clear the viewport of a ${name} page`, async t => {
    const { url } = await serve(t)
    const { value } = await run(
      url,
      `async ({ page }) => {
        const before = await page.evaluate('innerWidth')
        await page.setViewport(null)
        await page.waitForFunction(width => innerWidth !== width, { timeout: 5000 }, before)
        await page.setViewport(null)
        return { before, viewport: page.viewport() }
      }`,
      { viewport }
    )
    t.deepEqual(value, { before: viewport.width, viewport: null })
  })
}

test('the screen of a page is the same inside the function and after it', async t => {
  const context = await browserless.createContext()
  t.teardown(() => context.destroyContext())
  const { url } = await serve(t)
  await context.withPage((page, goto) => async () => {
    const { device } = await goto(page, { url })
    const before = await page.evaluate(READ_SCREEN)
    const { value } = await runWithPage(url, `({ page }) => page.evaluate('${READ_SCREEN}')`, {
      page,
      device
    })
    t.deepEqual(value, before)
    t.deepEqual(await page.evaluate(READ_SCREEN), before)
  })()
})

for (const [name, viewport] of [
  ['mobile and touch', MOBILE_VIEWPORT],
  ['touch only', { width: 700, height: 844, hasTouch: true }],
  ['mobile only', { width: 390, height: 844, isMobile: true }]
]) {
  test(`a supplied page keeps its viewport: ${name}`, async t => {
    const { url, documentsServed } = await serve(t)
    const page = await openPage(t, url, viewport)
    const { value } = await runWithPage(url, READ_PAGE, { page })
    t.is(value.window.width, viewport.width)
    t.deepEqual(value.viewport, viewport)
    t.is(documentsServed(), 1)
  })
}

for (const [name, deviceViewport] of [
  ['another size', { width: 1280, height: 800 }],
  ['a mobile one', MOBILE_VIEWPORT],
  ['none', undefined]
]) {
  test(`the viewport is the one of the page when the device names ${name}`, async t => {
    const { url } = await serve(t)
    const viewport = { width: 500, height: 700 }
    const page = await openPage(t, url, viewport)
    const device = { userAgent: 'custom', viewport: deviceViewport }
    const { value } = await runWithPage(url, READ_PAGE, { page, device })
    t.is(value.window.width, 500)
    t.false(value.window.touch)
    t.deepEqual(value.viewport, viewport)
    t.deepEqual(value.device, deviceViewport)
  })
}

test('a page without a viewport is left without one', async t => {
  const { url } = await serve(t)
  const page = await openPage(t, url, null)
  const width = await page.evaluate('innerWidth')
  const { value } = await runWithPage(url, READ_PAGE, { page })
  t.is(value.viewport, null)
  t.is(value.window.width, width)
})

test('a page that cannot tell its viewport keeps its emulation', async t => {
  const { url } = await serve(t)
  const page = await openPage(t, url, { width: 500, height: 700 })
  page.viewport = undefined
  const { value } = await runWithPage(url, READ_PAGE, { page })
  t.is(value.window.width, 500)
  t.is(value.viewport, null)
})

test('a page found by scanning the browser keeps its emulation', async t => {
  const { url, documentsServed } = await serve(t)
  const browser = await browserless.browser()
  t.is((await browser.pages()).length, 0)
  const { value } = await browserlessFunction(READ_PAGE, {
    getBrowserless: () => withoutTargetId,
    timeout: 120000,
    gotoOpts: { device: 'iPhone 13' }
  })(url)
  t.is(value.window.width, 390)
  t.deepEqual(value.viewport, value.device)
  t.is(documentsServed(), 1)
})

test('a function can load a mobile page again', async t => {
  const { url, documentsServed } = await serve(t)
  await run(url, 'async ({ page }) => { await page.reload() }', { device: 'iPhone 13' })
  t.is(documentsServed(), 2)
})

for (const device of ['Macbook Pro 13', 'iPhone 13']) {
  test(`the last of two overlapping viewport changes wins: ${device}`, async t => {
    const { url } = await serve(t)
    const { value } = await run(
      url,
      `async ({ page }) => {
        const next = { width: 333, height: 444 }
        const read = async () => [await page.evaluate('innerWidth'), page.viewport()]
        await Promise.all([page.setViewport(null), page.setViewport(next)])
        const resized = await read()
        await Promise.all([page.setViewport(next), page.setViewport(null)])
        await page.waitForFunction('innerWidth !== 333', { timeout: 5000 })
        const cleared = page.viewport()
        const mobile = { width: 390, height: 844, isMobile: true, hasTouch: true }
        await Promise.all([mobile, null, next, mobile, next].map(viewport => page.setViewport(viewport)))
        return { resized, cleared, last: await read() }
      }`,
      { device }
    )
    t.deepEqual(value.resized, [333, { width: 333, height: 444 }])
    t.is(value.cleared, null)
    t.deepEqual(value.last, [333, { width: 333, height: 444 }])
  })
}

test('a viewport change that fails does not stop the next one', async t => {
  const { url } = await serve(t)
  const { value } = await run(
    url,
    `async ({ page }) => {
      const failed = await page.setViewport({ width: 'wide', height: 1 }).then(() => false, () => true)
      await page.setViewport({ width: 333, height: 444 })
      return { failed, width: await page.evaluate('innerWidth') }
    }`
  )
  t.deepEqual(value, { failed: true, width: 333 })
})

test('another open page is left as it is', async t => {
  const { url } = await serve(t)
  const { url: otherUrl, documentsServed } = await serve(t)
  const other = await openPage(t, otherUrl, { width: 700, height: 500 })
  const { value } = await browserlessFunction(
    `async ({ page, otherUrl }) => {
      const pages = await page.browser().pages()
      const other = pages.find(candidate => candidate.url() === otherUrl)
      const read = async () => [await other.evaluate('innerWidth'), other.viewport()]
      const before = await read()
      await other.setViewport({ width: 333, height: 444 })
      return { before, after: await read(), own: page.viewport().width }
    }`,
    {
      getBrowserless: () => browserless,
      timeout: 120000,
      gotoOpts: { device: 'iPhone 13' }
    }
  )(url, { otherUrl: other.url() })
  t.deepEqual(value, {
    before: [700, null],
    after: [333, { width: 333, height: 444 }],
    own: 390
  })
  t.is(documentsServed(), 1)
})

test('a function without a viewport can set the one of another open page', async t => {
  const { url } = await serve(t)
  const { url: otherUrl } = await serve(t)
  const page = await openPage(t, url, null)
  const other = await openPage(t, otherUrl, { width: 700, height: 500 })
  const { value } = await browserlessFunction(
    `async ({ page, otherUrl }) => {
      const pages = await page.browser().pages()
      const other = pages.find(candidate => candidate.url() === otherUrl)
      await other.setViewport({ width: 333, height: 444 })
      return [await other.evaluate('innerWidth'), other.viewport()]
    }`,
    { getPage: async () => ({ page }), timeout: 120000 }
  )(url, { otherUrl: other.url() })
  t.deepEqual(value, [333, { width: 333, height: 444 }])
})

test('a viewport changed by its owner after the call is not applied', async t => {
  const { url } = await serve(t)
  const { value } = await run(
    url,
    `async ({ page }) => {
      const viewport = { width: 333, height: 444 }
      const change = page.setViewport(viewport)
      viewport.width = 500
      await change
      return [await page.evaluate('innerWidth'), page.viewport()]
    }`
  )
  t.deepEqual(value, [333, { width: 333, height: 444 }])
})
