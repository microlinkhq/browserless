'use strict'

const { readFile, rm } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { default: test } = require('ava')
const sharp = require('sharp')

const overlay = require('../src/overlay')

const VIEWPORT = { deviceScaleFactor: 1, height: 30, width: 40 }
const TALL = { deviceScaleFactor: 1, height: 14000, width: 1280 }
const SIDE_LIMIT =
  'EIMAGESIZE, Screenshot is 1408x16800 pixels, over the 16383 pixel side limit of WebP'

const screenshot = () =>
  sharp({
    create: {
      width: 20,
      height: 20,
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
    viewport: VIEWPORT,
    ...opts
  })

const isWebp = buf =>
  buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP'

test('a null overlay quality encodes at the encoder floor', async t => {
  const shot = await screenshot()
  t.deepEqual(
    await encode(shot, { quality: null, type: 'jpeg' }),
    await encode(shot, { quality: 1, type: 'jpeg' })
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
    encode(await screenshot(), {
      background: '#fff',
      margin: 0.2,
      path: filepath,
      viewport: TALL
    }),
    { code: 'EIMAGESIZE' }
  )
  t.is(error.message, SIDE_LIMIT)
})

test('an overlay type WEBP past the side limit fails with EIMAGESIZE', async t => {
  const error = await t.throwsAsync(
    encode(await screenshot(), {
      background: '#fff',
      margin: 0.2,
      type: 'WEBP',
      viewport: TALL
    }),
    { code: 'EIMAGESIZE' }
  )
  t.is(error.message, SIDE_LIMIT)
})
