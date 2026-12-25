'use strict'

const { runServer } = require('@browserless/test')
const { default: test } = require('ava')
const sharp = require('sharp')
const { inspect } = require('util')

const browserFrame = require('../src/overlay/browser-frame')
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
        scale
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
    scale: 2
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
    scale: 1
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
    scale: 2
  })
  const { info, at } = await pixelReader(out)
  const expected = framedLayout({ width: 2560, height: 1600, scale: 2 })
  t.deepEqual(
    { width: info.width, height: info.height },
    { width: expected.width, height: expected.height }
  )
  t.true(near(at(1, 1), { r: 20, g: 160, b: 60 }))
  t.true(near(at(info.width - 2, info.height - 2), { r: 20, g: 160, b: 60 }))
  t.true(
    near(at(expected.left + RED_LIGHT.x * 2, expected.top + RED_LIGHT.y * 2), RED_LIGHT.color, 24),
    'the frame is drawn over the image'
  )
  t.true(near(at(expected.left + 1, expected.top + expected.barHeight + 1), SHOT_COLOR))
})

const FIRST_ATTEMPT_FAILURES = {
  'cut short of its content length': (res, image) => {
    res.setHeader('content-length', image.length)
    res.write(image.subarray(0, 8), () => res.socket.end())
  },
  'dropped before the response': res => res.socket.destroy()
}

for (const [failure, fail] of Object.entries(FIRST_ATTEMPT_FAILURES)) {
  test(`a background image ${failure} is retried`, async t => {
    const image = await solid(64, 64, { r: 20, g: 160, b: 60 })
    let requests = 0
    const url = await runServer(t, ({ res }) => {
      res.setHeader('content-type', 'image/png')
      if (++requests > 1) return res.end(image)
      fail(res, image)
    })
    const out = await overlay(await solid(40, 30), { browser: 'light', background: url, scale: 1 })
    const { at } = await pixelReader(out)
    t.true(near(at(1, 1), { r: 20, g: 160, b: 60 }))
    t.is(requests, 2)
  })
}

const SIGNATURE = 's1gn4ture'

const FAILED_DOWNLOADS = [
  {
    failure: 'is missing',
    fail: res => {
      res.statusCode = 404
      res.end()
    },
    expected: {
      name: 'HTTPError',
      code: 'ERR_NON_2XX_3XX_RESPONSE',
      message: 'Response code 404 (Not Found)'
    }
  },
  {
    failure: 'never answers',
    fail: res => res.socket.destroy(),
    expected: { name: 'RequestError', code: 'ECONNRESET', message: 'socket hang up' }
  }
]

for (const { failure, fail, expected } of FAILED_DOWNLOADS) {
  test(`a signed background that ${failure} keeps its url out of the error`, async t => {
    const url = await runServer(t, ({ res }) => fail(res))
    const error = await t.throwsAsync(async () =>
      overlay(await solid(40, 30), {
        browser: 'light',
        background: `${url}?sig=${SIGNATURE}`,
        scale: 1
      })
    )
    t.false(inspect(error, { showHidden: true, depth: Infinity }).includes(SIGNATURE))
    t.is(error.name, expected.name)
    t.is(error.code, expected.code)
    t.is(error.message, expected.message)
  })
}

