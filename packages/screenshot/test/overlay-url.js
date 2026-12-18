'use strict'

const { getBrowserContext, runServer } = require('@browserless/test')
const { default: test } = require('ava')
const sharp = require('sharp')

const createScreenshot = require('..')
const overlay = require('../src/overlay')
const addressBarText = require('../src/overlay/address-bar-text')
const browserFrame = require('../src/overlay/browser-frame')

const WIDTH = 1280
const HEIGHT = 300
const BAR_HEIGHT = 38
const ADDRESS_BAR = { x: WIDTH * 0.3, width: WIDTH * 0.4, top: 7, height: 23 }
const NARROW_WIDTH = 400
const NARROW_ADDRESS_BAR = { x: 78, width: NARROW_WIDTH - 12 - 78, top: 7, height: 23 }
const TAB = 0x09
const codePoints = (first, last) =>
  Array.from({ length: last - first + 1 }, (_, index) => first + index)
const UNDRAWN_CHARS = [
  ...codePoints(0x00, 0x1f).filter(codePoint => codePoint !== TAB),
  ...codePoints(0x7f, 0x9f),
  0xfffe,
  0xffff
]
const FAMILY = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}'

const capture = (width = WIDTH) =>
  sharp({ create: { width, height: HEIGHT, channels: 3, background: '#fff' } })
    .png()
    .toBuffer()

const titleBar = async (url, { theme = 'dark', width = WIDTH, scale = 1 } = {}) =>
  sharp(await overlay(await capture(width * scale), { browser: theme, margin: 0, scale, url }))
    .extract({ left: 0, top: 0, width: width * scale, height: BAR_HEIGHT * scale })
    .raw()
    .toBuffer({ resolveWithObject: true })

const inside =
  box =>
    ({ x, y }) =>
      x >= box.x && x < box.x + box.width && y >= box.top && y < box.top + box.height

const differingPixels = (a, b) => {
  const pixels = []
  const { width, channels } = a.info
  for (let i = 0; i < a.data.length; i += channels) {
    if (a.data.compare(b.data, i, i + channels, i, i + channels) !== 0) {
      const pixel = i / channels
      pixels.push({ x: pixel % width, y: Math.floor(pixel / width) })
    }
  }
  return pixels
}

for (const theme of ['dark', 'light']) {
  test(`a ${theme} frame writes the url inside the address bar`, async t => {
    const changed = differingPixels(
      await titleBar(undefined, { theme }),
      await titleBar('microlink.io', { theme })
    )
    t.true(changed.length > 50, 'the text is drawn')
    t.true(changed.every(inside(ADDRESS_BAR)))
  })
}

test('a url too long for the address bar stays inside it', async t => {
  const changed = differingPixels(await titleBar(), await titleBar('W'.repeat(500)))
  t.true(changed.length > 50)
  t.true(changed.every(inside(ADDRESS_BAR)))
})

const LONG_URLS = {
  m: 'm'.repeat(500),
  W: 'W'.repeat(500),
  i: 'i'.repeat(500),
  'wide characters before narrow ones': '\u4e2d'.repeat(60) + 'i'.repeat(400),
  'combining marks after wide letters': 'W'.repeat(80) + 'e\u0301'.repeat(400),
  'thousands of characters': 'W'.repeat(5000),
  'color emoji': '\u{1F600}'.repeat(30) + 'i'.repeat(400)
}

for (const [name, url] of Object.entries(LONG_URLS)) {
  test(`a long url of ${name} is cut with an ellipsis that fits the address bar`, async t => {
    const long = differingPixels(await titleBar(), await titleBar(url))
    const xs = long.map(({ x }) => x)
    t.true(Math.min(...xs) > ADDRESS_BAR.x + 4, 'the first character is not clipped')
    t.true(
      Math.max(...xs) < ADDRESS_BAR.x + ADDRESS_BAR.width - 4,
      'the ellipsis ends inside the address bar'
    )
  })
}

test('a url with markup characters is drawn as text', async t => {
  const changed = differingPixels(await titleBar(), await titleBar('a&b<c>"d\''))
  t.true(changed.length > 20)
})

test('a url with the end of a CDATA section is drawn as text', async t => {
  const changed = differingPixels(await titleBar(), await titleBar('a]]>b'))
  t.true(changed.length > 20)
})

test('control characters and noncharacters are dropped from the url', async t => {
  const plain = await titleBar('ab')
  for (const codePoint of UNDRAWN_CHARS) {
    const url = `a${String.fromCharCode(codePoint)}b`
    t.deepEqual(differingPixels(plain, await titleBar(url)), [], codePoint.toString(16))
  }
})

test('the characters around the C1 controls are drawn', async t => {
  const plain = await titleBar('ab')
  for (const url of ['a~b', 'a\u00a0b']) {
    t.true(differingPixels(plain, await titleBar(url)).length > 0, url)
  }
})

