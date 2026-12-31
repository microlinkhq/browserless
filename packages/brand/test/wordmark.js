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
const { withinHalfOfLeft } = require('../src/run-out')
const { uncoverWordmark, recoverWordmark } = require('../src/page/wordmark')

const EXTRACT_TIMEOUT = 60000
const SCREENSHOT_SCALE = 2
const NO_GROUPS = { colors: false, typography: false, layout: false, components: false }

const sessionHooks = new WeakMap()
const openSession = sessionModule.openSession
sessionModule.openSession = async (page, limits) => {
  const session = await openSession(page, limits)
  return sessionHooks.get(page)?.(session, limits) ?? session
}

const answerWith = (page, method, answer) =>
  sessionHooks.set(page, (session, limits) => {
    const send = session.send
    session.send = (name, params) => (name === method ? answer(limits) : send(name, params))
    return session
  })

const neverAnswer = (page, method) => answerWith(page, method, () => new Promise(() => {}))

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

const meanColorOf = async ({ url }) => {
  const png = Buffer.from(url.split(',')[1], 'base64')
  const { channels } = await sharp(png).stats()
  return channels.slice(0, 3).map(({ mean }) => Math.round(mean))
}

const RED = [191, 0, 0]
const COLOR_PROFILE_DRIFT = 8
const RED_LOGO = `<img src="${svgDataUrl(RAKUTEN_LOGO)}" width="120" height="36">`
const DIM = 'position: fixed; inset: 0; background: rgba(0, 0, 0, 0.8)'

const coveredPage = ({ cover = '<div class="cover"></div>', style = `.cover { ${DIM} }` } = {}) =>
  page({
    head: `<style>${style}</style>`,
    body: `<header><a href="/">${RED_LOGO}</a></header>${cover}`
  })

const pageStateOf = target =>
  target.evaluate(() => ({
    cover: document.querySelector('.cover')?.getAttributeNames(),
    style: document.querySelector('.cover')?.getAttribute('style'),
    sheets: document.adoptedStyleSheets.length,
    animations: document.getAnimations().length
  }))

const assertShowsRedLogo = async (t, screenshot) => {
  const color = await meanColorOf(screenshot)
  t.true(
    color.every((channel, index) => Math.abs(channel - RED[index]) <= COLOR_PROFILE_DRIFT),
    `mean color ${color}`
  )
}

const screenshotOf = target =>
  createBrand.extract(target, {
    timeout: EXTRACT_TIMEOUT,
    groups: NO_GROUPS,
    wordmark: { screenshot: true }
  })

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

test('text painted in no ink or cut off by its box is not part of the wordmark', async t => {
  const { wordmark } = await readWordmark(
    t,
    page({
      head: '<style>.ink { color: transparent } .cut { display: block; width: 50px; overflow: hidden; white-space: nowrap; text-indent: 100% }</style>',
      body: `<header><a href="/">${RED_LOGO}<span class="ink">Secret</span><span class="cut">Kellum</span></a></header>`
    }),
    { wordmark: true }
  )
  t.like(wordmark, { source: 'img', text: '' })
})

test('gradient text painted through its background is part of the wordmark', async t => {
  const { wordmark } = await readWordmark(
    t,
    page({
      head: '<style>.gradient { color: transparent; background: linear-gradient(red, blue); background-clip: text }</style>',
      body: `<header><a href="/">${RED_LOGO}<span class="gradient"><b>Acme</b></span></a></header>`
    }),
    { wordmark: true }
  )
  t.like(wordmark, { source: 'img', text: 'Acme' })
})

test('the text of a link that draws its logo as its own background is read', async t => {
  const { wordmark } = await readWordmark(
    t,
    page({
      head: '<style>.logo { padding-left: 40px; background: url(/logo.svg) no-repeat left / 32px }</style>',
      body: '<header><a class="logo" href="/">Rakuten</a></header>'
    }),
    { wordmark: true }
  )
  t.like(wordmark, { source: 'background', text: 'Rakuten' })
})

test('a data: url with quotes and backslashes is answered as the page wrote it', async t => {
  const { wordmark } = await readWordmark(
    t,
    page({
      head: String.raw`<style>.logo { display: block; width: 40px; height: 40px; background-image: url('data:image/svg+xml;utf8,<svg id="a\\b"></svg>') }</style>`,
      body: '<header><a class="logo" href="/"></a></header>'
    }),
    { wordmark: true }
  )
  t.is(wordmark.url, String.raw`data:image/svg+xml;utf8,<svg id="a\b"></svg>`)
})

test('a fragment link before the logo is not a home link', async t => {
  const { wordmark } = await readWordmark(
    t,
    page({
      body: `<header><a href="#"><svg width="20" height="20"></svg></a><a href="#menu"><svg width="20" height="20"></svg></a><a href="/">${RED_LOGO}</a></header>`
    }),
    { wordmark: true }
  )
  t.like(wordmark, { source: 'img', width: 120 })
})

