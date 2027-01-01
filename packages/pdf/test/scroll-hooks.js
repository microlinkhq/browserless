'use strict'

const { getBrowserContext, runServer } = require('@browserless/test')
const { default: test } = require('ava')

const createPdf = require('..')

const TIMEOUT = 30000
const HEIGHT = 150000
const IMAGE_EVERY_PX = 2000
const VIEWPORT_IMAGES = 5
const IMAGE_EXTENSION = '.png'

const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
)

const lazyImages = () => {
  const images = []
  for (let top = IMAGE_EVERY_PX; top < HEIGHT; top += IMAGE_EVERY_PX) {
    images.push(
      `<img loading="lazy" src="/${top}${IMAGE_EXTENSION}" width="600" height="400" style="position:absolute;top:${top}px;left:0">`
    )
  }
  return images.join('')
}

const TALL_PAGE = `<!doctype html><html><body style="margin:0;position:relative;height:${HEIGHT}px;background:repeating-linear-gradient(0deg,#c84,#c84 40px,#26c 40px,#26c 80px)">${lazyImages()}</body></html>`

const serve = async t => {
  const images = new Set()
  const url = await runServer(t, ({ req, res }) => {
    if (req.url.endsWith(IMAGE_EXTENSION)) {
      images.add(req.url)
      res.setHeader('content-type', 'image/png')
      return res.end(PIXEL)
    }
    if (req.url !== '/') return res.writeHead(404).end()
    res.setHeader('content-type', 'text/html')
    res.end(TALL_PAGE)
  })
  return { url, images }
}

const refuseToScroll = seen => info => {
  seen.push(info)
  throw Object.assign(new Error('too tall to scroll'), { code: 'ETOOTALL' })
}

test('a pdf stopped by beforeScroll is never scrolled nor printed', async t => {
  const browserless = await getBrowserContext(t)
  const { url, images } = await serve(t)
  const seen = []
  let printed = false

  const error = await t.throwsAsync(
    browserless.withPage((page, goto) => async () => {
      page.pdf = async () => {
        printed = true
      }
      return createPdf({ goto })(page)(url, {
        adblock: false,
        timeout: TIMEOUT,
        beforeScroll: refuseToScroll(seen)
      })
    })()
  )

  t.is(error.code, 'ETOOTALL')
  t.is(seen[0].height, HEIGHT)
  t.true(seen[0].minDuration > 0)
  t.false(printed)
  t.true(images.size < VIEWPORT_IMAGES, `the page was not scrolled (${images.size} images)`)
})

test('pdf.prepare hands beforeScroll to the full document scroll', async t => {
  const browserless = await getBrowserContext(t)
  const { url, images } = await serve(t)
  const seen = []

  const error = await t.throwsAsync(
    browserless.withPage(
      (page, goto) => async () =>
        createPdf({ goto }).prepare(page, url, {
          adblock: false,
          timeout: TIMEOUT,
          beforeScroll: refuseToScroll(seen)
        })
    )()
  )

  t.is(error.code, 'ETOOTALL')
  t.is(seen.length, 1)
  t.true(images.size < VIEWPORT_IMAGES, `the page was not scrolled (${images.size} images)`)
})

test('pdf.prepare hands onScrollStep to the full document scroll', async t => {
  const browserless = await getBrowserContext(t)
  const { url, images } = await serve(t)
  const seen = []

  const error = await t.throwsAsync(
    browserless.withPage(
      (page, goto) => async () =>
        createPdf({ goto }).prepare(page, url, {
          adblock: false,
          timeout: TIMEOUT,
          onScrollStep: refuseToScroll(seen)
        })
    )()
  )

  t.is(error.code, 'ETOOTALL')
  t.is(seen.length, 1)
  t.is(seen[0].height, HEIGHT)
  t.true(seen[0].remainingDuration > 0)
  t.true(images.size < VIEWPORT_IMAGES, `the page was not scrolled (${images.size} images)`)
})
