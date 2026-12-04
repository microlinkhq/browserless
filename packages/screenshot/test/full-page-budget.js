'use strict'

const { getBrowserContext, runServer } = require('@browserless/test')
const { default: test } = require('ava')

const createScreenshot = require('..')

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47])
const FULL_PAGE_PNG_PIXELS = 40000000

const webpSize = buf => {
  const bytes = Buffer.from(buf)
  const chunk = bytes.toString('ascii', 12, 16)
  if (chunk === 'VP8 ') {
    return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff }
  }
  if (chunk === 'VP8L') {
    const bits = bytes.readUInt32LE(21)
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 }
  }
  return { width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1 }
}

const WEBP_MAX_SIDE = 16383

const pngSize = buf => {
  const bytes = Buffer.from(buf)
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
}

const page = height =>
  `<!doctype html><body style="margin:0"><div style="height:${height}px;background:#123456"></div></body>`

const shoot = async (t, html, viewport, type = 'png') => {
  const browserless = await getBrowserContext(t)
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(html)
  })
  return browserless.withPage((browserPage, goto) => async () => {
    const screenshot = createScreenshot({ goto })(browserPage)
    return screenshot(url, {
      adblock: false,
      fullPage: true,
      timeout: 20000,
      type,
      viewport,
      waitUntil: 'load'
    })
  })()
}

test('a full page past the png budget is scaled down', async t => {
  const data = await shoot(t, page(20000), { deviceScaleFactor: 2, height: 800, width: 1280 })
  t.deepEqual(Buffer.from(data.subarray(0, 4)), PNG_MAGIC)
  const { height, width } = pngSize(data)
  t.true(width * height <= FULL_PAGE_PNG_PIXELS, `${width}x${height}`)
  t.true(height > 20000, `${width}x${height}`)
  t.true(height < 20000 * 2, `${width}x${height}`)
  t.true(width < 1280 * 2, `${width}x${height}`)
})

test('a full page inside the png budget stays full resolution', async t => {
  const data = await shoot(t, page(2000), { deviceScaleFactor: 2, height: 800, width: 1280 })
  t.deepEqual(Buffer.from(data.subarray(0, 4)), PNG_MAGIC)
  const { height } = pngSize(data)
  t.true(height >= 2000 * 2)
})

test('a full page webp taller than webp allows fails at once with EIMAGESIZE', async t => {
  const browserless = await getBrowserContext(t)
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(page(10000))
  })
  const webpCaptures = []
  let attempts = 0
  const started = Date.now()
  const error = await t.throwsAsync(
    browserless.withPage((browserPage, goto) => async () => {
      attempts += 1
      const screenshot = browserPage.screenshot.bind(browserPage)
      browserPage.screenshot = opts => {
        if (opts?.type === 'webp') webpCaptures.push(opts)
        return screenshot(opts)
      }
      return createScreenshot({ goto })(browserPage)(url, {
        adblock: false,
        fullPage: true,
        timeout: 20000,
        type: 'webp',
        viewport: { deviceScaleFactor: 2, height: 800, width: 1280 },
        waitUntil: 'load'
      })
    })()
  )
  t.is(error.code, 'EIMAGESIZE')
  t.is(
    error.message,
    `EIMAGESIZE, Page is 2560x20000 device pixels, over the ${WEBP_MAX_SIDE} pixel side limit of WebP`
  )
  t.is(attempts, 1)
  t.deepEqual(webpCaptures, [])
  t.true(Date.now() - started < 5000, `${Date.now() - started}ms`)
})

test('a full page webp inside its side limit stays full resolution', async t => {
  const data = await shoot(
    t,
    page(4000),
    { deviceScaleFactor: 2, height: 800, width: 1280 },
    'webp'
  )
  t.is(Buffer.from(data.subarray(8, 12)).toString('ascii'), 'WEBP')
  t.deepEqual(webpSize(data), { width: 1280 * 2, height: 4000 * 2 })
})

test('a full page png of the same height keeps its full side', async t => {
  const data = await shoot(t, page(10000), { deviceScaleFactor: 2, height: 800, width: 1280 })
  const { height } = pngSize(data)
  t.true(height > WEBP_MAX_SIDE, `${height}`)
})
