'use strict'

const { getBrowserContext, runServer } = require('@browserless/test')
const { default: test } = require('ava')

const createPdf = require('..')

const TIMEOUT = 30000
const HEIGHT = 20000
const IMAGE_EVERY_PX = 2000
const IMAGE_EXTENSION = '.png'
const SCROLLER_AFTER_PX = 1600
const STRIPES = 'repeating-linear-gradient(0deg,#c84,#c84 40px,#26c 40px,#26c 80px)'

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

const pageWithLateScroller = ({ background }) => `<!doctype html>
<html>
  <body style="margin:0;position:relative;height:${HEIGHT}px;background:${background}">
    ${lazyImages()}
    <script>
      const addScroller = () => {
        if (window.scrollY < ${SCROLLER_AFTER_PX}) return
        window.removeEventListener('scroll', addScroller)
        document.body.style.background = '${STRIPES}'
        const scroller = document.createElement('div')
        scroller.style.cssText = 'position:fixed;top:0;left:0;width:50%;height:100vh;overflow-y:auto'
        scroller.innerHTML = '<div style="height:${HEIGHT * 2}px;background:${STRIPES}"></div>'
        document.body.appendChild(scroller)
      }
      window.addEventListener('scroll', addScroller)
    </script>
  </body>
</html>`

const serve = async (t, page) => {
  const images = new Set()
  const url = await runServer(t, ({ req, res }) => {
    if (req.url.endsWith(IMAGE_EXTENSION)) {
      images.add(req.url)
      res.setHeader('content-type', 'image/png')
      return res.end(PIXEL)
    }
    if (req.url !== '/') return res.writeHead(404).end()
    res.setHeader('content-type', 'text/html')
    res.end(page)
  })
  return { url, images }
}

const prepare = async (t, opts, { background = STRIPES } = {}) => {
  const browserless = await getBrowserContext(t)
  const { url, images } = await serve(t, pageWithLateScroller({ background }))
  await browserless.withPage(
    (page, goto) => async () =>
      createPdf({ goto }).prepare(page, url, { adblock: false, timeout: TIMEOUT, ...opts })
  )()
  return images
}

const EVERY_IMAGE = Math.floor((HEIGHT - 1) / IMAGE_EVERY_PX)

test('with lockScrollRoot a pdf scrolls the whole document even when the page adds a scroller', async t => {
  const images = await prepare(t, { lockScrollRoot: true })
  t.is(images.size, EVERY_IMAGE, 'the scroll loaded every image of the document')
})

test('without lockScrollRoot a pdf follows the scroller the page adds once scrolled', async t => {
  const images = await prepare(t)
  t.true(
    images.size < EVERY_IMAGE,
    `the document was not scrolled to its end (${images.size} images)`
  )
})

test('with lockScrollRoot a pdf that does not wait for the page scrolls the whole document', async t => {
  const images = await prepare(t, { lockScrollRoot: true, waitUntil: 'load' })
  t.is(images.size, EVERY_IMAGE, 'the scroll loaded every image of the document')
})

test('with lockScrollRoot the short scroll of a page not ready yet keeps to the document', async t => {
  const images = await prepare(t, { lockScrollRoot: true }, { background: '#fff' })
  t.is(images.size, EVERY_IMAGE, 'the scroll loaded every image of the document')
})

test('with lockScrollRoot the full scroll after a short one looks for a scroller again', async t => {
  const heights = []
  const onScrollStep = ({ height }) => heights.push(height)
  await prepare(t, { lockScrollRoot: true, onScrollStep }, { background: '#fff' })
  t.is(heights[0], HEIGHT)
  t.is(heights.at(-1), HEIGHT * 2)
})

test('without lockScrollRoot the short scroll of a page not ready yet follows the added scroller', async t => {
  const images = await prepare(t, {}, { background: '#fff' })
  t.true(
    images.size < EVERY_IMAGE,
    `the document was not scrolled to its end (${images.size} images)`
  )
})
