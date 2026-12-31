'use strict'

const sharp = require('sharp')
const { default: test } = require('ava')
const { runServer } = require('@browserless/test')
const { getBrowserContext } = require('@browserless/test/create')({
  timeout: 120000,
  pipe: (process.env.BRAND_TRANSPORT ?? 'pipe') === 'pipe'
})

const sessionModule = require('../src/session')
const createBrand = require('..')

const EXTRACT_TIMEOUT = 60000
const SCREENSHOT_SCALE = 2
const NO_GROUPS = { colors: false, typography: false, layout: false, components: false }

const sessionHooks = new WeakMap()
const openSession = sessionModule.openSession
sessionModule.openSession = async (page, limits) => {
  const session = await openSession(page, limits)
  return sessionHooks.get(page)?.(session) ?? session
}

const neverAnswer = (page, method) =>
  sessionHooks.set(page, session => {
    const send = session.send
    session.send = (name, params) => (name === method ? new Promise(() => {}) : send(name, params))
    return session
  })

const svgDataUrl = svg => `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`

const RAKUTEN_LOGO =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 36"><rect width="120" height="36" fill="#BF0000"/></svg>'

const FRAMER_SYMBOL =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 24'%3E%3Cpath d='M0 0h16v8H8zM0 8h8l8 8H8v8l-8-8z' fill='%23000'/%3E%3C/svg%3E"

const HUBSPOT_LOGO = svgDataUrl(
  '<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 30"><defs><style>.cls-1{fill:#ff5c35}.cls-2{fill:#213343}</style></defs><circle class="cls-1" cx="15" cy="15" r="12"/><rect class="cls-2" x="32" y="8" width="64" height="14"/></svg>'
)

const page = ({ head = '', body }) =>
  `<!doctype html><html><head><meta charset="utf-8"><style>body { margin: 0; font-family: Helvetica, sans-serif; background: #FFFFFF; color: #111111 } header { display: flex; align-items: center; height: 64px; padding: 0 24px }</style>${head}</head><body>${body}<main><p>Content</p></main></body></html>`

const RAKUTEN = page({
  head: '<style>.logo--39sSh { width: 120px; height: 36px; background-image: url(/logo.svg); background-size: contain; background-repeat: no-repeat }</style>',
  body: '<header><a href="/?l-id=pc_header_logo"><div class="logo--39sSh r-logo-big--4xwF5" alt-text="Logo"></div></a><nav><a href="/search">Search</a></nav></header>'
})

const FRAMER = page({
  head: `<style>.logo { display: flex; align-items: center; gap: 8px; color: #000000; text-decoration: none } .symbol { width: 16px; height: 24px; background-image: url("${FRAMER_SYMBOL}"); background-size: contain } .logo p { margin: 0; font-size: 22px; font-weight: 700 }</style>`,
  body: '<header><nav><a class="logo" href="/"><div class="symbol"></div><p>Framer</p></a><a href="/pricing">Pricing</a></nav></header>'
})

const HUBSPOT = page({
  body: `<header><a href="https://hubspot.example/" aria-label="HubSpot Home"><img alt="HubSpot" width="100" height="30" src="${HUBSPOT_LOGO}"></a></header>`
})

const serve = (t, html) =>
  runServer(t, ({ req, res }) => {
    if (req.url === '/logo.svg') {
      res.setHeader('content-type', 'image/svg+xml')
      return res.end(RAKUTEN_LOGO)
    }
    res.setHeader('content-type', 'text/html')
    res.end(html)
  })

const openPage = async (t, html) => {
  const browserless = await getBrowserContext(t)
  const target = await browserless.page()
  t.teardown(() => target.isClosed() || target.close())
  await target.goto(await serve(t, html), { waitUntil: 'load' })
  return target
}

const readWordmark = async (t, html, options = {}) => {
  const target = await openPage(t, html)
  return createBrand.extract(target, { timeout: EXTRACT_TIMEOUT, groups: NO_GROUPS, ...options })
}