test('an extraction with no deadline reads the wordmark', async t => {
  const { wordmark, partial } = await readWordmark(t, RAKUTEN, {
    wordmark: true,
    timeout: Infinity
  })
  t.false(partial)
  t.like(wordmark, { source: 'background' })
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

const COVERS = {
  'an open modal': {
    style: `.cover { ${DIM}; transition: opacity 5s; z-index: 10 }`
  },
  'an overlay with pointer-events: none': {
    style: `.cover { ${DIM}; pointer-events: none }`
  },
  'a modal dialog backdrop': {
    cover:
      '<dialog class="cover">Hi</dialog><script>document.querySelector("dialog").showModal()</script>',
    style: 'dialog::backdrop { background: rgba(0, 0, 0, 0.8) }'
  },
  'an overlay with an inline !important opacity': {
    cover: '<div class="cover" style="opacity: 1 !important"></div>'
  },
  'an overlay with an !important opacity rule': {
    style: `body div.cover { ${DIM}; opacity: 1 !important }`
  },
  'an overlay with a pointer-events: none !important rule': {
    style: `.cover { ${DIM}; pointer-events: none !important }`
  },
  'an overlay with an inline pointer-events: none !important': {
    cover: '<div class="cover" style="pointer-events: none !important"></div>'
  },
  'an overlay with inline !important opacity and filter': {
    cover: '<div class="cover" style="opacity: 1 !important; filter: blur(0px) !important"></div>'
  },
  'an overlay with inline transition longhands': {
    cover: '<div class="cover" style="transition-duration: 5s"></div>'
  }
}

for (const [name, fixture] of Object.entries(COVERS)) {
  test(`the screenshot shows the logo under ${name}, and leaves the page as it was`, async t => {
    const target = await openPage(t, coveredPage(fixture))
    const before = await pageStateOf(target)
    const { wordmark } = await screenshotOf(target)
    await assertShowsRedLogo(t, wordmark.screenshot)
    t.deepEqual(await pageStateOf(target), before)
  })
}

test('overlapping extractions leave the page as it was', async t => {
  const target = await openPage(t, coveredPage())
  const before = await pageStateOf(target)
  for (let round = 0; round < 3; round++) {
    await Promise.all([screenshotOf(target), screenshotOf(target), screenshotOf(target)])
    t.deepEqual(await pageStateOf(target), before)
  }
})

const FAILED_SCREENSHOTS = {
  'is refused by the browser': () =>
    Promise.reject(new Error('Protocol error: Unable to capture screenshot')),
  'spends the session budget': ({ onExceeded }) => {
    onExceeded()
    return Promise.reject(new Error('Brand session closed'))
  }
}

for (const [name, answer] of Object.entries(FAILED_SCREENSHOTS)) {
  test(`a wordmark screenshot that ${name} keeps the read and marks the result partial`, async t => {
    const target = await openPage(t, coveredPage())
    const before = await pageStateOf(target)
    answerWith(target, 'Page.captureScreenshot', answer)
    const { wordmark, partial } = await screenshotOf(target)
    t.true(partial)
    t.like(wordmark, { source: 'img', screenshot: null })
    t.deepEqual(await pageStateOf(target), before)
  })
}

test('a page closed during the wordmark screenshot fails the extraction', async t => {
  const target = await openPage(t, coveredPage())
  answerWith(target, 'Page.captureScreenshot', async () => {
    await target.close()
    throw new Error('Protocol error: Session closed')
  })
  await t.throwsAsync(screenshotOf(target), { code: 'EBRWSRCONTEXTCONNRESET' })
})

test('a wordmark screenshot that never answers keeps the read and marks the result partial', async t => {
  const target = await openPage(t, coveredPage())
  const before = await pageStateOf(target)
  neverAnswer(target, 'Page.captureScreenshot')
  const startedAt = Date.now()
  const { wordmark, partial } = await createBrand.extract(target, {
    timeout: 4000,
    groups: NO_GROUPS,
    wordmark: { screenshot: true }
  })
  t.true(partial)
  t.like(wordmark, { source: 'img', screenshot: null })
  t.true(Date.now() - startedAt < 4000 * 0.5, `took ${Date.now() - startedAt}ms`)
  t.deepEqual(await pageStateOf(target), before)
})

test('the wordmark comes with the design groups from the same page', async t => {
  const target = await openPage(t, FRAMER)
  let sessions = 0
  sessionHooks.set(target, session => {
    sessions++
    return session
  })
  const { wordmark, colors, partial } = await createBrand.extract(target, {
    timeout: EXTRACT_TIMEOUT,
    wordmark: { screenshot: true }
  })
  t.false(partial)
  t.is(sessions, 1)
  t.is(colors.background, '#FFFFFF')
  t.like(wordmark, { source: 'background', text: 'Framer' })
  t.true(wordmark.screenshot.url.startsWith('data:image/png;base64,'))
})

const SMALL_SVG = '<svg width="20" height="20"><rect width="20" height="20"/></svg>'

const HOME_LINKS = [
  'href="/"',
  'href="/?utm=1"',
  'href="/#"',
  'href="/home"',
  'href="/homepage/"',
  'href="/en"',
  'href="/en-us/"',
  'href="/index.html"',
  'href="/en/index.php"',
  'href="/index.htm"',
  'href="/index.aspx"',
  'href="/shop" aria-label="Go home"',
  'href="/shop" title="Acme logo"',
  'href="#" aria-label="Homepage"'
]

const OTHER_LINKS = [
  'href="/docs"',
  'href="/en-us/pricing"',
  'href="#"',
  'href=" #menu"',
  'href="/#top"',
  'href="https://other.example/"',
  'href="http://["',
  'href="javascript:void(0)"',
  'href="/shop" aria-label="Homeware"'
]

for (const [attributes, expected] of [
  ...HOME_LINKS.map(attributes => [attributes, 'svg']),
  ...OTHER_LINKS.map(attributes => [attributes, undefined])
]) {
  test(`<a ${attributes}> ${expected ? 'is' : 'is not'} a home link`, async t => {
    const { wordmark } = await readWordmark(
      t,
      page({ body: `<header><a ${attributes}>${SMALL_SVG}</a></header>` }),
      { wordmark: true }
    )
    t.is(wordmark?.source, expected)
  })
}

for (const [opening, closing] of [
  ['<header>', '</header>'],
  ['<nav>', '</nav>'],
  ['<div role="banner">', '</div>'],
  ['<div role="BANNER">', '</div>']
]) {
  test(`a home link in ${opening} comes before an earlier one outside it`, async t => {
    const { wordmark } = await readWordmark(
      t,
      page({ body: `<a href="/">${SMALL_SVG}</a>${opening}<a href="/">${RED_LOGO}</a>${closing}` }),
      { wordmark: true }
    )
    t.like(wordmark, { source: 'img' })
  })
}

test('a home link below the top band and outside a header is not read', async t => {
  const { wordmark } = await readWordmark(
    t,
    page({ body: `<div style="height: 200px"></div><a href="/">${RED_LOGO}</a>` }),
    { wordmark: true }
  )
  t.is(wordmark, null)
})

const HIDDEN = {
  'display: none': 'display: none',
  'visibility: hidden': 'visibility: hidden',
  'opacity: 0': 'opacity: 0',
  'no width': 'width: 0',
  'no height': 'height: 0',
  'above the viewport': 'position: absolute; top: -500px',
  'below the viewport': 'position: absolute; top: 5000px',
  'left of the viewport': 'position: absolute; left: -500px',
  'right of the viewport': 'position: absolute; left: 5000px'
}

for (const [name, style] of Object.entries(HIDDEN)) {
  test(`a logo with ${name} is passed over`, async t => {
    const { wordmark } = await readWordmark(
      t,
      page({
        body: `<header><a href="/"><img src="${HUBSPOT_LOGO}" width="10" height="10" style="${style}">${RED_LOGO}</a></header>`
      }),
      { wordmark: true }
    )
    t.like(wordmark, { source: 'img', width: 120 })
  })
}

const CUT_TEXT = {
  'a box under 2px wide': 'display: block; overflow: hidden; width: 1px',
  'a box under 2px high': 'display: block; overflow: hidden; height: 1px',
  'a clip rectangle': 'position: absolute; width: 1px; height: 1px; clip: rect(0 0 0 0)',
  'a clip path': 'display: block; width: 1px; height: 1px; clip-path: inset(50%)',
  'a box with display: none': 'display: none',
  'a box with opacity: 0': 'opacity: 0',
  'a box with visibility: hidden': 'visibility: hidden',
  'a boxless element with visibility: hidden': 'display: contents; visibility: hidden'
}

for (const [name, style] of Object.entries(CUT_TEXT)) {
  test(`text in ${name} is not part of the wordmark`, async t => {
    const { wordmark } = await readWordmark(
      t,
      page({
        body: `<header><a href="/" style="display: block; width: 400px; height: 60px">${RED_LOGO}<span style="${style}">Acme</span></a></header>`
      }),
      { wordmark: true }
    )
    t.like(wordmark, { source: 'img', text: '' })
  })
}

test('text under a box with display: contents is part of the wordmark', async t => {
  const { wordmark } = await readWordmark(
    t,
    page({
      body: `<header><a href="/">${RED_LOGO}<span style="display: contents; overflow: hidden">Acme</span></a></header>`
    }),
    { wordmark: true }
  )
  t.like(wordmark, { text: 'Acme' })
})

test('an img is answered with the source the browser picked', async t => {
  const { wordmark } = await readWordmark(
    t,
    page({
      body: `<header><a href="/"><img src="/logo.svg" srcset="${HUBSPOT_LOGO} 1x" width="100" height="30"></a></header>`
    }),
    { wordmark: true }
  )
  t.is(wordmark.url, HUBSPOT_LOGO)
})

test('an img with no source and the insides of an svg do not count as the logo', async t => {
  const { wordmark } = await readWordmark(
    t,
    page({
      body: `<header><a href="/"><img width="20" height="20" style="display: block"><svg width="0" height="0">${'<g></g>'.repeat(
        100
      )}</svg>${RED_LOGO}</a></header>`
    }),
    { wordmark: true }
  )
  t.like(wordmark, { source: 'img', width: 120 })
})

const OVERSIZED = 'x'.repeat(64 * 1024)

for (const [source, logo] of Object.entries({
  svg: `<svg width="20" height="20"><title>${OVERSIZED}</title></svg>`,
  img: `<img width="20" height="20" src="data:image/svg+xml,${OVERSIZED}">`
})) {
  test(`an ${source} logo over 64KB is screenshot without its ${
    source === 'svg' ? 'markup' : 'url'
  }`, async t => {
    const { wordmark, partial } = await readWordmark(
      t,
      page({ body: `<header><a href="/">${logo}</a></header>` }),
      { wordmark: { screenshot: true } }
    )
    t.false(partial)
    t.deepEqual(Object.keys(wordmark).sort(), ['height', 'screenshot', 'source', 'text', 'width'])
    t.like(wordmark, { source, screenshot: { width: 40, height: 40 } })
  })
}

const BOXES = [
  { width: 800, height: 300, captured: true },
  { width: 801, height: 30, captured: false },
  { width: 30, height: 301, captured: false }
]

for (const { width, height, captured } of BOXES) {
  test(`a ${width}x${height} logo is ${captured ? '' : 'not '}screenshot`, async t => {
    const { wordmark, partial } = await readWordmark(
      t,
      page({
        body: `<header style="height: auto; padding: 0"><a href="/"><img src="${HUBSPOT_LOGO}" width="${width}" height="${height}" style="display: block"></a></header>`
      }),
      { wordmark: { screenshot: true } }
    )
    t.false(partial)
    t.is(wordmark.screenshot !== null, captured)
  })
}

for (const [name, style, width] of [
  ['left', 'margin-left: -44px', 100],
  ['right', 'position: absolute; right: -20px', 100]
]) {
  test(`the screenshot of a logo cut by the ${name} edge holds what the viewport shows`, async t => {
    const { wordmark } = await readWordmark(
      t,
      page({
        body: `<header><a href="/"><img src="${HUBSPOT_LOGO}" width="120" height="30" style="${style}"></a></header>`
      }),
      { wordmark: { screenshot: true } }
    )
    t.is(wordmark.screenshot.width, width * SCREENSHOT_SCALE)
  })
}

for (const option of [{}, { screenshot: false }]) {
  test(`wordmark: ${JSON.stringify(option)} reads it with no screenshot`, async t => {
    const { wordmark } = await readWordmark(t, RAKUTEN, { wordmark: option })
    t.like(wordmark, { source: 'background' })
    t.false('screenshot' in wordmark)
  })
}

test('a header the page renders again before the screenshot stays in it', async t => {
  const target = await openPage(t, coveredPage({ cover: '', style: '' }))
  sessionHooks.set(target, async session => {
    await target.evaluate(() => {
      const header = document.querySelector('header')
      header.replaceWith(header.cloneNode(true))
    })
    return session
  })
  const { wordmark } = await screenshotOf(target)
  await assertShowsRedLogo(t, wordmark.screenshot)
})

test('a wordmark screenshot that spends the session budget still returns the design groups', async t => {
  const target = await openPage(t, FRAMER)
  answerWith(target, 'Page.captureScreenshot', FAILED_SCREENSHOTS['spends the session budget'])
  const { wordmark, colors, partial } = await createBrand.extract(target, {
    timeout: EXTRACT_TIMEOUT,
    wordmark: { screenshot: true }
  })
  t.true(partial)
  t.is(colors.background, '#FFFFFF')
  t.like(wordmark, { text: 'Framer', screenshot: null })
})

const CLIPPED = {
  'an ancestor that hides its overflow': ['display: block; width: 0; overflow: hidden', ''],
  'a clip path that leaves nothing': ['', 'clip-path: inset(50%)'],
  'an inset from the bottom': ['', 'clip-path: inset(0 0 100% 0)'],
  'an inset from the right in pixels': ['', 'clip-path: inset(0px 10px 0px 0px round 2px)'],
  'an inset from the left': ['', 'clip-path: inset(0 0 0 100%)'],
  'an inset from the top and sides': ['', 'clip-path: inset(100% 0)'],
  'an empty circle as a clip path': ['', 'clip-path: circle(0px)'],
  'a filter that makes it transparent': ['display: block; filter: opacity(0)', '']
}

for (const [name, [wrapper, style]] of Object.entries(CLIPPED)) {
  test(`a logo under ${name} is passed over`, async t => {
    const { wordmark } = await readWordmark(
      t,
      page({
        body: `<header><a href="/"><span style="${wrapper}"><img src="${HUBSPOT_LOGO}" width="10" height="10" style="${style}"></span>${RED_LOGO}</a></header>`
      }),
      { wordmark: true }
    )
    t.like(wordmark, { source: 'img', width: 120 })
  })
}

for (const position of ['absolute', 'fixed']) {
  test(`a logo with position: ${position} that escapes a box hiding its overflow is read`, async t => {
    const { wordmark } = await readWordmark(
      t,
      page({
        body: `<header><a href="/"><span style="display: block; width: 0; height: 0; overflow: hidden"><img src="${HUBSPOT_LOGO}" width="100" height="30" style="position: ${position}; top: 0; left: 0"></span></a></header>`
      }),
      { wordmark: true }
    )
    t.like(wordmark, { source: 'img', width: 100 })
  })
}

for (const property of [
  'transform: translateX(0px)',
  'perspective: 10px',
  'filter: blur(0px)',
  'backdrop-filter: blur(0px)',
  'translate: 0px',
  'rotate: 0deg',
  'scale: 1',
  'contain: layout',
  'will-change: transform'
]) {
  test(`a positioned logo cut by a box with ${property} is passed over`, async t => {
    const { wordmark } = await readWordmark(
      t,
      page({
        body: `<header><a href="/"><span style="display: block; width: 0; height: 0; overflow: hidden; ${property}"><img src="${HUBSPOT_LOGO}" width="100" height="30" style="position: absolute"></span>${RED_LOGO}</a></header>`
      }),
      { wordmark: true }
    )
    t.like(wordmark, { source: 'img', width: 120 })
  })
}

test('words split across elements are answered as the page shows them', async t => {
  const { wordmark } = await readWordmark(
    t,
    page({
      body: `<header><a href="/">${RED_LOGO}<span>Fra<b>mer</b></span> <span>Site<i style="margin-left: 8px">Builder</i></span></a></header>`
    }),
    { wordmark: true }
  )
  t.is(wordmark.text, 'Framer Site Builder')
})

const ACME = '<span style="color: #111111">Acme</span>'

const shadowPage = ({ body, roots }) =>
  page({
    body: `${body}<script>for (const [selector, html] of ${JSON.stringify(
      roots
    )}) document.querySelector(selector).attachShadow({ mode: 'open' }).innerHTML = html</script>`
  })

const SHADOW_PAGES = {
  'a header inside a web component': shadowPage({
    body: '<site-header></site-header>',
    roots: [['site-header', `<header><a href="/">${RED_LOGO}${ACME}</a></header>`]]
  }),
  'a link component with a slotted logo': shadowPage({
    body: `<header><home-link>${RED_LOGO}${ACME}</home-link></header>`,
    roots: [['home-link', '<a href="/"><slot></slot></a>']]
  }),
  'a logo component inside the home link': shadowPage({
    body: '<header><a href="/"><site-logo></site-logo></a></header>',
    roots: [['site-logo', `${RED_LOGO}${ACME}`]]
  }),
  'a header component with its own overlay': shadowPage({
    body: '<site-header></site-header>',
    roots: [
      [
        'site-header',
        `<style>.cover { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.8); pointer-events: none }</style><header><a href="/">${RED_LOGO}${ACME}</a></header><div class="cover"></div>`
      ]
    ]
  })
}

const DOCUMENT_COVERS = {
  'in the document': { cover: '<div class="cover"></div>', style: `.cover { ${DIM}; z-index: 1 }` },
  'in the document with pointer-events: none': {
    cover: '<div class="cover"></div>',
    style: `.cover { ${DIM}; z-index: 1; pointer-events: none }`
  },
  'in another shadow root with pointer-events: none': {
    cover: '<div class="cover"></div>',
    style: '',
    roots: [['.cover', `<div style="${DIM}; z-index: 1; pointer-events: none"></div>`]]
  }
}

for (const [name, { cover, style, roots = [] }] of Object.entries(DOCUMENT_COVERS)) {
  test(`a logo in a shadow root is screenshot under a cover ${name}`, async t => {
    const target = await openPage(
      t,
      page({
        head: `<style>${style}</style>`,
        body: `<site-header></site-header>${cover}<script>for (const [selector, html] of ${JSON.stringify(
          [['site-header', `<header><a href="/">${RED_LOGO}</a></header>`], ...roots]
        )}) document.querySelector(selector).attachShadow({ mode: 'open' }).innerHTML = html</script>`
      })
    )
    const { wordmark } = await screenshotOf(target)
    await assertShowsRedLogo(t, wordmark.screenshot)
  })
}

for (const [name, html] of Object.entries(SHADOW_PAGES)) {
  test(`the wordmark of ${name} is read and screenshot`, async t => {
    const target = await openPage(t, html)
    const { wordmark } = await screenshotOf(target)
    t.like(wordmark, { source: 'img', width: 120, text: 'Acme' })
    const { info, darkColumns } = await pixelsOf(wordmark.screenshot)
    t.true(info.width > 120 * SCREENSHOT_SCALE)
    t.true([...darkColumns].some(column => column > 120 * SCREENSHOT_SCALE))
    const { data } = await sharp(Buffer.from(wordmark.screenshot.url.split(',')[1], 'base64'))
      .extract({ left: 0, top: 0, width: 100, height: 40 })
      .raw()
      .toBuffer({ resolveWithObject: true })
    t.true(data[0] > 180, `logo pixel ${data[0]}`)
  })
}

test('a page that blocks its main thread during the screenshot is restored once it unblocks', async t => {
  const target = await openPage(t, coveredPage())
  const before = await pageStateOf(target)
  await target.evaluate(() => {
    const cover = document.querySelector('.cover')
    new window.MutationObserver((records, observer) => {
      observer.disconnect()
      const until = Date.now() + 1500
      while (Date.now() < until);
    }).observe(cover, { attributes: true })
  })
  const { wordmark, partial } = await createBrand.extract(target, {
    timeout: 4000,
    groups: NO_GROUPS,
    wordmark: { screenshot: true }
  })
  t.true(partial)
  t.is(wordmark.screenshot, null)
  t.deepEqual(await pageStateOf(target), before)
})

test('a restore that cannot run before a short deadline keeps the read', async t => {
  const target = await openPage(t, coveredPage())
  await target.evaluate(() => {
    new window.MutationObserver((records, observer) => {
      observer.disconnect()
      const until = Date.now() + 1500
      while (Date.now() < until);
    }).observe(document.querySelector('.cover'), { attributes: true })
  })
  const { wordmark, partial } = await createBrand.extract(target, {
    timeout: 450,
    groups: NO_GROUPS,
    wordmark: { screenshot: true }
  })
  t.true(partial)
  t.like(wordmark, { source: 'img', screenshot: null })
})

test('the restore never takes more than half of what is left of the deadline', t => {
  t.is(withinHalfOfLeft(250, Infinity), 250)
  t.is(withinHalfOfLeft(250, Date.now() + 60000), 250)
  t.true(withinHalfOfLeft(250, Date.now() + 200) <= 100)
  t.is(withinHalfOfLeft(250, Date.now() - 1), 0)
})

test('an inline link that hides its overflow does not cut its logo', async t => {
  const { wordmark } = await readWordmark(
    t,
    page({
      body: `<header style="height: auto"><div><a href="/" style="overflow: hidden"><img src="${HUBSPOT_LOGO}" width="200" height="60"></a></div></header>`
    }),
    { wordmark: { screenshot: true } }
  )
  t.like(wordmark.screenshot, { width: 400, height: 120 })
})

for (const style of [
  'display: contents; filter: opacity(0)',
  'display: contents; clip-path: inset(50%)'
]) {
  test(`a logo inside a box with ${style} is read`, async t => {
    const { wordmark } = await readWordmark(
      t,
      page({ body: `<header><a href="/"><span style="${style}">${RED_LOGO}</span></a></header>` }),
      { wordmark: true }
    )
    t.like(wordmark, { source: 'img', width: 120 })
  })
}

test('only the characters a box leaves in sight are part of the wordmark', async t => {
  const { wordmark } = await readWordmark(
    t,
    page({
      body: `<header><a href="/">${RED_LOGO}<span style="display: block; width: 4ch; overflow: hidden; white-space: nowrap; font: 20px monospace">AcmeSecret</span></a></header>`
    }),
    { wordmark: true }
  )
  t.is(wordmark.text, 'Acme')
})

test('a line cut to less than half its height is not part of the wordmark', async t => {
  const { wordmark } = await readWordmark(
    t,
    page({
      body: `<header><a href="/">${RED_LOGO}<span style="display: block; height: 8px; overflow: hidden; font: 30px/36px monospace">Acme</span></a></header>`
    }),
    { wordmark: true }
  )
  t.is(wordmark.text, '')
})

test('links outside a header do not use up the search for the one inside it', async t => {
  const { wordmark } = await readWordmark(
    t,
    page({
      body: `<div>${'<a href="/docs">d</a>'.repeat(
        600
      )}</div><header><a href="/">${RED_LOGO}</a></header>`
    }),
    { wordmark: true }
  )
  t.like(wordmark, { source: 'img' })
})

test('a home link written as an svg anchor is read', async t => {
  const { wordmark } = await readWordmark(
    t,
    page({
      body: '<header><svg width="120" height="36"><a href="/"><svg width="100" height="30"><rect width="100" height="30"/></svg></a></svg></header>'
    }),
    { wordmark: true }
  )
  t.like(wordmark, { source: 'svg', width: 100, height: 30 })
})

for (const style of ['visibility: hidden', 'color: transparent']) {
  test(`text slotted into a slot with ${style} is not part of the wordmark`, async t => {
    const target = await openPage(
      t,
      page({
        body: `<header><home-link>${RED_LOGO}Ghost</home-link></header><script>document.querySelector('home-link').attachShadow({ mode: 'open' }).innerHTML = '<a href="/"><slot style="${style}"></slot></a>'</script>`
      })
    )
    const { wordmark } = await screenshotOf(target)
    t.is(wordmark?.text ?? '', '')
  })
}

test('a link the page moves before the screenshot is not hidden with its new box', async t => {
  const target = await openPage(
    t,
    page({
      body: `<header><a href="/" style="display: flex">${RED_LOGO}<span style="margin-left: 200px; color: #111111">Acme</span></a></header>`
    })
  )
  sessionHooks.set(target, async session => {
    await target.evaluate(() => {
      const wrapper = document.createElement('div')
      const link = document.querySelector('a')
      link.replaceWith(wrapper)
      link.style.display = 'contents'
      wrapper.style.display = 'flex'
      wrapper.append(link)
    })
    return session
  })
  const { wordmark } = await screenshotOf(target)
  const { data } = await sharp(Buffer.from(wordmark.screenshot.url.split(',')[1], 'base64'))
    .extract({ left: 0, top: 0, width: 100, height: 40 })
    .raw()
    .toBuffer({ resolveWithObject: true })
  t.true(data[0] > 180 && data[1] < 30, `logo pixel ${data[0]},${data[1]}`)
})

test('a header the page removes before the screenshot keeps the read and marks the result partial', async t => {
  const target = await openPage(t, coveredPage({ cover: '', style: '' }))
  sessionHooks.set(target, async session => {
    await target.evaluate(() => document.querySelector('header').remove())
    return session
  })
  const { wordmark, partial } = await screenshotOf(target)
  t.true(partial)
  t.like(wordmark, { source: 'img', screenshot: null })
})

test('narrow characters and spaces stay in text that is cut', async t => {
  const { wordmark } = await readWordmark(
    t,
    page({
      body: `<header><a href="/">${RED_LOGO}<span style="display: block; width: 5ch; overflow: hidden; white-space: nowrap; font: 3px monospace">ab cd efgh</span></a></header>`
    }),
    { wordmark: true }
  )
  t.is(wordmark.text, 'ab cd')
})

const openRenderedAgain = async (t, header) => {
  const target = await openPage(t, coveredPage({ cover: '', style: '' }))
  sessionHooks.set(target, async session => {
    await target.evaluate(html => {
      document.querySelector('header').outerHTML = html
    }, header)
    return session
  })
  return screenshotOf(target)
}

test('a header rendered again with another logo answers that logo', async t => {
  const { wordmark, partial } = await openRenderedAgain(
    t,
    `<header><a href="/"><img src="${HUBSPOT_LOGO}" width="100" height="30"></a></header>`
  )
  t.false(partial)
  t.like(wordmark, { url: HUBSPOT_LOGO, width: 100, height: 30 })
  t.like(wordmark.screenshot, { width: 200, height: 60 })
})

test('a header rendered again over the size limit is not partial', async t => {
  const { wordmark, partial } = await openRenderedAgain(
    t,
    `<header style="height: auto; padding: 0"><a href="/"><img src="${HUBSPOT_LOGO}" width="801" height="30"></a></header>`
  )
  t.false(partial)
  t.like(wordmark, { width: 801, screenshot: null })
})

test('words wrapped onto two lines of a box that cuts the rest stay apart', async t => {
  const { wordmark } = await readWordmark(
    t,
    page({
      body: `<header><a href="/">${RED_LOGO}<span style="display: block; width: 2ch; height: 40px; overflow: hidden; font: 20px/20px monospace">ab cd ef</span></a></header>`
    }),
    { wordmark: true }
  )
  t.is(wordmark.text, 'ab cd')
})

test('a link the page shifts before the screenshot is pictured where it is', async t => {
  const target = await openPage(t, coveredPage({ cover: '', style: '' }))
  sessionHooks.set(target, async session => {
    await target.evaluate(() => {
      document.querySelector('a').style.marginLeft = '200px'
    })
    return session
  })
  const { wordmark } = await screenshotOf(target)
  await assertShowsRedLogo(t, wordmark.screenshot)
})

test('a link that left the page is not uncovered', async t => {
  const target = await openPage(t, coveredPage())
  const before = await pageStateOf(target)
  const uncovered = await target.evaluate(
    `globalThis['k:wordmark'] = { link: document.createElement('a'), belowLogo: () => () => false };
    (${uncoverWordmark})({ candidatesKey: 'k', clip: { x: 0, y: 0, width: 10, height: 10 }, grid: 1 })`
  )
  t.false(uncovered)
  t.deepEqual(await pageStateOf(target), before)
})

const CALC_INSETS = {
  'leaves the logo in sight': ['inset(0px calc(50% - 4px))', 10],
  'leaves nothing of the logo': ['inset(0px calc(50% + 4px))', 120],
  'subtracts down to nothing': ['inset(0px calc(100% - 4px))', 120],
  'cannot be measured': ['inset(0px min(50%, 4px))', 10],
  'names a geometry box': ['inset(0px calc(50% + 4px) round 2px) content-box', 120]
}

for (const [name, [clipPath, width]] of Object.entries(CALC_INSETS)) {
  test(`a logo under an inset that ${name} is answered or passed over to match`, async t => {
    const { wordmark } = await readWordmark(
      t,
      page({
        body: `<header><a href="/"><img src="${HUBSPOT_LOGO}" width="10" height="10" style="clip-path: ${clipPath}">${RED_LOGO}</a></header>`
      }),
      { wordmark: true }
    )
    t.like(wordmark, { source: 'img', width })
  })
}

test('a cover two captures hide stays hidden until both have recovered', async t => {
  const style = 'opacity: 1 !important'
  const target = await openPage(
    t,
    coveredPage({ cover: `<div class="cover" style="${style}"></div>` })
  )
  const before = await pageStateOf(target)
  const run = (step, candidatesKey) =>
    target.evaluate(
      `globalThis['${candidatesKey}:wordmark'] = { link: document.querySelector('a'), belowLogo: () => element => Boolean(element.closest('header')) || element === document.body };
      (${step})({ candidatesKey: '${candidatesKey}', clip: { x: 0, y: 0, width: 100, height: 30 }, grid: 3 })`
    )
  const opacityOfCover = () =>
    target.evaluate(() => window.getComputedStyle(document.querySelector('.cover')).opacity)

  await run(uncoverWordmark, 'first')
  await run(uncoverWordmark, 'second')
  await run(recoverWordmark, 'first')
  t.is(await opacityOfCover(), '0')
  await run(recoverWordmark, 'second')
  t.deepEqual(await pageStateOf(target), before)
  await target.evaluate(() => {
    document.querySelector('.cover').style.margin = '1px'
  })
  const restyled = await pageStateOf(target)
  await run(uncoverWordmark, 'third')
  await run(recoverWordmark, 'third')
  t.deepEqual(await pageStateOf(target), restyled)
})

test('a cover hidden only after the deadline passed is still restored', async t => {
  const style = 'opacity: 1 !important'
  const target = await openPage(
    t,
    coveredPage({ cover: `<div class="cover" style="${style}"></div>` })
  )
  const before = await pageStateOf(target)
  await target.evaluate(() => {
    globalThis.restyles = 0
    new window.MutationObserver(records => (globalThis.restyles += records.length)).observe(
      document.querySelector('.cover'),
      { attributeFilter: ['style'] }
    )
  })
  const realm = target.mainFrame().isolatedRealm()
  const evaluate = realm.evaluate.bind(realm)
  realm.evaluate = (script, ...args) => {
    if (String(script).includes('elementsFromPoint')) {
      evaluate(() => {
        const end = Date.now() + 2500
        while (Date.now() < end);
      }).catch(() => {})
    }
    return evaluate(script, ...args)
  }
  const { wordmark, partial } = await createBrand.extract(target, {
    timeout: 10000,
    groups: NO_GROUPS,
    wordmark: { screenshot: true }
  })
  t.true(partial)
  t.is(wordmark.screenshot, null)
  t.true((await target.evaluate(() => globalThis.restyles)) > 0)
  t.deepEqual(await pageStateOf(target), before)
})
