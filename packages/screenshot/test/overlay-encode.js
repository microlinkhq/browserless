'use strict'

const { runServer } = require('@browserless/test')
const { readFile, rm } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { default: test } = require('ava')
const sharp = require('sharp')

const overlay = require('../src/overlay')

const TALL = { width: 1280, height: 14000 }
const SIDE_LIMIT =
  'EIMAGESIZE, Screenshot is 1408x16800 pixels, over the 16383 pixel side limit of WebP'

const screenshot = ({ width = 20, height = 20 } = {}) =>
  sharp({
    limitInputPixels: false,
    create: {
      width,
      height,
      channels: 3,
      background: { r: 200, g: 40, b: 40 }
    }
  })
    .png()
    .toBuffer()

const encode = (shot, opts) =>
  overlay(shot, {
    background: '#c84',
    margin: 0,
    ...opts
  })

const isWebp = buf =>
  buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP'

test('a null overlay quality is omitted', async t => {
  const shot = await screenshot()
  t.deepEqual(
    await encode(shot, { quality: null, type: 'jpeg' }),
    await encode(shot, { type: 'jpeg' })
  )
})

test('an overlay quality of 0 encodes at the encoder floor', async t => {
  const shot = await screenshot()
  t.deepEqual(
    await encode(shot, { quality: 0, type: 'jpeg' }),
    await encode(shot, { quality: 1, type: 'jpeg' })
  )
})

test('a fractional overlay quality is rounded before encoding', async t => {
  const shot = await screenshot()
  t.deepEqual(
    await encode(shot, { quality: 42.5, type: 'jpeg' }),
    await encode(shot, { quality: 43, type: 'jpeg' })
  )
})

test('a string overlay quality encodes as that number', async t => {
  const shot = await screenshot()
  t.deepEqual(
    await encode(shot, { quality: '80', type: 'jpeg' }),
    await encode(shot, { quality: 80, type: 'jpeg' })
  )
})

test('a webp overlay quality of 0 encodes at the encoder floor', async t => {
  const shot = await screenshot()
  const floor = await encode(shot, { quality: 0, type: 'webp' })
  t.true(isWebp(floor))
  t.deepEqual(floor, await encode(shot, { quality: 1, type: 'webp' }))
})

test('an overlay path with no extension is a png file', async t => {
  const filepath = join(tmpdir(), `overlay-encode-${process.pid}`)
  t.teardown(() => rm(filepath, { force: true }))
  const info = await encode(await screenshot(), { path: filepath })
  t.is(info.format, 'png')
  t.deepEqual((await readFile(filepath)).subarray(0, 4), Buffer.from([0x89, 0x50, 0x4e, 0x47]))
})

test('a .WEBP overlay path past the side limit fails with EIMAGESIZE', async t => {
  const filepath = join(tmpdir(), `overlay-encode-${process.pid}.WEBP`)
  t.teardown(() => rm(filepath, { force: true }))
  const error = await t.throwsAsync(
    encode(await screenshot(TALL), {
      background: '#fff',
      margin: 0.2,
      path: filepath
    }),
    { code: 'EIMAGESIZE' }
  )
  t.is(error.message, SIDE_LIMIT)
})

test('an overlay type WEBP past the side limit fails with EIMAGESIZE', async t => {
  const error = await t.throwsAsync(
    encode(await screenshot(TALL), {
      background: '#fff',
      margin: 0.2,
      type: 'WEBP'
    }),
    { code: 'EIMAGESIZE' }
  )
  t.is(error.message, SIDE_LIMIT)
})

const sharpJpegLimit = (width, height) =>
  `EIMAGESIZE, Screenshot is ${width}x${height} pixels, over the 65500 pixel side limit of JPEG`

for (const type of ['jpeg', 'jpg', 'JPEG', 'jpe']) {
  test(`an overlay type ${type} past the JPEG side limit fails with EIMAGESIZE`, async t => {
    const shot = await screenshot({ width: 65501 })
    const error = await t.throwsAsync(encode(shot, { type }), { code: 'EIMAGESIZE' })
    t.is(error.message, sharpJpegLimit(65501, 20))
  })
}

test('a jpeg overlay taller than the JPEG side limit fails with EIMAGESIZE', async t => {
  const shot = await screenshot({ height: 60000 })
  const error = await t.throwsAsync(encode(shot, { margin: 0.2, type: 'jpeg' }), {
    code: 'EIMAGESIZE'
  })
  t.is(error.message, sharpJpegLimit(22, 72000))
})

