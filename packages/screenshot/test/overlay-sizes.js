'use strict'

const { runServer } = require('@browserless/test')
const { default: test } = require('ava')
const sharp = require('sharp')

const overlay = require('../src/overlay')

const SHOT_COLOR = { r: 200, g: 40, b: 40 }
const BACKGROUND = '#3080f0'
const BAR_CSS_HEIGHT = 38
const RED_LIGHT = { x: 19, y: 19, color: { r: 255, g: 95, b: 87 } }

const solid = (width, height, background = SHOT_COLOR) =>
  sharp({ create: { width, height, channels: 3, background } })
    .png()
    .toBuffer()

const pixelReader = async buffer => {
  const { data, info } = await sharp(buffer).raw().toBuffer({ resolveWithObject: true })
  return {
    info,
    at: (x, y) => {
      const i = (Math.round(y) * info.width + Math.round(x)) * info.channels
      return { r: data[i], g: data[i + 1], b: data[i + 2] }
    }
  }
}

const near = (actual, expected, tolerance = 12) =>
  Math.abs(actual.r - expected.r) <= tolerance &&
  Math.abs(actual.g - expected.g) <= tolerance &&
  Math.abs(actual.b - expected.b) <= tolerance

const framedLayout = ({ width, height, scale, margin = 0.2 }) => {
  const barHeight = Math.round(BAR_CSS_HEIGHT * scale)
  const left = Math.round((width * margin) / 4)
  const top = Math.round(((height + barHeight) * margin) / 2)
  return {
    barHeight,
    left,
    top,
    width: width + left * 2,
    height: height + barHeight + top * 2
  }
}

const CAPTURES = [
  { name: '1280x800 at 2x', width: 2560, height: 1600, scale: 2 },
  { name: '1280x800 at 1x', width: 1280, height: 800, scale: 1 },
  { name: '1920x1080 at 2x', width: 3840, height: 2160, scale: 2 },
  { name: 'a 375x667 phone at 2x', width: 750, height: 1334, scale: 2 },
  { name: 'an iPhone at 3x', width: 1170, height: 2532, scale: 3 },
  { name: 'a full page at 2x', width: 2560, height: 9000, scale: 2 },
  { name: 'a small element at 2x', width: 600, height: 200, scale: 2 },
  { name: 'a fractional 2.625 scale', width: 1080, height: 2400, scale: 2.625 }
]

for (const theme of ['dark', 'light']) {
  for (const capture of CAPTURES) {
    test(`a ${theme} frame fits ${capture.name}`, async t => {
      const { width, height, scale } = capture
      const out = await overlay(await solid(width, height), {
        browser: theme,
        background: BACKGROUND,
        deviceScaleFactor: scale
      })
      const expected = framedLayout(capture)
      const { info, at } = await pixelReader(out)

      t.deepEqual(
        { width: info.width, height: info.height },
        { width: expected.width, height: expected.height }
      )

      const barMiddle = expected.top + expected.barHeight / 2
      t.false(
        near(at(expected.left + width / 2, barMiddle - 6 * scale), SHOT_COLOR),
        'the bar shows above the capture'
      )
      t.true(
        near(
          at(expected.left + RED_LIGHT.x * scale, expected.top + RED_LIGHT.y * scale),
          RED_LIGHT.color,
          24
        ),
        'the close button sits at its CSS position'
      )

      const shotTop = expected.top + expected.barHeight
      t.true(
        near(at(expected.left + 1, shotTop + 1), SHOT_COLOR),
        'the capture starts right under the bar'
      )
      t.true(
        near(at(expected.left + width - 2, shotTop + height - 2), SHOT_COLOR),
        'the capture ends uncropped'
      )
      t.true(near(at(1, 1), { r: 0x30, g: 0x80, b: 0xf0 }), 'the background fills the margin')
    })
  }
}

test('without a browser theme the capture is centered on the background', async t => {
  const out = await overlay(await solid(2560, 9000), {
    background: BACKGROUND,
    deviceScaleFactor: 2
  })
  const { info, at } = await pixelReader(out)
  t.deepEqual({ width: info.width, height: info.height }, { width: 2816, height: 10800 })
  t.true(near(at(128, 901), SHOT_COLOR))
  t.true(near(at(126, 901), { r: 0x30, g: 0x80, b: 0xf0 }))
})

test('a margin of 0 frames the capture edge to edge', async t => {
  const out = await overlay(await solid(1280, 800), {
    browser: 'dark',
    margin: 0,
    deviceScaleFactor: 1
  })
  const { info } = await pixelReader(out)
  t.deepEqual(
    { width: info.width, height: info.height },
    { width: 1280, height: 800 + BAR_CSS_HEIGHT }
  )
})

test('a background image smaller than the canvas covers it', async t => {
  const image = await solid(64, 64, { r: 20, g: 160, b: 60 })
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'image/png')
    res.end(image)
  })
  const out = await overlay(await solid(2560, 1600), {
    browser: 'light',
    background: url,
    deviceScaleFactor: 2
  })
  const { info, at } = await pixelReader(out)
  const expected = framedLayout({ width: 2560, height: 1600, scale: 2 })
  t.deepEqual(
    { width: info.width, height: info.height },
    { width: expected.width, height: expected.height }
  )
  t.true(near(at(1, 1), { r: 20, g: 160, b: 60 }))
  t.true(near(at(info.width - 2, info.height - 2), { r: 20, g: 160, b: 60 }))
})

test('a frame narrower than its window controls keeps them inside the window', async t => {
  const out = await overlay(await solid(40, 30), {
    browser: 'dark',
    background: BACKGROUND,
    deviceScaleFactor: 1
  })
  const { left, top, barHeight } = framedLayout({ width: 40, height: 30, scale: 1 })
  const { at } = await pixelReader(out)
  const yellowLight = { r: 0xfe, g: 0xbc, b: 0x2e }
  t.true(
    near(at(left + 39, top + barHeight / 2), yellowLight, 24),
    'the light shows inside the window'
  )
  t.false(
    near(at(left + 41, top + barHeight / 2), yellowLight, 24),
    'the light stops at the window edge'
  )
})

test('an unknown browser theme frames nothing', async t => {
  const out = await overlay(await solid(1280, 800), { browser: 'safari', background: BACKGROUND })
  const { info } = await pixelReader(out)
  t.deepEqual({ width: info.width, height: info.height }, { width: 1408, height: 960 })
})
