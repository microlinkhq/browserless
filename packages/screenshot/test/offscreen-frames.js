'use strict'

const { getBrowserContext, runServer } = require('@browserless/test')
const sharp = require('sharp')
const { default: test } = require('ava')

const createScreenshot = require('..')
const { findOffscreenFrames } = require('../src/paint-offscreen-frames')

const frameIds = async page => {
  const handle = await page.evaluateHandle(findOffscreenFrames)
  try {
    return await page.evaluate(list => list.map(el => el.id), handle)
  } finally {
    await handle.dispose()
  }
}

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

let redPng
const redPixel = () => {
  redPng ||= sharp({
    create: { width: 20, height: 20, channels: 3, background: { r: 255, g: 0, b: 0 } }
  })
    .png()
    .toBuffer()
  return redPng
}

const frameTag = ({ src, height, width = FRAME_WIDTH, border = BORDER, id, style = '' }) =>
  `<iframe${
    id ? ` id="${id}"` : ''
  } src="${src}" style="display:block;border:${border}px solid ${color(
    GREEN
  )};width:${width}px;height:${height}px;${style}"></iframe>`

const pixelAt = async (png, x, y) => {
  const { data } = await sharp(png)
    .extract({ left: x, top: y, width: 1, height: 1 })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return [...data]
}