test('a url of only zero width characters leaves the address bar empty', async t => {
  t.deepEqual(differingPixels(await titleBar(), await titleBar('\u200b'.repeat(3))), [])
})

test('a tab in the url is drawn as a space', async t => {
  t.deepEqual(differingPixels(await titleBar('a b'), await titleBar('a\tb')), [])
})

test('a window without toolbar writes the url inside its address bar', async t => {
  const changed = differingPixels(
    await titleBar(undefined, { width: NARROW_WIDTH }),
    await titleBar('microlink.io', { width: NARROW_WIDTH })
  )
  t.true(changed.length > 50, 'the text is drawn')
  t.true(changed.every(inside(NARROW_ADDRESS_BAR)))
})

test('an empty or blank url leaves the address bar empty', async t => {
  const empty = await titleBar()
  t.deepEqual(differingPixels(empty, await titleBar('')), [])
  t.deepEqual(differingPixels(empty, await titleBar('   ')), [])
  t.deepEqual(differingPixels(empty, await titleBar(false)), [])
})

test('a window too narrow for any character leaves the address bar empty', async t => {
  t.deepEqual(
    differingPixels(
      await titleBar(undefined, { width: 100 }),
      await titleBar('microlink.io', { width: 100 })
    ),
    []
  )
  const frame = await browserFrame('dark', {
    width: 100,
    height: 50,
    scale: 1,
    url: 'microlink.io'
  })
  const { body } = frame.markup({ left: 0, top: 0 })
  t.false(body.includes('<text'))
})

test('a missing, blank or non string url has no label', async t => {
  for (const url of [undefined, false, true, '', '   ', '\u0001']) {
    t.is(await browserFrame.addressLabel(url, ADDRESS_BAR, 1), undefined)
  }
  t.is((await browserFrame.addressLabel(' microlink.io ', ADDRESS_BAR, 1)).text, 'microlink.io')
})

test('the label starts on a whole device pixel, so it renders as measured', async t => {
  for (const unit of [1, 2, 2.625, 3]) {
    const { x } = await browserFrame.addressLabel('microlink.io', ADDRESS_BAR, unit)
    const deviceX = (ADDRESS_BAR.x + x) * unit
    t.true(Math.abs(deviceX - Math.round(deviceX)) < 1e-9, `${unit}x starts at ${deviceX}`)
  }
})

const FONT_FAMILY = "-apple-system, 'SF Pro Text', 'Helvetica Neue', Helvetica, Arial, sans-serif"

