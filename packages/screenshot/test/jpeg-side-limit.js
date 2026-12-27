'use strict'

const { getBrowserContext, runServer } = require('@browserless/test')
const { default: test } = require('ava')
const { rm } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const path = require('node:path')

const createScreenshot = require('..')

const JPEG_MAX_SIDE = 65535
const SHARP_JPEG_MAX_SIDE = 65500
const ONE_X = { deviceScaleFactor: 1, height: 150, width: 1280 }
const RETINA = { deviceScaleFactor: 2, height: 800, width: 1280 }

const jpegSize = buf => {
  const bytes = Buffer.from(buf)
  let offset = 2
  while (bytes[offset + 1] < 0xc0 || bytes[offset + 1] > 0xc2) {
    offset += 2 + bytes.readUInt16BE(offset + 2)
  }
  return { width: bytes.readUInt16BE(offset + 7), height: bytes.readUInt16BE(offset + 5) }
}

const pngSize = buf => {
  const bytes = Buffer.from(buf)
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
}

const sideLimitMessage = (width, height, limit = JPEG_MAX_SIDE) =>
  `EIMAGESIZE, Screenshot is ${width}x${height} pixels, over the ${limit} pixel side limit of JPEG`

const page = ({ width = 1280, height = 100 }) =>
  `<!doctype html><body style="margin:0"><div style="width:${width}px;height:${height}px;background:#123456"></div></body>`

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
      viewport: ONE_X,
      waitUntil: 'load',
      ...opts
    })
  })()
}

const rejects = (t, html, opts) => t.throwsAsync(shoot(t, html, opts), { code: 'EIMAGESIZE' })

for (const waitUntil of ['load', 'auto']) {
  test(`a full page jpeg wider than the side limit fails with EIMAGESIZE (waitUntil ${waitUntil})`, async t => {
    const captures = []
    let attempts = 0
    const error = await t.throwsAsync(
      shoot(
        t,
        page({ width: JPEG_MAX_SIDE + 1 }),
        { fullPage: true, type: 'jpeg', waitUntil },
        browserPage => {
          attempts += 1
          const client = browserPage._client()
          const send = client.send.bind(client)
          client.send = (method, params, ...args) => {
            if (method === 'Page.captureScreenshot' && params?.captureBeyondViewport) {
              captures.push(params)
            }
            return send(method, params, ...args)
          }
        }
      )
    )
    t.is(error.code, 'EIMAGESIZE')
    t.is(error.message, sideLimitMessage(JPEG_MAX_SIDE + 1, 150))
    t.is(attempts, 1)
    t.deepEqual(captures, [])
  })
}

test('a full page jpeg exactly at the side limit encodes', async t => {
  const data = await shoot(t, page({ width: JPEG_MAX_SIDE }), { fullPage: true, type: 'jpeg' })
  t.deepEqual(jpegSize(data), { width: JPEG_MAX_SIDE, height: 150 })
})

test('a full page jpeg inside the side limit stays full resolution', async t => {
  const data = await shoot(t, page({ height: 4000 }), {
    fullPage: true,
    type: 'jpeg',
    viewport: RETINA
  })
  t.deepEqual(jpegSize(data), { width: 2560, height: 8000 })
})

test('a full page jpeg taller than the side limit fails with EIMAGESIZE', async t => {
  const error = await rejects(t, page({ width: 100, height: JPEG_MAX_SIDE + 1 }), {
    fullPage: true,
    type: 'jpeg',
    viewport: { ...ONE_X, width: 100 }
  })
  t.is(error.message, sideLimitMessage(100, JPEG_MAX_SIDE + 1))
})

test('a full page named .JPG with no type fails like type jpeg', async t => {
  const output = path.join(tmpdir(), `browserless-${process.pid}-side-limit.JPG`)
  t.teardown(() => rm(output, { force: true }))
  const error = await rejects(t, page({ width: JPEG_MAX_SIDE + 1 }), {
    fullPage: true,
    path: output
  })
  t.is(error.message, sideLimitMessage(JPEG_MAX_SIDE + 1, 150))
})

