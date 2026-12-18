'use strict'

const { getBrowserContext, runServer } = require('@browserless/test')
const { default: test } = require('ava')
const sharp = require('sharp')

const createScreenshot = require('..')
const overlay = require('../src/overlay')

const WIDTH = 1280
const HEIGHT = 300
const BAR_HEIGHT = 38
const ADDRESS_BAR = { x: WIDTH * 0.3, width: WIDTH * 0.4, top: 7, height: 23 }

const capture = () =>
  sharp({ create: { width: WIDTH, height: HEIGHT, channels: 3, background: '#fff' } })
    .png()
    .toBuffer()

const titleBar = async (url, theme = 'dark') =>
  sharp(await overlay(await capture(), { browser: theme, margin: 0, scale: 1, url }))
    .extract({ left: 0, top: 0, width: WIDTH, height: BAR_HEIGHT })
    .raw()
    .toBuffer({ resolveWithObject: true })

const insideAddressBar = (x, y) =>
  x >= ADDRESS_BAR.x &&
  x < ADDRESS_BAR.x + ADDRESS_BAR.width &&
  y >= ADDRESS_BAR.top &&
  y < ADDRESS_BAR.top + ADDRESS_BAR.height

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

for (const char of ['m', 'W', 'i']) {
  test(`a long url of ${char} is cut with an ellipsis that fits the address bar`, async t => {
    const long = differingPixels(await titleBar(), await titleBar(char.repeat(500)))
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
