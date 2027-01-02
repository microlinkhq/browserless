'use strict'

const { getBrowserContext, runServer } = require('@browserless/test')
const { default: test } = require('ava')
const sharp = require('sharp')

const { scrollFullPageToLoadContent } = require('../src/prepare-full-document')

const TIMEOUT = 60000
const VIEWPORT = { width: 1280, height: 800, deviceScaleFactor: 2 }
const MOBILE_VIEWPORT = {
  width: 390,
  height: 844,
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true
}
const HEIGHT = 20000
const SECTION_EVERY_PX = 2000
const SECTIONS = Math.floor((HEIGHT - 1) / SECTION_EVERY_PX)
const VISIBILITY_DELAY_MS = 100
const HOLD_STEP_MS = 200
const REDRAW_TIMEOUT_MS = 3000
const STRIPES = 'repeating-linear-gradient(0deg,#c84,#c84 40px,#26c 40px,#26c 80px)'

const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
)

const sections = render =>
  Array.from({ length: SECTIONS }, (_, index) => {
    const top = (index + 1) * SECTION_EVERY_PX
    return `<div class="section" style="position:absolute;top:${top}px;width:600px;height:400px">${render(
      index
    )}</div>`
  }).join('')

const pageOf = (content, script = '') => `<!doctype html>
<html>
  <body style="margin:0;position:relative;height:${HEIGHT}px;background:${STRIPES}">
    ${content}
    <script>
      const load = section => { section.dataset.loaded = true; section.textContent = 'Loaded' }
      const all = document.querySelectorAll('.section')
      ${script}
    </script>
  </body>
</html>`

const observeWith = ({ options, isSeen }) =>
  pageOf(
    sections(() => ''),
    `const observer = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.${isSeen}) load(entry.target)
    }, ${JSON.stringify(options)})
    for (const section of all) observer.observe(section)`
  )

const LAZY_PAGES = {
  'loading="lazy" images': {
    html: pageOf(
      sections(index => `<img loading="lazy" src="/${index}.png" width="600" height="400">`)
    ),
    countLoaded: () =>
      [...document.images].filter(({ complete, naturalWidth }) => complete && naturalWidth > 0)
        .length
  },
  'an IntersectionObserver': {
    html: observeWith({ options: {}, isSeen: 'isIntersecting' })
  },
  'an IntersectionObserver that tracks visibility': {
    html: observeWith({
      options: { trackVisibility: true, delay: VISIBILITY_DELAY_MS },
      isSeen: 'isVisible'
    })
  },
  'a scroll listener': {
    html: pageOf(
      sections(() => ''),
      `addEventListener('scroll', () => {
        for (const section of all) {
          const { top, bottom } = section.getBoundingClientRect()
          if (top < innerHeight && bottom > 0) load(section)
        }
      })`
    )
  }
}

const countLoadedSections = () => document.querySelectorAll('[data-loaded]').length

const open = async (t, html, viewport = VIEWPORT) => {
  const url = await runServer(t, ({ req, res }) => {
    if (req.url.endsWith('.png')) {
      res.setHeader('content-type', 'image/png')
      return res.end(PIXEL)
    }
    res.setHeader('content-type', 'text/html')
    res.end(html)
  })
  const browserless = await getBrowserContext(t)
  const page = await browserless.page()
  t.teardown(() => page.close())
  await page.setViewport(viewport)
  await page.goto(url, { waitUntil: 'load' })
  return { browserless, page, url }
}

const captureAsDrawn = async page => {
  const client = page._client()
  const frame = new Promise(resolve => client.once('Page.screencastFrame', resolve))
  await client.send('Page.startScreencast', { format: 'png' })
  const { data } = await frame
  await client.send('Page.stopScreencast')
  return Buffer.from(data, 'base64')
}

const isDrawnAs = async (page, expected) => {
  const deadline = Date.now() + REDRAW_TIMEOUT_MS
  while (Date.now() < deadline) {
    if (expected.equals(await captureAsDrawn(page))) return true
  }
  return false
}

const isBlankAtTheEnd = async png => {
  const { width, height } = await sharp(png).metadata()
  const corner = { left: width - 200, top: height - 200, width: 200, height: 200 }
  const { channels } = await sharp(await sharp(png).extract(corner).toBuffer()).stats()
  return channels.every(({ stdev }) => stdev === 0)
}

const holdEachStep = () => new Promise(resolve => setTimeout(resolve, HOLD_STEP_MS))

for (const [name, { html, countLoaded = countLoadedSections }] of Object.entries(LAZY_PAGES)) {
  test(`lowResScroll loads every section behind ${name}`, async t => {
    const { page } = await open(t, html)
    t.true((await page.evaluate(countLoaded)) < SECTIONS, 'the scroll is what loads them')

    const scroll = await scrollFullPageToLoadContent(page, TIMEOUT, {
      lowResScroll: true,
      onScrollStep: holdEachStep
    })

    t.is(scroll.pageHeight, HEIGHT)
    t.true(scroll.scrolledPx >= HEIGHT, `scrolled ${scroll.scrolledPx}px`)
    t.is(await page.evaluate(countLoaded), SECTIONS)
  })
}