const inkSpanInBox = async (label, box, unit) => {
  const width = Math.round(box.width * unit)
  const height = Math.ceil(24 * unit)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><g transform="translate(${Math.round(
    label.x * unit
  )} 0) scale(${unit})"><text x="0" y="18" font-family="${FONT_FAMILY}" font-size="12">${
    label.text
  }</text></g></svg>`
  const { data } = await sharp(Buffer.from(svg))
    .extractChannel('alpha')
    .raw()
    .toBuffer({ resolveWithObject: true })
  let first = width
  let last = -1
  for (let index = 0; index < data.length; index++) {
    if (data[index] === 0) continue
    first = Math.min(first, index % width)
    last = Math.max(last, index % width)
  }
  return { first, last }
}

test('the label ink is centered, even for a glyph that reaches left of its origin', async t => {
  const box = { x: 78, width: 30 }
  for (const unit of [1, 3, 120]) {
    const label = await browserFrame.addressLabel('j', box, unit)
    const { first, last } = await inkSpanInBox(label, box, unit)
    const offCenter = (first + last + 1) / 2 - (box.width * unit) / 2
    t.true(Math.abs(offCenter) <= 1, `${unit}x is ${offCenter}px off center`)
  }
})

test('text hidden past invisible wide characters still ends with an ellipsis', async t => {
  const gapped = 'a' + '\u2003'.repeat(42) + 'b'
  t.true((await browserFrame.addressLabel(gapped, ADDRESS_BAR, 1)).text.endsWith('\u2026'))
  const spaced = 'a' + '\u2003'.repeat(30) + 'b'
  t.is((await browserFrame.addressLabel(spaced, ADDRESS_BAR, 1)).text, spaced)
})

test('a url past 2048 characters is cut there with an ellipsis, between whole graphemes', async t => {
  const wide = { x: 0, width: 20000 }
  const { text } = await browserFrame.addressLabel('i'.repeat(3000), wide, 1)
  t.is(text, 'i'.repeat(2047) + '\u2026')
  const atCap = await browserFrame.addressLabel('i'.repeat(2047) + FAMILY, wide, 1)
  t.is(atCap.text, 'i'.repeat(2047) + '\u2026')
  t.is((await browserFrame.addressLabel('i'.repeat(2048), wide, 1)).text, 'i'.repeat(2048))
})

test('an address bar with room for no character but the ellipsis draws the ellipsis', async t => {
  const tight = { x: 0, width: 28 }
  t.is((await browserFrame.addressLabel('WWWW', tight, 1)).text, '\u2026')
  t.is((await browserFrame.addressLabel('W', tight, 1)).text, 'W')
  t.is(
    (await browserFrame.addressLabel('a' + '\u0301'.repeat(3000), ADDRESS_BAR, 1)).text,
    '\u2026'
  )
  t.is(await browserFrame.addressLabel('WWWW', { x: 0, width: 18 }, 1), undefined)
})

test('a long url is cut between whole graphemes', async t => {
  const { text: label } = await browserFrame.addressLabel(FAMILY.repeat(200), ADDRESS_BAR, 1)
  t.true(label.endsWith(FAMILY + '\u2026'))
  t.is((label.length - 1) % FAMILY.length, 0)
})

test('a window without room for text at 3x leaves the address bar empty', async t => {
  const narrow = await sharp({
    create: { width: 240, height: 30, channels: 3, background: '#fff' }
  })
    .png()
    .toBuffer()
  const framed = url => overlay(narrow, { browser: 'dark', margin: 0, scale: 3, url })
  t.true((await framed('microlink.io')).equals(await framed()))
})

test('a long url at 2x is cut with an ellipsis that fits the address bar', async t => {
  const at2x = { scale: 2 }
  const xs = differingPixels(
    await titleBar(undefined, at2x),
    await titleBar('i'.repeat(500), at2x)
  ).map(({ x }) => x)
  t.true(Math.min(...xs) > (ADDRESS_BAR.x + 4) * 2)
  t.true(Math.max(...xs) < (ADDRESS_BAR.x + ADDRESS_BAR.width - 4) * 2)
})

test('a long url in a window wider than an svg can be measured still fits', async t => {
  const tiny = await sharp({ create: { width: 2400, height: 10, channels: 3, background: '#fff' } })
    .png()
    .toBuffer()
  const framed = await overlay(tiny, {
    browser: 'dark',
    margin: 0,
    scale: 0.01,
    url: 'W'.repeat(5000)
  })
  t.deepEqual(
    await sharp(framed)
      .metadata()
      .then(({ width }) => width),
    2400
  )
})

test('url true reads the hostname of the page without www', t => {
  t.is(addressBarText(true, 'https://www.apple.com/mac'), 'apple.com')
  t.is(addressBarText(true, 'https://shop.www.apple.com/'), 'shop.www.apple.com')
  t.is(addressBarText(true, 'https://www.xn--mnchen-3ya.de/'), 'm\u00fcnchen.de')
  t.is(addressBarText(true, 'http://[::1]:3000/'), '[::1]')
  t.is(addressBarText(true, 'about:blank'), '')
  t.is(addressBarText(true, ''), undefined)
})

test('a url that is not true is passed as given', t => {
  for (const url of ['microlink.io/docs', 'www.apple.com', false, undefined]) {
    t.is(addressBarText(url, 'https://www.apple.com/mac'), url)
  }
})

const shootBar = async (t, overlayOpts, screenshotOpts = page => ({ waitUntil: 'load' })) => {
  const browserless = await getBrowserContext(t)
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end('<html><body style="background:#fff"></body></html>')
  })
  let finalUrl
  const buffer = await browserless.withPage((page, goto) => async () => {
    const screenshot = await createScreenshot({ goto })(page)(url, {
      adblock: false,
      timeout: 10000,
      viewport: { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1 },
      overlay: { browser: 'dark', margin: 0, ...overlayOpts },
      ...screenshotOpts(page, url)
    })
    finalUrl = page.url()
    return screenshot
  })()
  const bar = await sharp(buffer)
    .extract({ left: 0, top: 0, width: WIDTH, height: BAR_HEIGHT })
    .raw()
    .toBuffer({ resolveWithObject: true })
  return { bar, hostname: new URL(url).hostname, finalUrl }
}

test('url true writes the hostname of the loaded page', async t => {
  const { bar, hostname } = await shootBar(t, { url: true })
  t.deepEqual(differingPixels(bar, await titleBar(hostname)), [])
  t.true(differingPixels(bar, await titleBar()).length > 50)
})

test('url true writes the hostname of the page that was captured, not of a later one', async t => {
  const elsewhere = url => url.replace('127.0.0.1', 'localhost')
  const { bar, hostname, finalUrl } = await shootBar(t, { url: true }, (page, url) => ({
    isPageReady: async () => {
      if (page.url() !== elsewhere(url)) await page.goto(elsewhere(url))
      return true
    }
  }))
  t.is(new URL(finalUrl).hostname, 'localhost')
  t.deepEqual(differingPixels(bar, await titleBar(hostname)), [])
})

test('a url string is written as given', async t => {
  const { bar } = await shootBar(t, { url: 'example.com/pricing' })
  t.deepEqual(differingPixels(bar, await titleBar('example.com/pricing')), [])
})
