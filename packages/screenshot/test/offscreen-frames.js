'use strict'

const { getBrowserContext, runServer } = require('@browserless/test')
const sharp = require('sharp')
const { default: test } = require('ava')

const createScreenshot = require('..')

const VIEWPORT = { width: 800, height: 600, deviceScaleFactor: 1 }
const BORDER = 10
const FRAME_WIDTH = 300
const GAP = 900

const RED = [255, 0, 0]
const GREEN = [0, 255, 0]
const BLUE = [0, 0, 255]
const WHITE = [255, 255, 255]

const color = ([r, g, b]) => `rgb(${r},${g},${b})`

const FRAME = `<!doctype html><body style="margin:0;background:${color(RED)}"></body>`

const frameTag = ({ src, height, style = '' }) =>
  `<iframe src="${src}" style="display:block;border:${BORDER}px solid ${color(
    GREEN
  )};width:${FRAME_WIDTH}px;height:${height}px;${style}"></iframe>`

const pixelAt = async (png, x, y) => {
  const { data } = await sharp(png)
    .extract({ left: x, top: y, width: 1, height: 1 })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return [...data]
}

const shoot = async (t, body, opts) => {
  const browserless = await getBrowserContext(t)
  const url = await runServer(t, ({ req, res }) => {
    res.setHeader('content-type', 'text/html')
    if (req.url === '/frame') return res.end(FRAME)
    const src = `http://localhost:${req.socket.localPort}/frame`
    res.end(`<!doctype html><body style="margin:0">${body(src)}</body>`)
  })
  t.not(new URL(url).hostname, 'localhost')
  return browserless.withPage((page, goto) => async () => {
    const png = await createScreenshot({ goto })(page)(url, {
      adblock: false,
      fullPage: true,
      timeout: 20000,
      viewport: VIEWPORT,
      ...opts
    })
    return { png, scrollY: await page.evaluate(() => window.scrollY) }
  })()
}

for (const waitUntil of ['auto', 'load']) {
  test(`a full page paints cross-origin iframes below the viewport (${waitUntil})`, async t => {
    const heights = [200, 1500, 200]
    const { png, scrollY } = await shoot(
      t,
      src =>
        `<div style="height:${GAP}px;background:${color(BLUE)}"></div>` +
        heights
          .map(height => frameTag({ src, height }) + `<div style="height:${GAP}px"></div>`)
          .join(''),
      { waitUntil }
    )

    t.is(scrollY, 0)
    t.deepEqual(await pixelAt(png, 100, 100), BLUE)
    let top = GAP
    for (const height of heights) {
      const first = top + BORDER
      t.deepEqual(await pixelAt(png, 100, top + 2), GREEN, `border of ${height}`)
      t.deepEqual(await pixelAt(png, BORDER + 1, first + 1), RED, `top of ${height}`)
      t.deepEqual(
        await pixelAt(png, BORDER + FRAME_WIDTH - 2, first + height - 2),
        RED,
        `bottom of ${height}`
      )
      t.deepEqual(await pixelAt(png, 100, first + height + BORDER + 5), WHITE, `below ${height}`)
      top += height + BORDER * 2 + GAP
    }
  })
}

test('fixed page chrome is not copied into an iframe', async t => {
  const bar = edge =>
    `<div style="position:fixed;${edge}:0;left:0;right:0;height:80px;background:${color(
      BLUE
    )}"></div>`
  const { png } = await shoot(
    t,
    src =>
      bar('top') +
      bar('bottom') +
      `<div style="height:${GAP}px"></div>${frameTag({
        src,
        height: 400
      })}<div style="height:${GAP}px"></div>`,
    { waitUntil: 'load' }
  )
  const first = GAP + BORDER
  for (const y of [5, 40, 90, 200, 320, 395]) {
    t.deepEqual(await pixelAt(png, 100, first + y), RED, `row ${y}`)
  }
})

test('a frame clipped by its container does not cost the others their paint', async t => {
  const { png } = await shoot(
    t,
    src =>
      `<div style="height:${GAP}px"></div>` +
      `<div style="overflow:hidden;width:200px;height:50px"><div style="margin-left:250px">${frameTag(
        { src, height: 100 }
      )}</div></div>`.repeat(8) +
      frameTag({ src, height: 100 }) +
      `<div style="height:${GAP}px"></div>`,
    { waitUntil: 'load', timeout: 11000 }
  )
  t.deepEqual(await pixelAt(png, 100, GAP + 8 * 50 + BORDER + 50), RED)
})
