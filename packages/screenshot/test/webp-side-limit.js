'use strict'

const { getBrowserContext, runServer } = require('@browserless/test')
const { default: test } = require('ava')
const { rm } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const path = require('node:path')

const createScreenshot = require('..')

const WEBP_MAX_SIDE = 16383
const RETINA = { deviceScaleFactor: 2, height: 800, width: 1280 }
const ONE_X = { deviceScaleFactor: 1, height: 800, width: 1280 }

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

const isWebp = buf => Buffer.from(buf.subarray(8, 12)).toString('ascii') === 'WEBP'

const pngSize = buf => {
  const bytes = Buffer.from(buf)
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
}

const sideLimitMessage = (width, height) =>
  `EIMAGESIZE, Screenshot is ${width}x${height} pixels, over the ${WEBP_MAX_SIDE} pixel side limit of WebP`

const page = ({ width = 1280, height }) =>
  `<!doctype html><body style="margin:0"><div id="block" style="width:${width}px;height:${height}px;background:#123456"></div></body>`

const shoot = async (t, html, opts, beforeShot = () => {}) => {
  const browserless = await getBrowserContext(t)
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(html)
  })
  return browserless.withPage((browserPage, goto) => async () => {
    await beforeShot(browserPage)
    return createScreenshot({ goto })(browserPage)(url, {
      adblock: false,
      timeout: 20000,
      waitUntil: 'load',
      ...opts
    })
  })()
}

const rejects = (t, html, opts) => t.throwsAsync(shoot(t, html, opts), { code: 'EIMAGESIZE' })

test('a full page webp over the side limit fails at once with EIMAGESIZE', async t => {
  const webpCaptures = []
  let attempts = 0
  let started
  const error = await t.throwsAsync(
    shoot(
      t,
      page({ height: 10000 }),
      { fullPage: true, type: 'webp', viewport: RETINA },
      browserPage => {
        attempts += 1
        started = Date.now()
        const client = browserPage._client()
        const send = client.send.bind(client)
        client.send = (method, params, ...args) => {
          if (method === 'Page.captureScreenshot' && params?.format === 'webp') {
            webpCaptures.push(params)
          }
          return send(method, params, ...args)
        }
      }
    )
  )
  t.is(error.code, 'EIMAGESIZE')
  t.is(error.message, sideLimitMessage(2263, 17678))
  t.is(attempts, 1)
  t.deepEqual(webpCaptures, [])
  t.true(Date.now() - started < 5000, `${Date.now() - started}ms`)
})

test('a full page webp the png budget scales to the side limit encodes', async t => {
  const data = await shoot(t, page({ height: 8589 }), {
    fullPage: true,
    type: 'webp',
    viewport: RETINA
  })
  t.true(isWebp(data))
  t.deepEqual(webpSize(data), { width: 2442, height: WEBP_MAX_SIDE })
})

test('a full page webp inside its side limit stays full resolution', async t => {
  const data = await shoot(t, page({ height: 4000 }), {
    fullPage: true,
    type: 'webp',
    viewport: RETINA
  })
  t.true(isWebp(data))
  t.deepEqual(webpSize(data), { width: 1280 * 2, height: 4000 * 2 })
})

test('a full page webp exactly at the side limit encodes', async t => {
  const data = await shoot(t, page({ height: WEBP_MAX_SIDE }), {
    fullPage: true,
    type: 'webp',
    viewport: ONE_X
  })
  t.deepEqual(webpSize(data), { width: 1280, height: WEBP_MAX_SIDE })
})

test('a full page webp one pixel wider than the side limit fails', async t => {
  const error = await rejects(t, page({ width: WEBP_MAX_SIDE + 1, height: 800 }), {
    fullPage: true,
    type: 'webp',
    viewport: ONE_X
  })
  t.is(error.message, sideLimitMessage(WEBP_MAX_SIDE + 1, 800))
})

test('a full page named .WEBP with no type fails like type webp', async t => {
  const error = await rejects(t, page({ height: 10000 }), {
    fullPage: true,
    path: path.join(tmpdir(), `browserless-${process.pid}-side-limit.WEBP`),
    viewport: RETINA
  })
  t.is(error.message, sideLimitMessage(2263, 17678))
})

test('type png wins over a .webp path past the side limit', async t => {
  const output = path.join(tmpdir(), `browserless-${process.pid}-type-wins.webp`)
  t.teardown(() => rm(output, { force: true }))
  const data = await shoot(t, page({ height: WEBP_MAX_SIDE + 1 }), {
    fullPage: true,
    path: output,
    type: 'png',
    viewport: ONE_X
  })
  t.deepEqual(pngSize(data), { width: 1280, height: WEBP_MAX_SIDE + 1 })
})

test('a null type is a png, whatever the path is named', async t => {
  const output = path.join(tmpdir(), `browserless-${process.pid}-null-type.webp`)
  t.teardown(() => rm(output, { force: true }))
  const data = await shoot(t, page({ height: WEBP_MAX_SIDE + 1 }), {
    fullPage: true,
    path: output,
    type: null,
    viewport: ONE_X
  })
  t.deepEqual(pngSize(data), { width: 1280, height: WEBP_MAX_SIDE + 1 })
})

test('a full page with no type or path keeps a side past the webp limit', async t => {
  const data = await shoot(t, page({ height: 10000 }), { fullPage: true, viewport: RETINA })
  t.true(pngSize(data).height > WEBP_MAX_SIDE)
})

test('a webp viewport over the side limit fails with EIMAGESIZE', async t => {
  const viewport = { deviceScaleFactor: 2, height: 9000, width: 1280 }
  const error = await rejects(t, page({ height: 800 }), { type: 'webp', viewport })
  t.is(error.message, sideLimitMessage(2560, 18000))
})