test('a jpeg clip is measured after its scale', async t => {
  const error = await rejects(t, page({ width: 40000 }), {
    clip: { height: 100, scale: 2, width: 40000, x: 0, y: 0 },
    type: 'jpeg'
  })
  t.is(error.message, sideLimitMessage(80000, 200))
})

test('a full page png wider than the jpeg side limit encodes', async t => {
  const data = await shoot(t, page({ width: JPEG_MAX_SIDE + 1 }), { fullPage: true, type: 'png' })
  t.deepEqual(pngSize(data), { width: JPEG_MAX_SIDE + 1, height: 150 })
})

const PNG_SIGNATURE = '89504e470d0a1a0a'
const JPEG_SIGNATURE = 'ffd8ff'

const startsWith = (buf, signature) =>
  Buffer.from(buf)
    .subarray(0, signature.length / 2)
    .toString('hex') === signature

const wide = width => ({ ...ONE_X, width })

const shootWithProbes = async (t, opts, beforeShot) => {
  const probes = []
  const viewports = []
  const data = await shoot(
    t,
    page({}),
    {
      isPageReady: ({ page: browserPage, screenshot }) => {
        probes.push(screenshot)
        viewports.push(browserPage.viewport())
        return true
      },
      waitUntil: 'auto',
      ...opts
    },
    beforeShot
  )
  return { data, probes, viewports }
}

const sharpLimitMessage = (width, height) => sideLimitMessage(width, height, SHARP_JPEG_MAX_SIDE)

test('a jpeg viewport sharp cannot decode fails before the ready probe', async t => {
  const probes = []
  const error = await rejects(t, page({}), {
    isPageReady: ({ screenshot }) => {
      probes.push(screenshot)
      return true
    },
    type: 'jpeg',
    viewport: wide(SHARP_JPEG_MAX_SIDE + 1),
    waitUntil: 'auto'
  })
  t.is(error.message, sharpLimitMessage(SHARP_JPEG_MAX_SIDE + 1, 150))
  t.deepEqual(probes, [])
})

test('a jpeg viewport exactly at the side sharp decodes is its own ready probe', async t => {
  const { data, probes } = await shootWithProbes(t, {
    type: 'jpeg',
    viewport: wide(SHARP_JPEG_MAX_SIDE)
  })
  t.deepEqual(jpegSize(data), { width: SHARP_JPEG_MAX_SIDE, height: 150 })
  t.is(probes.length, 1)
})

test('a jpeg viewport sharp cannot decode encodes when nothing decodes it', async t => {
  const data = await shoot(t, page({}), { type: 'jpeg', viewport: wide(JPEG_MAX_SIDE) })
  t.deepEqual(jpegSize(data), { width: JPEG_MAX_SIDE, height: 150 })
})

test('a full page on a viewport sharp cannot decode as jpeg is probed as png', async t => {
  const { data, probes } = await shootWithProbes(t, {
    fullPage: true,
    type: 'png',
    viewport: wide(JPEG_MAX_SIDE + 1)
  })
  t.deepEqual(pngSize(data), { width: JPEG_MAX_SIDE + 1, height: 150 })
  t.deepEqual(probes.map(pngSize), [{ width: JPEG_MAX_SIDE + 1, height: 150 }])
  t.true(startsWith(probes[0], PNG_SIGNATURE))
})

test('a full page jpeg between the two limits is probed as png and encodes', async t => {
  const { data, probes } = await shootWithProbes(t, {
    fullPage: true,
    type: 'jpeg',
    viewport: wide(SHARP_JPEG_MAX_SIDE + 1)
  })
  t.deepEqual(jpegSize(data), { width: SHARP_JPEG_MAX_SIDE + 1, height: 150 })
  t.deepEqual(probes.map(pngSize), [{ width: SHARP_JPEG_MAX_SIDE + 1, height: 150 }])
  t.true(startsWith(probes[0], PNG_SIGNATURE))
})