const shoot = async (t, body, opts, { sameOrigin = false, csp, inspect } = {}) => {
  const browserless = await getBrowserContext(t)
  const url = await runServer(t, async ({ req, res }) => {
    if (req.url === '/pixel.png') {
      res.setHeader('content-type', 'image/png')
      res.end(await redPixel())
      return
    }
    res.setHeader('content-type', 'text/html')
    if (req.url === '/frame') return res.end(FRAME)
    if (csp) res.setHeader('content-security-policy', csp)
    const port = req.socket.localPort
    const src = sameOrigin ? `http://127.0.0.1:${port}/frame` : `http://localhost:${port}/frame`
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
    const [scrollY, innerHeight, innerWidth, backgrounds] = await page.evaluate(() => [
      window.scrollY,
      window.innerHeight,
      window.innerWidth,
      [...document.querySelectorAll('iframe')].map(el =>
        window.getComputedStyle(el).backgroundImage.includes('data:image')
      )
    ])
    const extra = inspect ? await inspect(page) : undefined
    return { png, scrollY, innerHeight, innerWidth, backgrounds, extra }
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

test('a cross-origin iframe in an open shadow root below the viewport is painted', async t => {
  const { png, backgrounds } = await shoot(
    t,
    src =>
      `<div style="height:${GAP}px"></div><div id="host"></div><script>
        const root = document.getElementById('host').attachShadow({ mode: 'open' })
        const frame = document.createElement('iframe')
        frame.src = '${src}'
        frame.style.cssText = 'display:block;border:${BORDER}px solid ${color(
        GREEN
      )};width:${FRAME_WIDTH}px;height:80px'
        root.appendChild(frame)
      </script>`,
    { waitUntil: 'load' }
  )
  t.deepEqual(backgrounds, [])
  t.deepEqual(await pixelAt(png, BORDER + 1, GAP + BORDER + 1), RED)
})

test('a fixed iframe inside a transformed box is painted at its document position', async t => {
  const { png, backgrounds } = await shoot(
    t,
    src =>
      `<div style="height:${GAP}px"></div><div style="transform:translateZ(0)">${frameTag({
        src,
        height: 80,
        style: 'position:fixed;top:0'
      })}</div>`,
    { waitUntil: 'load' }
  )
  t.deepEqual(backgrounds, [false])
  t.deepEqual(await pixelAt(png, BORDER + 1, GAP + BORDER + 1), RED)
})

test('a same-origin iframe below the viewport is the frame itself', async t => {
  const { png, scrollY, backgrounds, extra } = await shoot(
    t,
    src => `<div style="height:${GAP}px"></div>${frameTag({ src, height: 100 })}`,
    { waitUntil: 'load' },
    { sameOrigin: true, inspect: frameIds }
  )
  t.is(scrollY, 0)
  t.deepEqual(extra, [])
  t.deepEqual(backgrounds, [false])
  t.deepEqual(await pixelAt(png, BORDER + 1, GAP + BORDER + 1), RED)
})

test('a cross-origin iframe already in the viewport is the frame itself', async t => {
  const { png, scrollY, backgrounds } = await shoot(t, src => frameTag({ src, height: 200 }), {
    waitUntil: 'load'
  })
  t.is(scrollY, 0)
  t.deepEqual(backgrounds, [false])
  t.deepEqual(await pixelAt(png, BORDER + 1, BORDER + 1), RED)
})

test('a frame that starts in the viewport and runs below it is painted', async t => {
  const { png, backgrounds, innerHeight } = await shoot(
    t,
    src =>
      `${frameTag({
        src,
        height: 400,
        style: 'position:absolute;left:0;top:0'
      })}<script>document.querySelector('iframe').style.top = (window.innerHeight - 1) + 'px'</script><div style="height:${GAP}px"></div>`,
    { waitUntil: 'load' }
  )
  t.deepEqual(backgrounds, [false])
  t.deepEqual(await pixelAt(png, BORDER + 1, innerHeight - 1 + BORDER + 390), RED)
})

test('a frame that starts on the viewport edge is painted', async t => {
  const { png, backgrounds, innerHeight } = await shoot(
    t,
    src =>
      `${frameTag({
        src,
        height: 100,
        style: 'position:absolute;left:0;top:0'
      })}<script>document.querySelector('iframe').style.top = window.innerHeight + 'px'</script><div style="height:${
        GAP * 2
      }px"></div>`,
    { waitUntil: 'load' }
  )
  t.deepEqual(backgrounds, [false])
  t.deepEqual(await pixelAt(png, BORDER + 1, innerHeight + BORDER + 1), RED)
})

test('hidden, transparent, and hairline frames are not painted', async t => {
  const { png, backgrounds, extra } = await shoot(
    t,
    src =>
      `<div style="height:${GAP}px"></div>` +
      frameTag({ src, id: 'fade', height: 40, style: 'opacity:0' }) +
      frameTag({ src, id: 'hidden', height: 40, style: 'visibility:hidden' }) +
      frameTag({ src, id: 'thin', height: 20, width: 1, border: 0 }) +
      frameTag({ src, id: 'narrow', height: 20, width: 2, border: 0 }) +
      frameTag({ src, id: 'body', height: 80 }),
    { waitUntil: 'load' },
    { inspect: frameIds }
  )
  t.deepEqual(backgrounds, [false, false, false, false, false])
  t.deepEqual(extra, ['narrow', 'body'])
  const width1Top = GAP + (40 + BORDER * 2) * 2
  t.notDeepEqual(await pixelAt(png, 0, width1Top + 10), RED)
  const width2Top = width1Top + 20
  t.deepEqual(await pixelAt(png, 0, width2Top + 1), RED)
  const top = width2Top + 20 + BORDER
  t.deepEqual(await pixelAt(png, BORDER + 1, top + 1), RED)
})

test('a fixed iframe inside a scrolling box is painted', async t => {
  const { extra } = await shoot(
    t,
    src => {
      const box = (id, style) =>
        `<div style="${style}">${frameTag({
          src,
          id,
          height: 40,
          width: 40,
          border: 0,
          style: 'position:fixed;top:1200px;left:0'
        })}</div>`
      return (
        box('transformed', 'transform:translateZ(0)') +
        box('filtered', 'filter:opacity(1)') +
        box('perspective', 'perspective:1px') +
        box('painted', 'contain:paint') +
        box('strict', 'contain:strict') +
        box('content', 'contain:content') +
        box('backdrop', 'backdrop-filter:blur(1px)') +
        box('willed', 'will-change:transform') +
        box('willPerspective', 'will-change:perspective') +
        box('willFilter', 'will-change:filter') +
        box('willBackdrop', 'will-change:backdrop-filter') +
        box('translated', 'translate:1px') +
        box('rotated', 'rotate:1deg') +
        box('scaled', 'scale:1.01') +
        box('layout', 'contain:layout') +
        box('visible', 'content-visibility:auto') +
        box('motion', "offset-path:path('M 0 0');offset-anchor:0% 0%") +
        box('willTranslate', 'will-change:translate') +
        box('willRotate', 'will-change:rotate') +
        box('willScale', 'will-change:scale') +
        box('willContain', 'will-change:contain') +
        box('willOffset', 'will-change:offset-path') +
        box('willVisibility', 'will-change:content-visibility') +
        `<div style="transform:translateZ(0)"><div style="position:fixed;top:0;left:0;transform:translateZ(0)">${frameTag(
          {
            src,
            id: 'scrollfixed',
            height: 40,
            width: 40,
            border: 0,
            style: 'position:fixed;top:1200px;left:0'
          }
        )}</div></div>` +
        box('fixedbox', 'position:fixed;top:0;left:0;transform:translateZ(0)') +
        `<div style="position:fixed;top:0;left:0"><div style="transform:translateZ(0)">${frameTag({
          src,
          id: 'innerfixed',
          height: 40,
          width: 40,
          border: 0,
          style: 'position:fixed;top:1200px;left:0'
        })}</div></div>` +
        frameTag({
          src,
          id: 'viewport',
          height: 40,
          width: 40,
          border: 0,
          style: 'position:fixed;top:700px;left:200px'
        }) +
        frameTag({
          src,
          id: 'self',
          height: 40,
          width: 40,
          border: 0,
          style: 'position:fixed;top:700px;left:400px;transform:translateZ(0)'
        }) +
        box('origin', 'will-change:transform-origin') +
        box('perspectiveOrigin', 'will-change:perspective-origin') +
        '<div id="shadowHost" style="transform:translateZ(0)"></div>' +
        `<div id="slotHost">${frameTag({
          src,
          id: 'slotted',
          height: 40,
          width: 40,
          border: 0,
          style: 'position:fixed;top:1200px;left:0'
        })}</div>` +
        `<script>
          const shadowHost = document.getElementById('shadowHost')
          shadowHost.attachShadow({ mode: 'open' }).innerHTML =
            '<iframe id="shadowed" src="${src}" style="display:block;border:0;width:40px;height:40px;position:fixed;top:1200px;left:0"></iframe>'
          document.getElementById('slotHost').attachShadow({ mode: 'open' }).innerHTML =
            '<div style="transform:translateZ(0)"><slot></slot></div>'
        </script>`
      )
    },
    { waitUntil: 'load' },
    { inspect: frameIds }
  )
  t.deepEqual(extra, [
    'transformed',
    'filtered',
    'perspective',
    'painted',
    'strict',
    'content',
    'backdrop',
    'willed',
    'willPerspective',
    'willFilter',
    'willBackdrop',
    'translated',
    'rotated',
    'scaled',
    'layout',
    'visible',
    'motion',
    'willTranslate',
    'willRotate',
    'willScale',
    'willContain',
    'willOffset',
    'willVisibility',
    'scrollfixed',
    'slotted',
    'shadowed'
  ])
})

test('a fixed iframe is painted only inside a box that scrolls with the page', async t => {
  const { extra } = await shoot(
    t,
    src => {
      const fixed = id =>
        frameTag({
          src,
          id,
          height: 40,
          width: 40,
          border: 0,
          style: 'position:fixed;top:1200px;left:0'
        })
      const wrap = (id, tag, style) => `<${tag} style="${style}">${fixed(id)}</${tag}>`
      return (
        wrap('inlineFilter', 'span', 'filter:opacity(1)') +
        wrap('inlineBackdrop', 'span', 'backdrop-filter:blur(1px)') +
        wrap('inlineWillFilter', 'span', 'will-change:filter') +
        wrap('inlineWillBackdrop', 'span', 'will-change:backdrop-filter') +
        wrap('inlineBlock', 'span', 'display:inline-block;transform:translateZ(0)') +
        wrap('inlineFlex', 'div', 'display:inline-flex;transform:translateZ(0)') +
        wrap('preserve', 'div', 'transform-style:preserve-3d') +
        wrap('willStyle', 'div', 'will-change:transform-style') +
        `<div style="display:contents;position:sticky;top:0"><div style="transform:translateZ(0)">${fixed(
          'stickyContents'
        )}</div></div>` +
        `<div style="transform:translateZ(0)"><div style="position:sticky;top:0">${fixed(
          'stickyInner'
        )}</div></div>` +
        wrap('stickyAuto', 'div', 'position:sticky;transform:translateZ(0)') +
        `<svg width="200" height="200"><g style="transform:translateZ(0)"><foreignObject width="80" height="80">${fixed(
          'svgGroup'
        )}</foreignObject></g></svg>` +
        wrap('inlineTransform', 'span', 'transform:translateZ(0)') +
        wrap('spanTranslate', 'span', 'translate:1px') +
        wrap('spanRotate', 'span', 'rotate:1deg') +
        wrap('spanScale', 'span', 'scale:1.01') +
        wrap('spanPerspective', 'span', 'perspective:1px') +
        wrap('spanOffset', 'span', "offset-path:path('M 0 0');offset-anchor:0% 0%") +
        wrap('spanVisibility', 'span', 'content-visibility:auto') +
        wrap('spanPreserve', 'span', 'transform-style:preserve-3d') +
        wrap('spanContain', 'span', 'contain:paint') +
        wrap('spanWill', 'span', 'will-change:transform') +
        wrap('spanWillPerspective', 'span', 'will-change:perspective') +
        wrap('spanWillTranslate', 'span', 'will-change:translate') +
        wrap('spanWillRotate', 'span', 'will-change:rotate') +
        wrap('spanWillScale', 'span', 'will-change:scale') +
        wrap('spanWillContain', 'span', 'will-change:contain') +
        wrap('spanWillOffset', 'span', 'will-change:offset-path') +
        wrap('spanWillVisibility', 'span', 'will-change:content-visibility') +
        wrap('spanWillStyle', 'span', 'will-change:transform-style') +
        wrap('flat', 'div', 'transform-style:flat') +
        wrap('sticky', 'div', 'position:sticky;top:0;transform:translateZ(0)') +
        wrap('stickyBottom', 'div', 'position:sticky;bottom:0;transform:translateZ(0)') +
        wrap('stickyLeft', 'div', 'position:sticky;left:0;transform:translateZ(0)') +
        wrap('stickyRight', 'div', 'position:sticky;right:0;transform:translateZ(0)') +
        `<div style="position:sticky;top:0"><div style="transform:translateZ(0)">${fixed(
          'stickyOuter'
        )}</div></div>` +
        fixed('rootFilter') +
        '<script>document.documentElement.style.filter="opacity(1)"</script>'
      )
    },
    { waitUntil: 'load' },
    { inspect: frameIds }
  )
  t.deepEqual(extra, [
    'inlineFilter',
    'inlineBackdrop',
    'inlineWillFilter',
    'inlineWillBackdrop',
    'inlineBlock',
    'inlineFlex',
    'preserve',
    'willStyle',
    'stickyContents',
    'stickyInner',
    'stickyAuto',
    'svgGroup'
  ])
})

test('a boxless ancestor does not pin or scroll a fixed iframe', async t => {
  const { extra } = await shoot(
    t,
    src =>
      `<div style="height:${GAP}px"></div>` +
      `<div style="display:contents;position:fixed">${frameTag({
        src,
        id: 'contentsFixed',
        height: 40,
        width: 40,
        border: 0
      })}</div>` +
      `<div style="display:contents;filter:opacity(1)">${frameTag({
        src,
        id: 'contentsFilter',
        height: 40,
        width: 40,
        border: 0,
        style: 'position:fixed;top:1200px;left:0'
      })}</div>` +
      `<div id="hFixed">${frameTag({
        src,
        id: 'slotFixed',
        height: 40,
        width: 40,
        border: 0
      })}</div>` +
      `<div id="hTranslate">${frameTag({
        src,
        id: 'slotTranslate',
        height: 40,
        width: 40,
        border: 0,
        style: 'position:fixed;top:1200px;left:80px'
      })}</div>` +
      `<div id="hBox">${frameTag({
        src,
        id: 'slotBox',
        height: 40,
        width: 40,
        border: 0,
        style: 'position:fixed;top:1200px;left:160px'
      })}</div>` +
      `<div id="hPin">${frameTag({
        src,
        id: 'slotPin',
        height: 40,
        width: 40,
        border: 0
      })}</div>` +
      `<script>
        const shadow = (id, html) => {
          document.getElementById(id).attachShadow({ mode: 'open' }).innerHTML = html
        }
        shadow('hFixed', '<div style="height:${GAP}px"></div><slot style="position:fixed;top:0"></slot>')
        shadow('hTranslate', '<slot style="translate:1px"></slot>')
        shadow('hBox', '<slot style="display:block;transform:translateZ(0)"></slot>')
        shadow('hPin', '<slot style="display:block;position:fixed;top:800px"></slot>')
      </script>`,
    { waitUntil: 'load' },
    { inspect: frameIds }
  )
  t.deepEqual(extra, ['contentsFixed', 'slotFixed', 'slotBox'])
})

test('a fixed iframe is left where the viewport shows it', async t => {
  const { extra } = await shoot(
    t,
    src =>
      `<div style="height:${GAP}px"></div>` +
      frameTag({ src, id: 'flow', height: 40, border: 0 }) +
      frameTag({
        src,
        id: 'pin',
        height: 40,
        width: 40,
        border: 0,
        style: 'position:fixed;top:700px;left:0'
      }) +
      `<div style="position:fixed;top:760px;left:0">${frameTag({
        src,
        id: 'nested',
        height: 40,
        width: 40,
        border: 0
      })}</div>`,
    { waitUntil: 'load' },
    { inspect: frameIds }
  )
  t.deepEqual(extra, ['flow'])
})

test('a frame is painted only when its box crosses the viewport', async t => {
  const { png, backgrounds, innerWidth, extra } = await shoot(
    t,
    src =>
      `<div style="height:${GAP * 2}px"></div>` +
      ['off-left', 'just-left', 'off-right', 'just-right']
        .map(id =>
          frameTag({
            src,
            id,
            height: 40,
            border: 0,
            style: 'position:absolute;top:900px;left:0',
            width: 20
          })
        )
        .join('') +
      frameTag({
        src,
        id: 'past-bottom',
        height: 2,
        width: 20,
        border: 0,
        style: 'position:absolute;left:40px;top:0'
      }) +
      frameTag({
        src,
        id: 'on-bottom',
        height: 2,
        width: 20,
        border: 0,
        style: 'position:absolute;left:80px;top:0'
      }) +
      frameTag({
        src,
        id: 'hair',
        height: 1,
        width: 20,
        border: 0,
        style: 'position:absolute;left:120px;top:900px'
      }) +
      `<script>
        const width = window.innerWidth
        const height = window.innerHeight
        const place = (id, left) => { document.getElementById(id).style.left = left + 'px' }
        const box = document.getElementById('off-left')
        place('off-left', -box.offsetWidth)
        place('just-left', -box.offsetWidth + 1)
        place('off-right', width)
        place('just-right', width - 1)
        document.getElementById('past-bottom').style.top = (height - 1) + 'px'
        document.getElementById('on-bottom').style.top = (height - 2) + 'px'
      </script>`,
    { waitUntil: 'load' },
    { inspect: frameIds }
  )
  t.deepEqual(backgrounds, [false, false, false, false, false, false, false])
  t.deepEqual(extra, ['just-left', 'off-right', 'just-right', 'past-bottom'])
  t.deepEqual(await pixelAt(png, 0, 910), RED)
  t.deepEqual(await pixelAt(png, 1, 910), WHITE)
  t.deepEqual(await pixelAt(png, innerWidth - 1, 910), RED)
  t.deepEqual(await pixelAt(png, innerWidth + 19, 910), RED)
})

test('a frame past the viewport is red when the capture is wide enough to include it', async t => {
  const { png, backgrounds, innerWidth } = await shoot(
    t,
    src =>
      `<div style="height:${GAP * 2}px"></div>` +
      frameTag({
        src,
        id: 'wide',
        height: 80,
        style: 'position:absolute;top:900px;left:0'
      }) +
      "<script>document.getElementById('wide').style.left = (window.innerWidth + 100) + 'px'</script>",
    { waitUntil: 'load' }
  )
  const { width } = await sharp(png).metadata()
  const frameX = innerWidth + 100
  t.true(width > frameX + BORDER + 1, `capture width ${width}, frame at ${frameX}`)
  t.deepEqual(backgrounds, [false])
  t.deepEqual(await pixelAt(png, frameX + BORDER + 1, 900 + BORDER + 1), RED)
})

test('a page that refuses data images still shows the painted frame', async t => {
  const { png, backgrounds } = await shoot(
    t,
    src =>
      `<img src="${src.replace(
        '/frame',
        '/pixel.png'
      )}" width="20" height="20" style="position:absolute;left:0;top:0">` +
      `<div style="height:${GAP}px"></div>${frameTag({ src, height: 100 })}`,
    { waitUntil: 'load' },
    {
      csp: "default-src * 'unsafe-inline' data:; img-src 'self'; style-src 'unsafe-inline'; frame-src *"
    }
  )
  t.deepEqual(backgrounds, [false])
  t.deepEqual(await pixelAt(png, BORDER + 1, GAP + BORDER + 1), RED)
  t.notDeepEqual(await pixelAt(png, 1, 1), RED)
})
