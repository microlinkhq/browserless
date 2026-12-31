'use strict'

const { getBrowserContext, runServer } = require('@browserless/test')
const { default: test } = require('ava')

const createScreenshot = require('..')
const { prepareFullDocument } = require('../src/prepare-full-document')

const TIMEOUT = 30000
const IMAGE_EVERY_PX = 2000
const VIEWPORT_IMAGES = 5
const IMAGE_EXTENSION = '.png'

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

const tallPage = (height, background) =>
  `<!doctype html><html><body style="margin:0;position:relative;height:${height}px;background:${background}">${lazyImages(
    height
  )}</body></html>`

const STRIPES = 'repeating-linear-gradient(0deg,#c84,#c84 40px,#26c 40px,#26c 80px)'

const serve = async (t, { height, background = STRIPES }) => {
  const images = new Set()
  const html = tallPage(height, background)
  const url = await runServer(t, ({ req, res }) => {
    if (req.url.endsWith(IMAGE_EXTENSION)) {
      images.add(req.url)
      res.setHeader('content-type', 'image/png')
      return res.end(PIXEL)
    }
    if (req.url !== '/') return res.writeHead(404).end()
    res.setHeader('content-type', 'text/html')
    res.end(html)
  })
  return { url, images }
}

const screenshot = (browserless, url, opts) =>
  browserless.withPage(
    (page, goto) => async () =>
      createScreenshot({ goto })(page)(url, { adblock: false, fullPage: true, ...opts })
  )()

test('a fullPage screenshot stopped by beforeScroll never scrolls the page', async t => {
  const browserless = await getBrowserContext(t)
  const { url, images } = await serve(t, { height: 150000 })
  const refusal = new Error('too tall to scroll')
  const seen = []

  const error = await t.throwsAsync(
    screenshot(browserless, url, {
      timeout: TIMEOUT,
      beforeScroll: info => {
        seen.push(info)
        throw refusal
      }
    })
  )

  t.is(error, refusal)
  t.is(seen.length, 1)
  t.is(seen[0].height, 150000)
  t.true(images.size < VIEWPORT_IMAGES, `the page was not scrolled (${images.size} images)`)
})

test('beforeScroll stops the scroll of a page that is not ready yet', async t => {
  const browserless = await getBrowserContext(t)
  const { url, images } = await serve(t, { height: 150000, background: '#fff' })
  const refusal = new Error('too tall to scroll')
  let minDuration

  const error = await t.throwsAsync(
    screenshot(browserless, url, {
      timeout: TIMEOUT,
      beforeScroll: async info => {
        minDuration = info.minDuration
        throw refusal
      }
    })
  )

  t.is(error, refusal)
  t.true(minDuration > 5000, `the floor is the full scroll's, not the hydrate's (${minDuration}ms)`)
  t.true(images.size < VIEWPORT_IMAGES, `the page was not scrolled (${images.size} images)`)
})

test('beforeScroll stops a fullPage screenshot that does not wait for the page', async t => {
  const browserless = await getBrowserContext(t)
  const { url, images } = await serve(t, { height: 150000 })
  const refusal = new Error('too tall to scroll')

  const error = await t.throwsAsync(
    screenshot(browserless, url, {
      timeout: TIMEOUT,
      waitUntil: 'load',
      beforeScroll: () => {
        throw refusal
      }
    })
  )

  t.is(error, refusal)
  t.true(images.size < VIEWPORT_IMAGES, `the page was not scrolled (${images.size} images)`)
})

test('beforeScroll is told the height and the pace of a tall inner scroller', async t => {
  const browserless = await getBrowserContext(t)
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(
      `<!doctype html><body style="margin:0;background:${STRIPES}"><div style="height:400px;overflow-y:auto"><div style="height:50000px;background:${STRIPES}"></div></div></body>`
    )
  })
  let seen

  await t.throwsAsync(
    screenshot(browserless, url, {
      timeout: TIMEOUT,
      beforeScroll: info => {
        seen = info
        throw new Error('stop')
      }
    })
  )

  t.deepEqual(seen, { height: 50000, minDuration: Math.ceil(50000 / Math.floor(400 * 0.95)) * 50 })
})

test('a page with no time left for a scroll never calls beforeScroll', async t => {
  const browserless = await getBrowserContext(t)
  const { url, images } = await serve(t, { height: 150000, background: '#fff' })
  let called = false

  await screenshot(browserless, url, {
    timeout: 5000,
    beforeScroll: () => {
      called = true
    }
  })

  t.false(called)
  t.true(images.size < VIEWPORT_IMAGES, `the page was not scrolled (${images.size} images)`)
})

test('no real scroll is faster than the minDuration beforeScroll gets', async t => {
  const { url, images } = await serve(t, { height: 150000 })
  const browserless = await getBrowserContext(t)
  const page = await browserless.page()
  t.teardown(() => page.close())
  await page.goto(url, { waitUntil: 'load' })
  let scrollStartedAt
  let minDuration

  await prepareFullDocument(page, {
    goto: browserless.goto,
    timeout: TIMEOUT * 2,
    beforeScroll: info => {
      minDuration = info.minDuration
      scrollStartedAt = Date.now()
    }
  })
  const scrolledMs = Date.now() - scrollStartedAt

  t.true(minDuration > 5000, 'the page takes a long scroll')
  t.true(scrolledMs >= minDuration, `scrolled in ${scrolledMs}ms, minDuration ${minDuration}ms`)
  t.is(images.size, Math.floor((150000 - 1) / IMAGE_EVERY_PX), 'the scroll loaded every image')
})