test('a full page on a viewport exactly at the side sharp decodes is probed as jpeg', async t => {
  const { probes } = await shootWithProbes(t, {
    fullPage: true,
    type: 'png',
    viewport: wide(SHARP_JPEG_MAX_SIDE)
  })
  t.deepEqual(probes.map(jpegSize), [{ width: SHARP_JPEG_MAX_SIDE, height: 150 }])
  t.true(startsWith(probes[0], JPEG_SIGNATURE))
})

test('a custom jpeg probe sharp cannot decode fails with EIMAGESIZE', async t => {
  const error = await t.throwsAsync(
    shootWithProbes(t, {
      fullPage: true,
      probe: () => ({ type: 'jpeg' }),
      type: 'png',
      viewport: wide(SHARP_JPEG_MAX_SIDE + 1)
    }),
    { code: 'EIMAGESIZE' }
  )
  t.is(error.message, sharpLimitMessage(SHARP_JPEG_MAX_SIDE + 1, 150))
})

test('a full page with no emulated viewport is probed as jpeg', async t => {
  const { probes, viewports } = await shootWithProbes(
    t,
    { fullPage: true, type: 'png', viewport: undefined },
    browserPage => browserPage.setViewport(null)
  )
  t.deepEqual(viewports, [null])
  t.is(probes.length, 1)
  t.true(startsWith(probes[0], JPEG_SIGNATURE))
})

test('a jpeg capture an overlay cannot decode fails with EIMAGESIZE', async t => {
  const error = await rejects(t, page({}), {
    overlay: { background: '#fff' },
    type: 'jpeg',
    viewport: wide(SHARP_JPEG_MAX_SIDE + 1)
  })
  t.is(error.message, sharpLimitMessage(SHARP_JPEG_MAX_SIDE + 1, 150))
})

const NARROW = { deviceScaleFactor: 1, height: 600, width: 500 }
const FRAME = '<!doctype html><body style="margin:0;background:#f00"></body>'

const shootFramedPage = async (t, { height }) => {
  const browserless = await getBrowserContext(t)
  const url = await runServer(t, ({ req, res }) => {
    res.setHeader('content-type', 'text/html')
    if (req.url === '/frame') return res.end(FRAME)
    const frame = `http://localhost:${req.socket.localPort}/frame`
    res.end(
      '<!doctype html><body style="margin:0"><div style="height:900px"></div>' +
        `<iframe src="${frame}" style="display:block;border:0;width:300px;height:200px"></iframe>` +
        `<div style="height:${height - 1100}px"></div></body>`
    )
  })
  t.not(new URL(url).hostname, 'localhost')
  return browserless.withPage(
    (browserPage, goto) => async () =>
      createScreenshot({ goto })(browserPage)(url, {
        adblock: false,
        fullPage: true,
        timeout: 20000,
        type: 'jpeg',
        viewport: NARROW,
        waitUntil: 'load'
      })
  )()
}

test('a full page jpeg whose painted frames sharp cannot decode fails with EIMAGESIZE', async t => {
  const error = await t.throwsAsync(shootFramedPage(t, { height: SHARP_JPEG_MAX_SIDE + 1 }), {
    code: 'EIMAGESIZE'
  })
  t.is(error.message, sharpLimitMessage(500, SHARP_JPEG_MAX_SIDE + 1))
})

test('a full page jpeg with painted frames exactly at the side sharp decodes encodes', async t => {
  const data = await shootFramedPage(t, { height: SHARP_JPEG_MAX_SIDE })
  t.deepEqual(jpegSize(data), { width: 500, height: SHARP_JPEG_MAX_SIDE })
})
