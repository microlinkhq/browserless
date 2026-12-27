'use strict'

const { getBrowserContext, runServer } = require('@browserless/test')
const { default: test } = require('ava')
const { rm } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const path = require('node:path')

const createScreenshot = require('..')

const JPEG_MAX_SIDE = 65535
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

const sideLimitMessage = (width, height) =>
  `EIMAGESIZE, Screenshot is ${width}x${height} pixels, over the ${JPEG_MAX_SIDE} pixel side limit of JPEG`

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
