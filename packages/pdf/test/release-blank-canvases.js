'use strict'

const { getBrowserContext, runServer } = require('@browserless/test')
const { default: test } = require('ava')

const createPdf = require('..')

const TIMEOUT = 30000
const WIDTH = 1201
const HEIGHT = 1603
const FAINTEST = 'rgba(0,0,0,0.004)'

const IMAGE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="red"/></svg>'

const canvasPage = ({ script, style = '', count = 1 }) => `<!doctype html>
<style>body{margin:0}canvas{display:block;${style}}</style>
${`<p>page</p><canvas width="${WIDTH}" height="${HEIGHT}"></canvas>`.repeat(count)}
<script>
  const canvases = [...document.querySelectorAll('canvas')]
  const clear = canvas => canvas.getContext('2d').clearRect(0, 0, ${WIDTH}, ${HEIGHT})
  const fill = (canvas, color, ...rect) => {
    const context = canvas.getContext('2d')
    context.fillStyle = color
    context.fillRect(...rect)
  }
  const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve))
  window.ready = (async () => {
    ${script}
    await nextFrame()
    await nextFrame()
    window.resizes = 0
    new MutationObserver(records => (window.resizes += records.length)).observe(document.body, {
      attributeFilter: ['width', 'height'],
      subtree: true
    })
  })()
</script>`

const countOf = (buffer, pattern) => buffer.toString('latin1').match(pattern)?.length ?? 0
const imagesIn = buffer => countOf(buffer, /\/Subtype \/Image/g)
const fontsIn = buffer => countOf(buffer, /\/Type \/Font\b/g)
const pagesIn = buffer => countOf(buffer, /\/Type \/Page\b/g)

const readLayout = () =>
  [...document.querySelectorAll('canvas')].map(canvas => {
    const { x, y, width, height } = canvas.getBoundingClientRect()
    return [x, y, width, height, canvas.width, canvas.height, canvas.getAttribute('width')]
  })

/* global document */

const print = async (t, html, opts) => {
  const browserless = await getBrowserContext(t)
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(html)
  })
  return browserless.withPage((page, goto) => async () => {
    await page.goto(url)
    await page.evaluate('window.ready')
    const before = await page.evaluate(readLayout)
    const buffer = Buffer.from(
      await createPdf({ goto }).render(page, { timeout: TIMEOUT, ...opts })
    )
    const after = await page.evaluate(readLayout)
    const resizes = await page.evaluate('window.resizes')
    return {
      resizes,
      images: imagesIn(buffer),
      fonts: fontsIn(buffer),
      pages: pagesIn(buffer),
      before,
      after
    }
  })()
}

const printBoth = async (t, html) => ({
  kept: await print(t, html),
  released: await print(t, html, { releaseBlankCanvases: true })
})

const isLeftAsItIs = async (t, script) => {
  const { kept, released } = await printBoth(t, canvasPage({ script }))
  t.true(kept.images > 0, 'the canvas is in the pdf without the option')
  t.is(released.images, kept.images)
  t.is(released.resizes, 0)
}

test('a blank canvas is printed as an image without releaseBlankCanvases', async t => {
  const { images } = await print(t, canvasPage({ script: 'canvases.forEach(clear)', count: 3 }))
  t.true(images > 0)
})

test('releaseBlankCanvases prints nothing for blank canvases', async t => {
  const { images } = await print(t, canvasPage({ script: 'canvases.forEach(clear)', count: 3 }), {
    releaseBlankCanvases: true
  })
  t.is(images, 0)
})

test('releaseBlankCanvases applies to a pdf taken from a url', async t => {
  const browserless = await getBrowserContext(t)
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(canvasPage({ script: 'canvases.forEach(clear)', count: 3 }))
  })
  const buffer = await browserless.pdf(url, { releaseBlankCanvases: true, adblock: false })
  t.is(imagesIn(Buffer.from(buffer)), 0)
})

for (const [name, style] of [
  ['sized by its bitmap', ''],
  ['sized by css', 'width:600px;height:800px'],
  ['as wide as the page', 'width:100%;height:auto']
]) {
  test(`releaseBlankCanvases keeps the layout and page count of a canvas ${name}`, async t => {
    const html = canvasPage({ script: 'canvases.forEach(clear)', style, count: 3 })
    const { kept, released } = await printBoth(t, html)
    t.is(released.pages, kept.pages)
    t.deepEqual(released.after, released.before)
  })
}