const drawnWhileScrolling = async (t, opts) => {
  const { page } = await open(t, pageOf(''))
  let drawn
  await scrollFullPageToLoadContent(page, TIMEOUT, {
    ...opts,
    onScrollStep: async () => {
      drawn ??= await captureAsDrawn(page)
    }
  })
  return isBlankAtTheEnd(drawn)
}

test('lowResScroll draws the page small while it scrolls', async t => {
  t.true(await drawnWhileScrolling(t, { lowResScroll: true }))
})

test('without lowResScroll the page is drawn in full while it scrolls', async t => {
  t.false(await drawnWhileScrolling(t))
})

const withWillChange = '<h1 style="will-change:transform;font-size:90px">Sharp text</h1>'

for (const [device, viewport] of Object.entries({ desktop: VIEWPORT, mobile: MOBILE_VIEWPORT })) {
  test(`lowResScroll leaves a ${device} page drawn as it was`, async t => {
    const { page } = await open(t, pageOf(withWillChange), viewport)
    const before = await captureAsDrawn(page)

    await scrollFullPageToLoadContent(page, TIMEOUT, { lowResScroll: true })

    t.true(await isDrawnAs(page, before))
  })
}

test('a page whose scroll is stopped is drawn as it was', async t => {
  const { page } = await open(t, pageOf(withWillChange))
  const before = await captureAsDrawn(page)
  const refusal = new Error('too tall')

  const error = await t.throwsAsync(() =>
    scrollFullPageToLoadContent(page, TIMEOUT, {
      lowResScroll: true,
      onScrollStep: () => {
        throw refusal
      }
    })
  )

  t.is(error.reason, refusal)
  t.true(await isDrawnAs(page, before))
})

const RESIZED = { width: 900, height: 600, deviceScaleFactor: 1 }

const scrollChangingViewport = async (page, viewport) => {
  let isChanged = false
  await scrollFullPageToLoadContent(page, TIMEOUT, {
    lowResScroll: true,
    onScrollStep: async () => {
      if (isChanged) return
      isChanged = true
      await page.setViewport(viewport)
    }
  })
}

const readInnerSize = () => [window.innerWidth, window.innerHeight]

test('a viewport set while the page is drawn small is kept', async t => {
  const { page } = await open(t, pageOf(''))

  await scrollChangingViewport(page, RESIZED)

  t.deepEqual(await page.evaluate(readInnerSize), [RESIZED.width, RESIZED.height])
})

test('a viewport cleared while the page is drawn small stays cleared', async t => {
  const { page } = await open(t, pageOf(''))
  await page.setViewport(null)
  const cleared = await page.evaluate(readInnerSize)
  await page.setViewport(VIEWPORT)

  await scrollChangingViewport(page, null)

  t.deepEqual(await page.evaluate(readInnerSize), cleared)
})

test('a page without a viewport is scrolled as it is', async t => {
  const { page } = await open(t, pageOf(''))
  await page.setViewport(null)
  const before = await page.evaluate(readInnerSize)

  const scroll = await scrollFullPageToLoadContent(page, TIMEOUT, { lowResScroll: true })

  t.true(scroll.scrolledPx >= HEIGHT)
  t.deepEqual(await page.evaluate(readInnerSize), before)
})

test('the page cannot tell it is drawn small', async t => {
  const html = pageOf(
    '',
    `window.read = () => [innerWidth, innerHeight, outerWidth, outerHeight, screen.width, screen.height,
      devicePixelRatio, visualViewport.width, visualViewport.scale, document.body.getBoundingClientRect().width].join()
    window.seen = new Set()
    for (const type of ['resize', 'scroll', 'orientationchange', 'visibilitychange']) {
      addEventListener(type, () => { seen.add(read()); if (type !== 'scroll') seen.add(type) })
    }`
  )
  const { page } = await open(t, html)
  await page.waitForFunction(() => window.outerWidth > 0)
  await page.evaluate(() => window.seen.add(window.read()))

  await scrollFullPageToLoadContent(page, TIMEOUT, { lowResScroll: true })

  t.is(await page.evaluate(() => window.seen.size), 1)
})

test('a full page screenshot is the same with lowResScroll', async t => {
  const { html } = LAZY_PAGES['an IntersectionObserver']
  const { browserless, url } = await open(t, html)
  const capture = opts =>
    browserless.screenshot(url, { adblock: false, fullPage: true, timeout: TIMEOUT, ...opts })

  const [full, lowRes] = [await capture(), await capture({ lowResScroll: true })]

  t.deepEqual(lowRes, full)
})
