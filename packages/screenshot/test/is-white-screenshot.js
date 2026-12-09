'use strict'

const { default: test } = require('ava')
const { readFile } = require('fs/promises')
const sharp = require('sharp')

const isWhite = require('../src/is-white-screenshot')

test('true', async t => {
  t.true(await isWhite(await readFile('./test/fixtures/white-5k.jpg')))
  t.true(await isWhite(await readFile('./test/fixtures/white-5k.png')))
  t.true(await isWhite(await readFile('./test/fixtures/capture-near-white.png')))
})

test('false', async t => {
  t.false(await isWhite(await readFile('./test/fixtures/no-white-5k.jpg')))
  t.false(await isWhite(await readFile('./test/fixtures/no-white-5k.png')))
})

test('sampling skips non-grid pixels', t => {
  const width = 4
  const height = 4
  const channels = 4
  const data = Buffer.alloc(width * height * channels, 253)
  const offGridOffset = (1 * width + 1) * channels
  data[offGridOffset] = 0

  t.true(isWhite.isWhiteSampledImage(data, { width, height, channels }))
})

test('sampling detects differences on sampled grid pixels', t => {
  const width = 4
  const height = 4
  const channels = 4
  const data = Buffer.alloc(width * height * channels, 253)
  const onGridOffset = (2 * width + 2) * channels
  data[onGridOffset] = 0

  t.false(isWhite.isWhiteSampledImage(data, { width, height, channels }))
})

test('sampling tolerates tiny near-white channel variance', t => {
  const width = 4
  const height = 4
  const channels = 4
  const data = Buffer.alloc(width * height * channels, 253)
  const onGridOffset = (2 * width + 2) * channels
  data[onGridOffset + 2] = 254

  t.true(isWhite.isWhiteSampledImage(data, { width, height, channels }))
})

test('a very large white image is still detected as white', async t => {
  const largeWhiteJpeg = await sharp({
    create: { width: 10000, height: 10000, channels: 3, background: '#ffffff' }
  })
    .jpeg({ quality: 90 })
    .toBuffer()
  t.true(await isWhite(largeWhiteJpeg))
})