test('a frame narrower than its window controls keeps them inside the window', async t => {
  const out = await overlay(await solid(40, 30), {
    browser: 'dark',
    background: BACKGROUND,
    scale: 1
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

const DARK = { control: { r: 0x62, g: 0x62, b: 0x63 }, newTab: { r: 0x23, g: 0x23, b: 0x26 } }

const darkFrame = async (width, opts) => {
  const out = await overlay(await solid(width, 100), {
    browser: 'dark',
    background: BACKGROUND,
    scale: 1,
    ...opts
  })
  const { left, top } = framedLayout({ width, height: 100, scale: 1 })
  const { at } = await pixelReader(out)
  return { at: (x, y) => at(left + x, top + y) }
}

const isControl = pixel => near(pixel, DARK.control, 6)

test('a frame 560 CSS pixels wide draws the toolbar buttons', async t => {
  const { at } = await darkFrame(560)
  t.false(isControl(at(134, 18)), 'the gap between forward and sidebar shows the bar')
  t.true(near(at(560 - 6, 25), DARK.newTab, 6), 'the new tab button is drawn')
})

test('a frame 559 CSS pixels wide drops the toolbar for the address bar', async t => {
  const { at } = await darkFrame(559)
  t.true(isControl(at(134, 18)), 'the address bar starts next to the window controls')
  t.true(isControl(at(559 - 16, 18)), 'the address bar reaches the right gap')
  t.false(isControl(at(559 - 8, 18)), 'the address bar stops before the edge')
  t.false(near(at(559 - 6, 25), DARK.newTab, 6), 'the new tab button is dropped')
})

test('a wide frame centers an address bar 40% of its width', async t => {
  const { at } = await darkFrame(1280)
  t.false(isControl(at(380, 18)))
  t.true(isControl(at(388, 18)))
  t.true(isControl(at(892, 18)))
  t.false(isControl(at(900, 18)))
})

test('a frame near the toolbar width keeps the address bar clear of the left buttons', async t => {
  const { at } = await darkFrame(600)
  t.false(isControl(at(185, 18)))
  t.true(isControl(at(193, 18)))
  t.true(isControl(at(425, 18)))
  t.false(isControl(at(433, 18)))
})

test('a frame without a scale draws the bar at 1x', async t => {
  const out = await overlay(await solid(1280, 800), { browser: 'dark', margin: 0 })
  const { info } = await pixelReader(out)
  t.deepEqual(
    { width: info.width, height: info.height },
    { width: 1280, height: 800 + BAR_CSS_HEIGHT }
  )
})

for (const margin of ['50%', '0.5', 0.5]) {
  test(`a margin of ${JSON.stringify(margin)} is a ratio of the framed capture`, async t => {
    const out = await overlay(await solid(1280, 800), {
      browser: 'dark',
      background: BACKGROUND,
      margin,
      scale: 1
    })
    const { info } = await pixelReader(out)
    const expected = framedLayout({ width: 1280, height: 800, scale: 1, margin: 0.5 })
    t.deepEqual(
      { width: info.width, height: info.height },
      { width: expected.width, height: expected.height }
    )
  })
}

test('a gradient background is drawn as a gradient', async t => {
  const out = await overlay(await solid(200, 100), {
    background: 'linear-gradient(90deg, #ff0000 0%, #0000ff 100%)'
  })
  const { info, at } = await pixelReader(out)
  t.true(near(at(1, info.height / 2), { r: 255, g: 0, b: 0 }, 24))
  t.true(near(at(info.width - 2, info.height / 2), { r: 0, g: 0, b: 255 }, 24))
})

for (const background of ['', null, undefined]) {
  test(`a ${JSON.stringify(background) ?? 'missing'} background is transparent`, async t => {
    const out = await overlay(await solid(200, 100), { background })
    const { data, info } = await sharp(out).raw().toBuffer({ resolveWithObject: true })
    t.is(info.channels, 4)
    t.is(data[3], 0)
  })
}

test('a background image without a browser theme centers the capture', async t => {
  const image = await solid(64, 64, { r: 20, g: 160, b: 60 })
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'image/png')
    res.end(image)
  })
  const out = await overlay(await solid(1000, 500), { background: url })
  const { info, at } = await pixelReader(out)
  t.deepEqual({ width: info.width, height: info.height }, { width: 1100, height: 600 })
  t.true(near(at(49, 300), { r: 20, g: 160, b: 60 }))
  t.true(near(at(51, 51), SHOT_COLOR))
})

test('a frame never draws a negative size, however small the window', async t => {
  const negativeSize = /(?:width|height|r)="-/
  for (let width = 1; width <= 120; width++) {
    for (const height of [1, 10, 60]) {
      const { defs, body } = (await browserFrame('dark', { width, height, scale: 1 })).markup({
        left: 0,
        top: 0
      })
      t.false(negativeSize.test(defs + body), `${width}x${height}`)
    }
  }
})

test('a scale too small for a whole pixel still draws a one pixel bar', async t => {
  const out = await overlay(await solid(40, 30), { browser: 'dark', margin: 0, scale: 0.01 })
  const { info } = await pixelReader(out)
  t.deepEqual({ width: info.width, height: info.height }, { width: 40, height: 31 })
})