for (const [name, x, y] of [
  ['first', 0, 0],
  ['middle', 603, 805],
  ['last', WIDTH - 1, HEIGHT - 1]
]) {
  test(`releaseBlankCanvases keeps a canvas whose only mark is its ${name} pixel`, async t => {
    await isLeftAsItIs(t, `fill(canvases[0], '${FAINTEST}', ${x}, ${y}, 1, 1)`)
  })
}

for (const [name, color] of [
  ['one faint pixel', FAINTEST],
  ['an opaque pixel', 'black']
]) {
  test(`releaseBlankCanvases keeps a canvas read often by the page with ${name}`, async t => {
    await isLeftAsItIs(
      t,
      `canvases[0].getContext('2d', { willReadFrequently: true })
       fill(canvases[0], '${color}', 603, 805, 1, 1)`
    )
  })
}

test('releaseBlankCanvases keeps a canvas the browser moved out of the GPU', async t => {
  await isLeftAsItIs(
    t,
    `fill(canvases[0], '${FAINTEST}', 603, 805, 1, 1)
     const context = canvases[0].getContext('2d')
     for (let i = 0; i < 12; i++) context.getImageData(0, 0, 1, 1)`
  )
})

test('releaseBlankCanvases releases a blank canvas of exactly 512 x 512 pixels', async t => {
  const script = `
    canvases[0].width = 512
    canvases[0].height = 512
    canvases[0].getContext('2d').clearRect(0, 0, 512, 512)`
  const { kept, released } = await printBoth(t, canvasPage({ script }))
  t.true(kept.images > 0)
  t.is(released.images, 0)
})

for (const [name, attribute] of [
  ['without a width attribute', 'removeAttribute("width")'],
  ['with a width written as 01201', 'setAttribute("width", "01201")']
]) {
  test(`releaseBlankCanvases releases a canvas ${name} and leaves its markup`, async t => {
    const script = `
      canvases[0].${attribute}
      canvases[0].getContext('2d').clearRect(0, 0, ${WIDTH}, ${HEIGHT})`
    const { kept, released } = await printBoth(t, canvasPage({ script }))
    t.true(kept.images > 0)
    t.is(released.images, 0)
    t.deepEqual(released.after, released.before)
  })
}

test('releaseBlankCanvases gives a canvas without a context a 2D one', async t => {
  const browserless = await getBrowserContext(t)
  const acceptsWebgl = releaseBlankCanvases =>
    browserless.withPage((page, goto) => async () => {
      await page.setContent(`<canvas width="${WIDTH}" height="${HEIGHT}"></canvas>`)
      await createPdf({ goto }).render(page, { timeout: TIMEOUT, releaseBlankCanvases })
      return page.evaluate(() => document.querySelector('canvas').getContext('webgl') !== null)
    })()
  t.true(await acceptsWebgl(false))
  t.false(await acceptsWebgl(true))
})

for (const [name, color] of [
  ['drawn', '1, 0, 0, 1'],
  ['blank', '0, 0, 0, 0']
]) {
  test(`releaseBlankCanvases keeps a ${name} WebGL canvas`, async t => {
    await isLeftAsItIs(
      t,
      `const gl = canvases[0].getContext('webgl')
       gl.clearColor(${color})
       gl.clear(gl.COLOR_BUFFER_BIT)`
    )
  })
}

test('releaseBlankCanvases keeps a blank canvas too small to matter', async t => {
  await isLeftAsItIs(
    t,
    `canvases[0].width = 500
     canvases[0].height = 500
     canvases[0].getContext('2d').clearRect(0, 0, 500, 500)`
  )
})

test('releaseBlankCanvases prints what the page draws on a blank canvas at beforeprint', async t => {
  const script = `
    clear(canvases[0])
    window.addEventListener('beforeprint', () => {
      clear(canvases[0])
      const context = canvases[0].getContext('2d')
      context.font = '40px monospace'
      context.fillText('drawn to be printed', 20, 60)
    })`
  const blank = await print(t, canvasPage({ script: 'clear(canvases[0])' }))
  const { kept, released } = await printBoth(t, canvasPage({ script }))
  t.true(kept.fonts > blank.fonts)
  t.is(released.fonts, kept.fonts)
})

test('releaseBlankCanvases keeps a canvas it cannot read and releases the blank ones after it', async t => {
  const image = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'image/svg+xml')
    res.end(IMAGE)
  })
  const script = `
    const image = new Image()
    image.src = '${image}'
    await image.decode()
    canvases[0].getContext('2d').drawImage(image, 0, 0)
    canvases.slice(1).forEach(clear)`
  const alone = await print(t, canvasPage({ script }))
  const { released } = await printBoth(t, canvasPage({ script, count: 3 }))
  t.true(alone.images > 0)
  t.is(released.images, alone.images)
})
