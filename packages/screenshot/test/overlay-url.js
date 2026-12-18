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
const UNDRAWN_CHARS = [
  ...Array.from({ length: 0x20 }, (_, codePoint) => codePoint).filter(
    codePoint => codePoint !== TAB
  ),
  0xfffe,
  0xffff
]

const capture = (width = WIDTH) =>
  sharp({ create: { width, height: HEIGHT, channels: 3, background: '#fff' } })
    .png()
    .toBuffer()

const titleBar = async (url, theme = 'dark', width = WIDTH) =>
  sharp(await overlay(await capture(width), { browser: theme, margin: 0, scale: 1, url }))
    .extract({ left: 0, top: 0, width, height: BAR_HEIGHT })
    .raw()
    .toBuffer({ resolveWithObject: true })

const inside =
  box =>
    ({ x, y }) =>
      x >= box.x && x < box.x + box.width && y >= box.top && y < box.top + box.height

const insideAddressBar = (x, y) => inside(ADDRESS_BAR)({ x, y })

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
      await titleBar(undefined, theme),
      await titleBar('microlink.io', theme)
    )
    t.true(changed.length > 50, 'the text is drawn')
    t.true(changed.every(({ x, y }) => insideAddressBar(x, y)))
  })
}

test('a url too long for the address bar stays inside it', async t => {
  const changed = differingPixels(await titleBar(), await titleBar('W'.repeat(500)))
  t.true(changed.length > 50)
  t.true(changed.every(({ x, y }) => insideAddressBar(x, y)))
})

const LONG_URLS = {
  m: 'm'.repeat(500),
  W: 'W'.repeat(500),
  i: 'i'.repeat(500),
  'wide characters before narrow ones': '\u4e2d'.repeat(60) + 'i'.repeat(400)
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

test('a tab in the url is drawn as a space', async t => {
  t.deepEqual(differingPixels(await titleBar('a b'), await titleBar('a\tb')), [])
})

test('a window without toolbar writes the url inside its address bar', async t => {
  const changed = differingPixels(
    await titleBar(undefined, 'dark', NARROW_WIDTH),
    await titleBar('microlink.io', 'dark', NARROW_WIDTH)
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
  const narrow = async url =>
    sharp(
      await overlay(
        await sharp({ create: { width: 100, height: 50, channels: 3, background: '#fff' } })
          .png()
          .toBuffer(),
        { browser: 'dark', margin: 0, scale: 1, url }
      )
    )
      .raw()
      .toBuffer({ resolveWithObject: true })
  t.deepEqual(differingPixels(await narrow(), await narrow('microlink.io')), [])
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
    t.is(await browserFrame.addressLabel(url), undefined)
  }
  t.is((await browserFrame.addressLabel(' microlink.io ')).text, 'microlink.io')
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

const shootBar = async (t, overlayOpts) => {
  const browserless = await getBrowserContext(t)
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end('<html><body style="background:#fff"></body></html>')
  })
  const buffer = await browserless.withPage(
    (page, goto) => async () =>
      createScreenshot({ goto })(page)(url, {
        adblock: false,
        timeout: 10000,
        waitUntil: 'load',
        viewport: { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1 },
        overlay: { browser: 'dark', margin: 0, ...overlayOpts }
      })
  )()
  const bar = await sharp(buffer)
    .extract({ left: 0, top: 0, width: WIDTH, height: BAR_HEIGHT })
    .raw()
    .toBuffer({ resolveWithObject: true })
  return { bar, hostname: new URL(url).hostname }
}

test('url true writes the hostname of the loaded page', async t => {
  const { bar, hostname } = await shootBar(t, { url: true })
  t.deepEqual(differingPixels(bar, await titleBar(hostname)), [])
  t.true(differingPixels(bar, await titleBar()).length > 50)
})

test('a url string is written as given', async t => {
  const { bar } = await shootBar(t, { url: 'example.com/pricing' })
  t.deepEqual(differingPixels(bar, await titleBar('example.com/pricing')), [])
})