const imageBackground = async t => {
  const image = await screenshot()
  return runServer(t, ({ res }) => {
    res.setHeader('content-type', 'image/png')
    res.end(image)
  })
}

test('a jpeg overlay exactly at the JPEG side limit encodes', async t => {
  const background = await imageBackground(t)
  const data = await encode(await screenshot({ width: 65500 }), { background, type: 'jpeg' })
  t.is((await sharp(data).metadata()).width, 65500)
})

test('a png overlay past the JPEG side limit encodes', async t => {
  const background = await imageBackground(t)
  const data = await encode(await screenshot({ width: 65536 }), { background, type: 'png' })
  t.is((await sharp(data).metadata()).width, 65536)
})

const overlaySideLimit = (width, height) =>
  `EIMAGESIZE, Screenshot is ${width}x${height} pixels, over the 32767 pixel side limit of the overlay`

for (const [name, size] of [
  ['wider', { width: 32768, height: 20 }],
  ['taller', { width: 20, height: 32768 }]
]) {
  test(`a color overlay ${name} than an SVG canvas allows fails with EIMAGESIZE`, async t => {
    const error = await t.throwsAsync(encode(await screenshot(size), { type: 'png' }), {
      code: 'EIMAGESIZE'
    })
    t.is(error.message, overlaySideLimit(size.width, size.height))
  })
}

test('a framed overlay on an image background past the SVG side limit fails with EIMAGESIZE', async t => {
  const background = await imageBackground(t)
  const error = await t.throwsAsync(
    encode(await screenshot({ width: 32768 }), { background, browser: 'dark' }),
    { code: 'EIMAGESIZE' }
  )
  t.is(error.message, overlaySideLimit(32768, 58))
})

test('a color overlay exactly at the SVG side limit encodes', async t => {
  const data = await encode(await screenshot({ width: 32767 }), { browser: 'dark' })
  const { width, height } = await sharp(data).metadata()
  t.deepEqual([width, height], [32767, 58])
})

const overlayPixelLimit = (width, height) =>
  `EIMAGESIZE, Screenshot is ${width}x${height} pixels, over the 268402689 pixel limit of the overlay`

const OVER_PIXEL_LIMIT = { width: 32767, height: 8192 }
const AT_PIXEL_LIMIT = { width: 16383, height: 16383 }

test('a color overlay past the pixel limit fails with EIMAGESIZE', async t => {
  const error = await t.throwsAsync(encode(await screenshot(OVER_PIXEL_LIMIT), { type: 'png' }), {
    code: 'EIMAGESIZE'
  })
  t.is(error.message, overlayPixelLimit(32767, 8192))
})

test('a framed overlay on an image background past the pixel limit fails with EIMAGESIZE', async t => {
  const background = await imageBackground(t)
  const error = await t.throwsAsync(
    encode(await screenshot(OVER_PIXEL_LIMIT), { background, browser: 'dark' }),
    { code: 'EIMAGESIZE' }
  )
  t.is(error.message, overlayPixelLimit(32767, 8230))
})

test('a capture past the pixel limit on an image background fails with EIMAGESIZE', async t => {
  const background = await imageBackground(t)
  const error = await t.throwsAsync(
    encode(await screenshot(OVER_PIXEL_LIMIT), { background, margin: 0.2 }),
    { code: 'EIMAGESIZE' }
  )
  t.is(error.message, overlayPixelLimit(32767, 8192))
})

test('a color overlay exactly at the pixel limit encodes', async t => {
  const data = await encode(await screenshot(AT_PIXEL_LIMIT), { type: 'png' })
  const { width, height } = await sharp(data, { limitInputPixels: false }).metadata()
  t.deepEqual({ width, height }, AT_PIXEL_LIMIT)
})

test('an image background canvas past the pixel limit encodes a capture under it', async t => {
  const background = await imageBackground(t)
  const data = await encode(await screenshot({ width: 1000, height: 500 }), {
    background,
    margin: 32
  })
  const { width, height } = await sharp(data, { limitInputPixels: false }).metadata()
  t.deepEqual([width, height], [17000, 16500])
})

test('a framed canvas past the limits fails before the address bar is drawn', async t => {
  const error = await t.throwsAsync(
    encode(await screenshot({ width: 90000 }), {
      browser: 'dark',
      scale: 400,
      url: 'https://example.com'
    }),
    { code: 'EIMAGESIZE' }
  )
  t.is(error.message, overlaySideLimit(90000, 15220))
})
