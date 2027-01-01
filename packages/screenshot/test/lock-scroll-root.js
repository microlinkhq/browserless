'use strict'

const { getBrowserContext, runServer } = require('@browserless/test')
const { default: test } = require('ava')

const { scrollFullPageToLoadContent } = require('../src/prepare-full-document')

const TIMEOUT = 60000
const VIEWPORT = { width: 1280, height: 800 }
const IMAGE_EVERY_PX = 2000
const IMAGE_EXTENSION = '.png'
const DENSE_ELEMENTS = 100000
const DENSE_HEIGHT = 16000
const SCROLLER_PAGE_HEIGHT = 12000
const SCROLLER_AFTER_PX = 1600

const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
)

const lazyImages = height => {
  const images = []
  for (let top = IMAGE_EVERY_PX; top < height; top += IMAGE_EVERY_PX) {
    images.push(
      `<img loading="lazy" src="/${top}${IMAGE_EXTENSION}" width="600" height="400" style="position:absolute;top:${top}px;left:0">`
    )
  }
  return images.join('')
}

const scrollerOnceScrolled = `<!doctype html>
<html>
  <body style="margin:0;height:${SCROLLER_PAGE_HEIGHT}px">
    <script>
      const addScroller = () => {
        if (window.scrollY < ${SCROLLER_AFTER_PX}) return
        window.removeEventListener('scroll', addScroller)
        const scroller = document.createElement('div')
        scroller.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100vh;overflow-y:auto'
        scroller.innerHTML = '<div style="height:20000px">Slides</div>'
        document.body.appendChild(scroller)
      }
      window.addEventListener('scroll', addScroller)
    </script>
  </body>
</html>`

const lazyPage = height =>
  `<!doctype html><html><body style="margin:0;position:relative;height:${height}px">${lazyImages(
    height
  )}</body></html>`

const densePage = () =>
  `<!doctype html><html><body style="margin:0;height:${DENSE_HEIGHT}px"><div style="font-size:4px;line-height:4px">${'<i>x</i>'.repeat(
    DENSE_ELEMENTS
  )}</div></body></html>`

const serve = async (t, html) => {
  const images = new Set()
  const url = await runServer(t, ({ req, res }) => {
    if (req.url.endsWith(IMAGE_EXTENSION)) {
      images.add(req.url)
      res.setHeader('content-type', 'image/png')
      return res.end(PIXEL)
    }
    res.setHeader('content-type', 'text/html')
    res.end(html)
  })
  return { url, images }
}

const open = async (t, html) => {
  const { url, images } = await serve(t, html)
  const browserless = await getBrowserContext(t)
  const page = await browserless.page()
  t.teardown(() => page.close())
  await page.setViewport(VIEWPORT)
  await page.goto(url, { waitUntil: 'load' })
  return { page, images }
}

test('lockScrollRoot keeps scrolling the document when an inner scroller appears mid-scroll', async t => {
  const { page } = await open(t, scrollerOnceScrolled)

  const scroll = await scrollFullPageToLoadContent(page, TIMEOUT, { lockScrollRoot: true })

  t.false(scroll.hasOverflow)
  t.is(scroll.pageHeight, SCROLLER_PAGE_HEIGHT)
  t.true(
    scroll.scrolledPx + scroll.viewport >= SCROLLER_PAGE_HEIGHT,
    `scrolled ${scroll.scrolledPx}px`
  )
})

test('lockScrollRoot holds across the pauses of onScrollStep', async t => {
  const { page } = await open(t, scrollerOnceScrolled)
  const heights = []

  const scroll = await scrollFullPageToLoadContent(page, TIMEOUT, {
    lockScrollRoot: true,
    onScrollStep: ({ height }) => heights.push(height)
  })

  t.false(scroll.hasOverflow)
  t.true(heights.length > 1, `${heights.length} steps`)
  t.true(
    heights.every(height => height === SCROLLER_PAGE_HEIGHT),
    heights.join()
  )
})

test('screenshot passes lockScrollRoot to its full-page scroll', async t => {
  const { url } = await serve(t, scrollerOnceScrolled)
  const browserless = await getBrowserContext(t)
  const heights = []

  await browserless.screenshot(url, {
    adblock: false,
    fullPage: true,
    lockScrollRoot: true,
    onScrollStep: ({ height }) => heights.push(height),
    timeout: TIMEOUT,
    viewport: VIEWPORT,
    waitUntil: 'load'
  })

  t.true(heights.length > 1, `${heights.length} steps`)
  t.true(
    heights.every(height => height === SCROLLER_PAGE_HEIGHT),
    heights.join()
  )
})

test('without lockScrollRoot an inner scroller that appears mid-scroll is still adopted', async t => {
  const { page } = await open(t, scrollerOnceScrolled)

  const scroll = await scrollFullPageToLoadContent(page, TIMEOUT)

  t.true(scroll.hasOverflow)
  t.is(scroll.pageHeight, 20000)
})

test('lockScrollRoot still loads every lazy image of a tall document', async t => {
  const height = 40000
  const { page, images } = await open(t, lazyPage(height))

  const scroll = await scrollFullPageToLoadContent(page, TIMEOUT, { lockScrollRoot: true })

  t.false(scroll.hasOverflow)
  t.true(scroll.scrolledPx + scroll.viewport >= height, `scrolled ${scroll.scrolledPx}px`)
  t.is(images.size, Math.floor((height - 1) / IMAGE_EVERY_PX), 'the scroll loaded every image')
})

test('lockScrollRoot makes a dense document scroll faster', async t => {
  const { page } = await open(t, densePage())

  const unlocked = await scrollFullPageToLoadContent(page, TIMEOUT)
  const locked = await scrollFullPageToLoadContent(page, TIMEOUT, { lockScrollRoot: true })

  t.is(locked.pageHeight, unlocked.pageHeight)
  t.is(locked.scrolledPx, unlocked.scrolledPx)
  t.true(
    locked.duration < unlocked.duration * 0.8,
    `locked ${locked.duration}ms, unlocked ${unlocked.duration}ms`
  )
})
