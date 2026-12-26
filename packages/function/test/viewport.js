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

const run = (url, code, gotoOpts) =>
  browserlessFunction(code, {
    getBrowserless: () => browserless,
    timeout: 120000,
    gotoOpts
  })(url)

const READ_PAGE = `async ({ page, device }) => {
  const window = await page.evaluate(() => ({
    width: innerWidth,
    height: innerHeight,
    scale: devicePixelRatio,
    touch: navigator.maxTouchPoints > 0
  }))
  return { window, viewport: page.viewport(), device: device.viewport }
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