const pixelsOf = async ({ url }) => {
  const png = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true })
  const darkColumns = new Set()
  for (let index = 0; index < data.length; index += info.channels) {
    if (data[index] + data[index + 1] + data[index + 2] < 200) {
      darkColumns.add((index / info.channels) % info.width)
    }
  }
  return { info, darkColumns }
}

test('the rendered wordmark is not read unless asked for', async t => {
  const result = await readWordmark(t, RAKUTEN, { wordmark: undefined })
  t.deepEqual(result, { partial: false })
})

test('a CSS background-image in the home link is read with its rendered box (rakuten)', async t => {
  const { wordmark, partial } = await readWordmark(t, RAKUTEN, { wordmark: true })
  t.false(partial)
  t.like(wordmark, { source: 'background', width: 120, height: 36, text: '' })
  t.true(wordmark.url.endsWith('/logo.svg'), wordmark.url)
  t.is(wordmark.screenshot, undefined)
})

test('a data: svg background with live text beside it is read with the text (framer)', async t => {
  const { wordmark } = await readWordmark(t, FRAMER, { wordmark: true })
  t.like(wordmark, { source: 'background', width: 16, height: 24, text: 'Framer' })
  t.true(wordmark.url.startsWith('data:image/svg+xml,'), wordmark.url)
})

test('the screenshot of a part image, part text wordmark holds both (framer)', async t => {
  const { wordmark, partial } = await readWordmark(t, FRAMER, { wordmark: { screenshot: true } })
  t.false(partial)
  const { screenshot } = wordmark
  t.true(screenshot.url.startsWith('data:image/png;base64,'))
  t.true(screenshot.width / screenshot.height >= 1.5, JSON.stringify(screenshot))
  const { info, darkColumns } = await pixelsOf(screenshot)
  t.deepEqual([info.width, info.height], [screenshot.width, screenshot.height])
  const symbolEdge = 16 * SCREENSHOT_SCALE
  t.true(
    [...darkColumns].some(column => column < symbolEdge),
    'the symbol is in the screenshot'
  )
  t.true(
    [...darkColumns].some(column => column > symbolEdge + 8 * SCREENSHOT_SCALE),
    'the text is in the screenshot'
  )
})

test('an img whose src is a data: svg is read as the img the page shows (hubspot)', async t => {
  const { wordmark } = await readWordmark(t, HUBSPOT, { wordmark: { screenshot: true } })
  t.like(wordmark, { source: 'img', url: HUBSPOT_LOGO, width: 100, height: 30, text: '' })
  t.like(wordmark.screenshot, { width: 200, height: 60 })
  const { info } = await pixelsOf(wordmark.screenshot)
  t.deepEqual([info.width, info.height], [200, 60])
})

test('a home link to the index page is a home link (booking)', async t => {
  const { wordmark } = await readWordmark(
    t,
    page({
      body: '<header><a data-testid="header-booking-logo" aria-label="Booking.com" href="/index.html?aid=304142&label=header"><svg width="120" height="20" viewBox="0 0 120 20"><rect width="120" height="20" fill="#003580"/></svg></a><a href="/help.html" aria-label="Customer support">Help</a></header>'
    }),
    { wordmark: true }
  )
  t.like(wordmark, { source: 'svg', width: 120, height: 20 })
})

test('an inline svg in the home link is answered as its markup', async t => {
  const { wordmark } = await readWordmark(
    t,
    page({
      body: '<header><a href="/"><svg width="150" height="40" viewBox="0 0 150 40"><rect width="150" height="40" fill="#635BFF"/></svg></a></header>'
    }),
    { wordmark: true }
  )
  t.like(wordmark, { source: 'svg', width: 150, height: 40 })
  t.true(wordmark.svg.startsWith('<svg'), wordmark.svg)
})

