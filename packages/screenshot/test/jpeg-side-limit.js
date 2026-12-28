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
  const url = await runServer(t, ({ req, res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(typeof html === 'function' ? html(req) : html)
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

test('a full page whose path is only an extension fails like the jpeg it is captured as', async t => {
  const directory = path.join(tmpdir(), `browserless-${process.pid}-side-limit`)
  t.teardown(() => rm(directory, { force: true, recursive: true }))
  const error = await rejects(t, page({ width: JPEG_MAX_SIDE + 1 }), {
    fullPage: true,
    path: path.join(directory, '.jpeg')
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

const JPEG_SIGNATURE = 'ffd8ff'

const isJpeg = buf => Buffer.from(buf).subarray(0, 3).toString('hex') === JPEG_SIGNATURE

const wide = width => ({ ...ONE_X, width })

const recordProbes = () => {
  const probes = []
  const viewports = []
  const isPageReady = ({ page: browserPage, screenshot }) => {
    probes.push(screenshot)
    viewports.push(browserPage.viewport())
    return true
  }
  return { isPageReady, probes, viewports }
}

const shootWithProbes = async (t, opts, beforeShot) => {
  const { isPageReady, probes, viewports } = recordProbes()
  const data = await shoot(t, page({}), { isPageReady, waitUntil: 'auto', ...opts }, beforeShot)
  return { data, probes, viewports }
}

const sharpLimitMessage = (width, height) => sideLimitMessage(width, height, SHARP_JPEG_MAX_SIDE)

test('a jpeg viewport sharp cannot decode fails before the ready probe', async t => {
  const { isPageReady, probes } = recordProbes()
  const error = await rejects(t, page({}), {
    isPageReady,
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
})

test('a full page jpeg between the two limits is probed as png and encodes', async t => {
  const { data, probes } = await shootWithProbes(t, {
    fullPage: true,
    type: 'jpeg',
    viewport: wide(SHARP_JPEG_MAX_SIDE + 1)
  })
  t.deepEqual(jpegSize(data), { width: SHARP_JPEG_MAX_SIDE + 1, height: 150 })
  t.deepEqual(probes.map(pngSize), [{ width: SHARP_JPEG_MAX_SIDE + 1, height: 150 }])
})

test('a full page on a viewport exactly at the side sharp decodes is probed as jpeg', async t => {
  const { probes } = await shootWithProbes(t, {
    fullPage: true,
    type: 'png',
    viewport: wide(SHARP_JPEG_MAX_SIDE)
  })
  t.deepEqual(probes.map(jpegSize), [{ width: SHARP_JPEG_MAX_SIDE, height: 150 }])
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

test('a custom probe named .jpg with no type is measured as the png it is captured as', async t => {
  const output = path.join(tmpdir(), `browserless-${process.pid}-probe.jpg`)
  t.teardown(() => rm(output, { force: true }))
  const { probes } = await shootWithProbes(t, {
    path: output,
    probe: opts => opts,
    viewport: wide(SHARP_JPEG_MAX_SIDE + 1)
  })
  t.deepEqual(probes.map(pngSize), [{ width: SHARP_JPEG_MAX_SIDE + 1, height: 150 }])
})

test('a full page with no emulated viewport is probed as jpeg', async t => {
  const { probes, viewports } = await shootWithProbes(
    t,
    { fullPage: true, type: 'png', viewport: undefined },
    browserPage => browserPage.setViewport(null)
  )
  t.deepEqual(viewports, [null])
  t.deepEqual(probes.map(isJpeg), [true])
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

const framedPage = height => req => {
  if (req.url === '/frame') return FRAME
  const frame = `http://localhost:${req.socket.localPort}/frame`
  return (
    '<!doctype html><body style="margin:0"><div style="height:900px"></div>' +
    `<iframe src="${frame}" style="display:block;border:0;width:300px;height:200px"></iframe>` +
    `<div style="height:${height - 1100}px"></div></body>`
  )
}

const FRAMED_PAGE_OPTS = { fullPage: true, type: 'jpeg', viewport: NARROW }

test('a full page jpeg whose painted frames sharp cannot decode fails with EIMAGESIZE', async t => {
  const error = await rejects(t, framedPage(SHARP_JPEG_MAX_SIDE + 1), FRAMED_PAGE_OPTS)
  t.is(error.message, sharpLimitMessage(500, SHARP_JPEG_MAX_SIDE + 1))
})

test('a full page jpeg with painted frames exactly at the side sharp decodes encodes', async t => {
  const data = await shoot(t, framedPage(SHARP_JPEG_MAX_SIDE), FRAMED_PAGE_OPTS)
  t.deepEqual(jpegSize(data), { width: 500, height: SHARP_JPEG_MAX_SIDE })
})

const BETWEEN_LIMITS = SHARP_JPEG_MAX_SIDE + 20
const OVER_RASTER_BUDGET = 90000
const PAINT_SIGHTING = 2

const pageThatShrinksWhenItsFrameIsPainted = req => {
  if (req.url === '/frame') return FRAME
  const frame = `http://localhost:${req.socket.localPort}/frame`
  return (
    '<!doctype html><body style="margin:0"><div style="height:900px"></div>' +
    `<iframe id="frame" src="${frame}" style="display:block;border:0;width:300px;height:200px"></iframe>` +
    `<div id="rest" style="height:${OVER_RASTER_BUDGET - 1100}px"></div>` +
    `<script>
      let sightings = 0
      new IntersectionObserver(entries => {
        sightings += entries.filter(entry => entry.isIntersecting).length
        if (sightings === ${PAINT_SIGHTING}) {
          document.getElementById('rest').style.height = '${BETWEEN_LIMITS - 1100}px'
        }
      }).observe(document.getElementById('frame'))
    </script></body>`
  )
}

test('a jpeg that resizes the viewport is not repainted, so sharp does not limit it', async t => {
  const data = await shoot(t, pageThatShrinksWhenItsFrameIsPainted, {
    ...FRAMED_PAGE_OPTS,
    captureBeyondViewport: false
  })
  t.deepEqual(jpegSize(data), { width: 500, height: BETWEEN_LIMITS })
})

test('a scaled jpeg is repainted, so sharp limits it even when the viewport may not grow', async t => {
  const error = await rejects(t, framedPage(OVER_RASTER_BUDGET), {
    ...FRAMED_PAGE_OPTS,
    captureBeyondViewport: false
  })
  t.is(error.message, sharpLimitMessage(471, 84853))
})

const OVER_PIXEL_LIMIT = { deviceScaleFactor: 1, height: 16400, width: 16400 }

test('the blank page check fails with EIMAGESIZE past its pixel limit', async t => {
  const error = await t.throwsAsync(
    shoot(t, page({}), { type: 'png', viewport: OVER_PIXEL_LIMIT, waitUntil: 'auto' }),
    { code: 'EIMAGESIZE' }
  )
  t.is(
    error.message,
    'EIMAGESIZE, Screenshot is 16400x16400 pixels, over the 268402689 pixel limit of the blank page check'
  )
})

test('a capture past the pixel limit of the blank page check is returned without it', async t => {
  const image = await shoot(t, page({}), { type: 'png', viewport: OVER_PIXEL_LIMIT })
  t.deepEqual(pngSize(image), { width: 16400, height: 16400 })
})
