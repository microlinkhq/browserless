'use strict'

const { getBrowserContext, runServer } = require('@browserless/test')
const { default: test } = require('ava')
const sharp = require('sharp')

const createScreenshot = require('..')

const BAR_CSS_HEIGHT = 38
const MARGIN = 0.2
const FULL_PAGE_PNG_PIXELS = 40000000

const page = ({ height = 600 } = {}) =>
  `<html><body style="margin:0;background:#c84"><div id="card" style="width:300px;height:100px;background:#26c"></div><div style="height:${height}px"></div></body></html>`

const shoot = async (t, opts, html = page()) => {
  const browserless = await getBrowserContext(t)
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(html)
  })
  const buffer = await browserless.withPage(
    (page, goto) => async () =>
      createScreenshot({ goto })(page)(url, {
        adblock: false,
        timeout: 10000,
        waitUntil: 'load',
        ...opts,
        overlay: { browser: 'light', background: '#c1c1c1', ...opts.overlay }
      })
  )()
  return sharp(buffer).metadata()
}

const framed = ({ width, height, scale }) => {
  const bar = Math.round(BAR_CSS_HEIGHT * scale)
  return {
    width: width + Math.round((width * MARGIN) / 4) * 2,
    height: height + bar + Math.round(((height + bar) * MARGIN) / 2) * 2
  }
}

const size = ({ width, height }) => ({ width, height })

test('a framed capture at deviceScaleFactor 1 fits the viewport', async t => {
  const viewport = { width: 1024, height: 640, deviceScaleFactor: 1 }
  t.deepEqual(size(await shoot(t, { viewport })), framed({ width: 1024, height: 640, scale: 1 }))
})

test('a framed phone capture fits the phone viewport', async t => {
  const viewport = { width: 375, height: 667, deviceScaleFactor: 3, isMobile: true }
  t.deepEqual(size(await shoot(t, { viewport })), framed({ width: 1125, height: 2001, scale: 3 }))
})

test('a framed full page capture fits the whole document', async t => {
  const viewport = { width: 800, height: 600, deviceScaleFactor: 2 }
  const meta = await shoot(t, { viewport, fullPage: true }, page({ height: 2900 }))
  t.deepEqual(size(meta), framed({ width: 1600, height: 6000, scale: 2 }))
})

test('a framed element capture fits the element', async t => {
  const viewport = { width: 800, height: 600, deviceScaleFactor: 2 }
  const meta = await shoot(t, { viewport, element: '#card' })
  t.deepEqual(size(meta), framed({ width: 600, height: 200, scale: 2 }))
})

test('a framed capture at deviceScaleFactor 0 draws the bar at the rendered scale', async t => {
  const viewport = { width: 1024, height: 640, deviceScaleFactor: 0 }
  t.deepEqual(size(await shoot(t, { viewport })), framed({ width: 1024, height: 640, scale: 1 }))
})

test('a framed full page past the pixel budget draws the bar at the captured scale', async t => {
  const viewport = { width: 1280, height: 800, deviceScaleFactor: 2 }
  const meta = await shoot(t, { viewport, fullPage: true }, page({ height: 19900 }))
  const scale = Math.sqrt(FULL_PAGE_PNG_PIXELS / (1280 * 2 * 20000 * 2))
  const width = Math.round(1280 * 2 * scale)
  const height = Math.round(20000 * 2 * scale)
  t.deepEqual(size(meta), framed({ width, height, scale: width / 1280 }))
})

test('a framed capture without a viewport draws the bar at 1x', async t => {
  const browserless = await getBrowserContext(t)
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(page())
  })
  const [raw, framedShot] = await browserless.withPage((browserPage, goto) => async () => {
    await browserPage.setViewport(null)
    const screenshot = createScreenshot({ goto })(browserPage)
    const opts = { adblock: false, timeout: 10000, waitUntil: 'load' }
    return [
      await screenshot(url, opts),
      await screenshot(url, { ...opts, overlay: { browser: 'light', background: '#c1c1c1' } })
    ]
  })()
  const capture = await sharp(raw).metadata()
  t.deepEqual(
    size(await sharp(framedShot).metadata()),
    framed({ width: capture.width, height: capture.height, scale: 1 })
  )
})

for (const waitUntil of ['load', 'auto']) {
  test(`a framed clip with a scale draws the bar at the clip scale with waitUntil ${waitUntil}`, async t => {
    const viewport = { width: 800, height: 600, deviceScaleFactor: 2 }
    const clip = { x: 0, y: 0, width: 400, height: 200, scale: 0.5 }
    t.deepEqual(
      size(await shoot(t, { viewport, clip, waitUntil })),
      framed({ width: 400, height: 200, scale: 1 })
    )
  })
}

for (const captureBeyondViewport of [false, null]) {
  test(`a framed clip with captureBeyondViewport ${captureBeyondViewport} draws the bar at the scale Chrome captured`, async t => {
    const viewport = { width: 800, height: 600, deviceScaleFactor: 2 }
    const clip = { x: 0, y: 0, width: 400, height: 200, scale: 0.5 }
    const meta = await shoot(t, { viewport, clip, captureBeyondViewport })
    const chromeScale = captureBeyondViewport === null ? 1 : 2
    t.deepEqual(
      size(meta),
      framed({ width: 400 * chromeScale, height: 200 * chromeScale, scale: chromeScale })
    )
  })
}

test('a framed capture from a probe that scales its clip draws the bar at the probe scale', async t => {
  const viewport = { width: 800, height: 600, deviceScaleFactor: 2 }
  const clip = { x: 0, y: 0, width: 400, height: 200, scale: 0.5 }
  const meta = await shoot(t, { viewport, waitUntil: 'auto', probe: opts => ({ ...opts, clip }) })
  t.deepEqual(size(meta), framed({ width: 400, height: 200, scale: 1 }))
})

test('a framed probe capture keeps its scale when isPageReady changes the viewport', async t => {
  const viewport = { width: 800, height: 600, deviceScaleFactor: 1 }
  const isPageReady = async ({ page: browserPage }) => {
    await browserPage.setViewport({ ...viewport, deviceScaleFactor: 2 })
    return true
  }
  const meta = await shoot(t, { viewport, waitUntil: 'auto', isPageReady })
  t.deepEqual(size(meta), framed({ width: 800, height: 600, scale: 1 }))
})