test('a png viewport past the webp side limit encodes', async t => {
  const viewport = { deviceScaleFactor: 2, height: 9000, width: 1280 }
  const data = await shoot(t, page({ height: 800 }), { type: 'png', viewport })
  t.deepEqual(pngSize(data), { width: 2560, height: 18000 })
})

test('a webp viewport over the side limit fails before the ready probe', async t => {
  const viewport = { deviceScaleFactor: 2, height: 9000, width: 1280 }
  const error = await rejects(t, page({ height: 800 }), {
    type: 'webp',
    viewport,
    waitUntil: 'auto'
  })
  t.is(error.message, sideLimitMessage(2560, 18000))
})

test('a webp element over the side limit fails with EIMAGESIZE', async t => {
  const error = await rejects(t, page({ height: 9000 }), {
    element: '#block',
    type: 'webp',
    viewport: RETINA,
    waitUntil: 'auto'
  })
  t.is(error.message, sideLimitMessage(2560, 18000))
})

test('a webp clip scaled inside the side limit encodes', async t => {
  const data = await shoot(t, page({ height: 9000 }), {
    clip: { height: 9000, scale: 0.5, width: 1280, x: 0, y: 0 },
    type: 'webp',
    viewport: RETINA
  })
  t.deepEqual(webpSize(data), { width: 1280, height: 9000 })
})

test('a webp clip past the side limit encodes the part inside the viewport', async t => {
  const data = await shoot(t, page({ height: 800 }), {
    captureBeyondViewport: false,
    clip: { height: 20000, width: 20000, x: 0, y: 0 },
    type: 'webp',
    viewport: ONE_X
  })
  t.deepEqual(webpSize(data), { width: 1280, height: 800 })
})

test('a webp clip past the side limit encodes the part a scrolled viewport shows', async t => {
  const scrolled =
    '<!doctype html><body style="margin:0"><div style="width:20000px;height:20000px;background:#123456"></div>' +
    "<script>addEventListener('load', () => scrollTo(17000, 17000))</script></body>"
  const data = await shoot(t, scrolled, {
    captureBeyondViewport: false,
    clip: { height: 20000, width: 20000, x: 0, y: 0 },
    type: 'webp',
    viewport: ONE_X
  })
  t.deepEqual(webpSize(data), { width: 1280, height: 800 })
})

test('a webp clip inside the viewport ignores its scale, as puppeteer does', async t => {
  const viewport = { deviceScaleFactor: 2, height: 9000, width: 1280 }
  const error = await rejects(t, page({ height: 9000 }), {
    captureBeyondViewport: false,
    clip: { height: 9000, scale: 0.5, width: 1280, x: 0, y: 0 },
    type: 'webp',
    viewport
  })
  t.is(error.message, sideLimitMessage(2560, 18000))
})

test('a fractional webp clip is measured after puppeteer rounds it', async t => {
  const data = await shoot(t, page({ height: 800 }), {
    clip: { height: 100, width: 16383.6, x: 0.8, y: 0 },
    type: 'webp',
    viewport: ONE_X
  })
  t.deepEqual(webpSize(data), { width: WEBP_MAX_SIDE, height: 100 })
})

test('a webp probe is measured again after isPageReady changes the viewport', async t => {
  let calls = 0
  const error = await rejects(t, page({ height: 800 }), {
    isPageReady: async ({ page: browserPage }) => {
      calls += 1
      if (calls > 1) return true
      await browserPage.setViewport({ deviceScaleFactor: 2, height: 9000, width: 1280 })
      return false
    },
    type: 'webp',
    viewport: RETINA,
    waitUntil: 'auto'
  })
  t.is(error.message, sideLimitMessage(2560, 18000))
  t.is(calls, 1)
})

test('a custom full page webp probe over the side limit fails before it captures', async t => {
  const error = await rejects(t, page({ height: 10000 }), {
    fullPage: true,
    probe: opts => opts,
    type: 'webp',
    viewport: RETINA,
    waitUntil: 'auto'
  })
  t.is(error.message, sideLimitMessage(2560, 20000))
})

test('a custom full page png probe is captured unscaled, past the png budget', async t => {
  const probes = []
  await shoot(t, page({ height: 10000 }), {
    fullPage: true,
    isPageReady: ({ screenshot }) => {
      probes.push(pngSize(screenshot))
      return true
    },
    probe: opts => opts,
    type: 'png',
    viewport: RETINA,
    waitUntil: 'auto'
  })
  t.deepEqual(probes, [{ width: 2560, height: 20000 }])
})

test('a webp viewport capture with no emulated viewport encodes', async t => {
  const data = await shoot(t, page({ height: 800 }), { type: 'webp' }, browserPage =>
    browserPage.setViewport(null)
  )
  t.true(isWebp(data))
})

test('a webp overlay past the side limit fails with EIMAGESIZE', async t => {
  const viewport = { deviceScaleFactor: 1, height: 14000, width: 1280 }
  const error = await rejects(t, page({ height: 800 }), {
    overlay: { background: '#fff' },
    type: 'webp',
    viewport
  })
  t.is(error.message, sideLimitMessage(1408, 16800))
})

test('a png overlay past the webp side limit encodes', async t => {
  const viewport = { deviceScaleFactor: 1, height: 14000, width: 1280 }
  const data = await shoot(t, page({ height: 800 }), {
    overlay: { background: '#fff' },
    type: 'png',
    viewport
  })
  t.deepEqual(pngSize(data), { width: 1408, height: 16800 })
})