test('text hidden from sight is not part of the wordmark', async t => {
  const { wordmark } = await readWordmark(
    t,
    page({
      head: '<style>.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0) } .indent { display: block; text-indent: -9999px; width: 1px } .logo--39sSh { width: 120px; height: 36px; background-image: url(/logo.svg) }</style>',
      body: '<header><a href="/"><div class="logo--39sSh"></div><span class="sr-only">Rakuten</span><span class="indent">Ichiba</span></a></header>'
    }),
    { wordmark: true }
  )
  t.like(wordmark, { source: 'background', text: '' })
})

test('a hidden logo gives way to the one the page shows', async t => {
  const { wordmark } = await readWordmark(
    t,
    page({
      head: '<style>.mobile { display: none }</style>',
      body: `<header><a class="mobile" href="/"><img src="${svgDataUrl(
        RAKUTEN_LOGO
      )}" width="40" height="40"></a><a href="/"><img src="${HUBSPOT_LOGO}" width="100" height="30"></a></header>`
    }),
    { wordmark: true }
  )
  t.like(wordmark, { source: 'img', url: HUBSPOT_LOGO, width: 100 })
})

test('a home link at the top of a page with no header element is read', async t => {
  const { wordmark } = await readWordmark(
    t,
    page({
      body: `<div class="top"><a href="/"><img src="${HUBSPOT_LOGO}" width="100" height="30"></a></div>`
    }),
    { wordmark: true }
  )
  t.like(wordmark, { source: 'img', width: 100, height: 30 })
})

test('a page with no home-link logo answers no wordmark', async t => {
  const result = await readWordmark(
    t,
    page({
      body: '<header><a href="/">Home</a><a href="/docs"><img src="/logo.svg" width="120" height="36"></a></header>'
    }),
    { wordmark: { screenshot: true } }
  )
  t.deepEqual(result, { partial: false, wordmark: null })
})

test('the screenshot shows the logo under an open modal, and the modal stays open', async t => {
  const target = await openPage(
    t,
    page({
      head: '<style>.backdrop { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.8); transition: opacity 1s; z-index: 10 }</style>',
      body: `<header><a href="/"><img src="${svgDataUrl(
        RAKUTEN_LOGO
      )}" width="120" height="36"></a></header><div class="backdrop" style="opacity: 1"></div>`
    })
  )
  const { wordmark } = await createBrand.extract(target, {
    timeout: EXTRACT_TIMEOUT,
    groups: NO_GROUPS,
    wordmark: { screenshot: true }
  })
  const png = Buffer.from(wordmark.screenshot.url.split(',')[1], 'base64')
  const { channels } = await sharp(png).stats()
  t.deepEqual(
    channels.slice(0, 3).map(({ mean }) => Math.round(mean)),
    [191, 0, 0]
  )
  t.deepEqual(
    await target.evaluate(() => {
      const { style } = document.querySelector('.backdrop')
      return [style.opacity, style.getPropertyPriority('opacity'), style.transition]
    }),
    ['1', '', '']
  )
})

test('a wordmark screenshot that never answers keeps the read and marks the result partial', async t => {
  const target = await openPage(t, FRAMER)
  neverAnswer(target, 'Page.captureScreenshot')
  const startedAt = Date.now()
  const { wordmark, partial } = await createBrand.extract(target, {
    timeout: 4000,
    groups: NO_GROUPS,
    wordmark: { screenshot: true }
  })
  t.true(partial)
  t.like(wordmark, { source: 'background', text: 'Framer', screenshot: null })
  t.true(Date.now() - startedAt < 4000 * 0.5, `took ${Date.now() - startedAt}ms`)
})

test('the wordmark comes with the design groups from the same page', async t => {
  const target = await openPage(t, FRAMER)
  const { wordmark, colors, partial } = await createBrand.extract(target, {
    timeout: EXTRACT_TIMEOUT,
    wordmark: { screenshot: true }
  })
  t.false(partial)
  t.is(colors.background, '#FFFFFF')
  t.like(wordmark, { source: 'background', text: 'Framer' })
  t.true(wordmark.screenshot.url.startsWith('data:image/png;base64,'))
})
