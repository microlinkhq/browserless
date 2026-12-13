'use strict'

const { default: test } = require('ava')

const {
  samplePaint: sampleScreens,
  awaitsReveal,
  awaitsMotion
} = require('../../src/pixels/sample')

const samplePaint = input => sampleScreens(input).paint
const { solidImage } = require('./_image')
const { assertLinear } = require('../_linear')

const WIDTH = 100
const HEIGHT = 100
const DOCUMENT = { width: WIDTH, height: 1000, canvas: '#FFFFFF' }

const layer = (hex, top = 0, bottom = DOCUMENT.height, extra = {}) => ({
  left: 0,
  top,
  right: WIDTH,
  bottom,
  hex,
  alpha: 1,
  ...extra
})

const screenOf = (layers, scrollY, image, extra = {}) => {
  const rects = layers
    .map((entry, index) => [
      index,
      entry.left,
      entry.top - scrollY,
      entry.right,
      entry.bottom - scrollY,
      entry.live?.hex ?? entry.hex,
      entry.live?.alpha ?? entry.alpha,
      entry.live?.end ?? entry.live?.alpha ?? entry.alpha
    ])
    .filter(([, , top, , bottom]) => bottom > 0 && top < HEIGHT)
  return {
    scrollY,
    width: WIDTH,
    height: HEIGHT,
    scale: 1,
    image,
    rects,
    after: rects.map(rect => [...rect.slice(0, 5), rect[6]]),
    ...extra
  }
}

const shareOf = (paint, hex) => paint.find(([painted]) => painted === hex)?.[1] ?? 0

test('with no screen the paint is the declared model, as before pixels existed', t => {
  const paint = samplePaint({ layers: [layer('#E6007A', 0, 500)], document: DOCUMENT })
  t.is(shareOf(paint, '#E6007A'), 0.5)
  t.is(shareOf(paint, '#FFFFFF'), 0.5)
})

test('a layer the screen never shows is dropped on the screen and below it', t => {
  const layers = [layer('#E6007A')]
  const screen = screenOf(layers, 0, solidImage(WIDTH, HEIGHT, '#FFFFFF'))
  const paint = samplePaint({ layers, document: DOCUMENT, screens: [screen] })
  t.deepEqual(paint, [['#FFFFFF', 1]])
})

test('a layer the screen shows is counted where it is seen', t => {
  const layers = [layer('#533AFD', 0, 50)]
  const screen = screenOf(
    layers,
    0,
    solidImage(WIDTH, HEIGHT, '#FFFFFF', [
      { left: 0, top: 0, right: WIDTH, bottom: 50, hex: '#533AFD' }
    ])
  )
  const paint = samplePaint({ layers, document: DOCUMENT, screens: [screen] })
  t.is(shareOf(paint, '#533AFD'), 0.05)
})

test('a layer painted under a wrongly ordered sibling is credited to what the pixels show', t => {
  const layers = [layer('#533AFD', 0, 100), layer('#E6007A', 0, 100)]
  const screen = screenOf(layers, 0, solidImage(WIDTH, HEIGHT, '#533AFD'))
  const paint = samplePaint({ layers, document: DOCUMENT, screens: [screen] })
  t.is(shareOf(paint, '#533AFD'), 0.1)
  t.is(shareOf(paint, '#E6007A'), 0)
})

test('a translucent layer matches the blend it paints', t => {
  const layers = [layer('#000000', 0, 100, { alpha: 0.5 })]
  const screen = screenOf(layers, 0, solidImage(WIDTH, HEIGHT, '#808080'))
  const paint = samplePaint({ layers, document: DOCUMENT, screens: [screen] })
  t.is(shareOf(paint, '#000000'), 0.05)
})

test('an image on top hides what is under it, even when the pixels show its placeholder', t => {
  const layers = [layer('#A68C73', 0, 100), layer(null, 0, 100)]
  const screen = screenOf(layers, 0, solidImage(WIDTH, HEIGHT, '#A68C73'))
  const paint = samplePaint({ layers, document: DOCUMENT, screens: [screen] })
  t.is(shareOf(paint, '#A68C73'), 0)
})

test('a sticky header seen on every screen is still counted once, where the page declares it', t => {
  const layers = [layer('#111111', 0, 20)]
  const header = [{ left: 0, top: 0, right: WIDTH, bottom: 20, hex: '#111111' }]
  const first = screenOf(layers, 0, solidImage(WIDTH, HEIGHT, '#FFFFFF', header))
  const second = {
    ...screenOf([], 100, solidImage(WIDTH, HEIGHT, '#FFFFFF', header)),
    rects: [[0, 0, 0, WIDTH, 20, '#111111', 1, 1]],
    after: [[0, 0, 0, WIDTH, 20, 1]]
  }
  const paint = samplePaint({ layers, document: DOCUMENT, screens: [first, second] })
  t.is(shareOf(paint, '#111111'), 0.02)
})

test('a point a layer moved into or out of between measure and capture casts no vote, the points it covers both times do', t => {
  const layers = [layer('#0EA5E9', 0, 100)]
  const moved = screenOf(layers, 0, solidImage(WIDTH, HEIGHT, '#FFFFFF'))
  moved.after = [[0, 0, 0, WIDTH / 2, 100, 1]]
  t.is(shareOf(samplePaint({ layers, document: DOCUMENT, screens: [moved] }), '#0EA5E9'), 0)
  const away = screenOf(layers, 0, solidImage(WIDTH, HEIGHT, '#FFFFFF'))
  away.after = [[0, 0, 200, WIDTH, 300, 1]]
  t.is(shareOf(samplePaint({ layers, document: DOCUMENT, screens: [away] }), '#0EA5E9'), 0.1)
})

test('a masked box that moves between measure and capture casts no vote anywhere, since its reveal is still under way', t => {
  const layers = [layer('#0EA5E9', 0, 100, MASKED)]
  const image = solidImage(WIDTH, HEIGHT, '#FFFFFF')
  const screenAt = after =>
    maskedScreen({ scrollY: 0, image, rects: [[0, 0, 0, WIDTH, 100, '#0EA5E9', 1, 1, 1]], after })
  t.is(
    shareOf(
      sampleScreens({
        layers,
        document: DOCUMENT,
        screens: [screenAt([[0, 0, -20, WIDTH, 80, 1, 0.8]])]
      }).paint,
      '#0EA5E9'
    ),
    0.1
  )
  t.is(
    shareOf(
      sampleScreens({
        layers,
        document: DOCUMENT,
        screens: [screenAt([[0, 0, 0, WIDTH, 100, 1, 1]])]
      }).paint,
      '#0EA5E9'
    ),
    0
  )
})

test('a paintless wrapper seen only after the capture does not stop the points it covers from voting', t => {
  const layers = [layer(null, 0, 100, { root: true }), layer('#0EA5E9', 0, 100)]
  const screen = screenOf(layers, 0, solidImage(WIDTH, HEIGHT, '#FFFFFF'))
  t.is(shareOf(samplePaint({ layers, document: DOCUMENT, screens: [screen] }), '#0EA5E9'), 0)
})

test('the margin a clip removes is not taken for movement after the capture', t => {
  const layers = [
    layer('#533AFD', 0, 200),
    layer('#0EA5E9', 0, 100, { clipped: [0, 0, WIDTH / 2, 0] })
  ]
  const screen = screenOf(
    layers,
    0,
    solidImage(WIDTH, HEIGHT, '#FFFFFF', [
      { left: 0, top: 0, right: WIDTH / 2, bottom: 100, hex: '#0EA5E9' }
    ])
  )
  t.is(shareOf(samplePaint({ layers, document: DOCUMENT, screens: [screen] }), '#533AFD'), 0)
})

test('a match that needs an image to be see-through casts no vote', t => {
  const layers = [
    layer('#0000FF', 0, 100),
    layer(null, 0, 100),
    layer('#FF0000', 0, 100, { alpha: 0.5 }),
    layer('#00FF00', 0, 100, { alpha: 0.5 })
  ]
  const screen = screenOf(layers, 0, solidImage(WIDTH, HEIGHT, '#800080'))
  t.is(shareOf(samplePaint({ layers, document: DOCUMENT, screens: [screen] }), '#00FF00'), 0.05)
})

test('a box over an image is checked against the pixels, and refuted where they do not show it', t => {
  const layers = [
    layer('#0000FF', 0, 100),
    layer(null, 0, 100),
    layer('#FFFF00', 0, 100, { alpha: 0.998 }),
    layer('#00FF00', 0, 100, { alpha: 0.5 })
  ]
  const screen = screenOf(layers, 0, solidImage(WIDTH, HEIGHT, '#FFFF00'))
  t.is(shareOf(samplePaint({ layers, document: DOCUMENT, screens: [screen] }), '#00FF00'), 0)
})

test('an image faded out to nothing hides nothing from the check', t => {
  const layers = [
    layer('#0000FF', 0, 100),
    layer(null, 0, 100, { alpha: 0 }),
    layer('#00FF00', 0, 100, { alpha: 0.5 })
  ]
  const seen = screenOf(layers, 0, solidImage(WIDTH, HEIGHT, '#008080'))
  const refuted = screenOf(layers, 0, solidImage(WIDTH, HEIGHT, '#0000FF'))
  t.is(
    shareOf(samplePaint({ layers, document: DOCUMENT, screens: [seen, refuted] }), '#00FF00'),
    0.025
  )
})

test('a box whose background is cleared when its screen is taken casts no vote there', t => {
  const layers = [layer('#0000FF', 0, 100), layer('#00FF00', 0, 100)]
  const refuted = screenOf(layers, 0, solidImage(WIDTH, HEIGHT, '#0000FF'))
  const cleared = screenOf(layers, 0, solidImage(WIDTH, HEIGHT, '#0000FF'))
  cleared.rects[1][5] = null
  t.is(
    shareOf(samplePaint({ layers, document: DOCUMENT, screens: [refuted, cleared] }), '#00FF00'),
    0
  )
})

test('thousands of faint overlapping layers are judged in linear time per point', t => {
  assertLinear(t, scale => {
    const layers = [
      layer('#0000FF', 0, 100),
      ...Array.from({ length: 1000 * scale }, () => layer('#FF000003', 0, 100, { alpha: 0.01 }))
    ]
    const screen = screenOf(layers, 0, solidImage(WIDTH, HEIGHT, '#00FF00'))
    return () => samplePaint({ layers, document: DOCUMENT, screens: [screen] })
  })
})

test('a screen whose positions could not be checked after its capture casts no vote', t => {
  const layers = [layer('#0EA5E9', 0, 100)]
  const screen = screenOf(layers, 0, solidImage(WIDTH, HEIGHT, '#FFFFFF'), { after: undefined })
  t.is(shareOf(samplePaint({ layers, document: DOCUMENT, screens: [screen] }), '#0EA5E9'), 0.1)
})

test('a layer is judged by the paint it has when the screen is captured, and reported at its declared one', t => {
  const pulsing = [layer('#C4B5FD', 0, 100, { live: { hex: '#8549EF', alpha: 1 } })]
  const shown = samplePaint({
    layers: pulsing,
    document: DOCUMENT,
    screens: [screenOf(pulsing, 0, solidImage(WIDTH, HEIGHT, '#8549EF'))]
  })
  t.is(shareOf(shown, '#C4B5FD'), 0.1)
  const recolored = samplePaint({
    layers: pulsing,
    document: DOCUMENT,
    screens: [screenOf(pulsing, 0, solidImage(WIDTH, HEIGHT, '#FFFFFF'))]
  })
  t.is(shareOf(recolored, '#C4B5FD'), 0)
})

test('a layer whose opacity is on its way somewhere else casts no vote', t => {
  const fading = [layer('#E6007A', 0, 100, { live: { hex: '#E6007A', alpha: 0.01 } })]
  const paint = samplePaint({
    layers: fading,
    document: DOCUMENT,
    screens: [screenOf(fading, 0, solidImage(WIDTH, HEIGHT, '#FFFFFF'))]
  })
  t.is(shareOf(paint, '#E6007A'), 0.1)
})

test('a text glyph that matches no layer judges nothing, so the declared paint stands', t => {
  const layers = [layer('#F6F9FC')]
  const screen = screenOf(layers, 0, solidImage(WIDTH, HEIGHT, '#111111'))
  const paint = samplePaint({ layers, document: DOCUMENT, screens: [screen] })
  t.deepEqual(paint, [['#F6F9FC', 1]])
})

test('a translucent veil is composited when matching but never counted', t => {
  const layers = [layer('#FFFFFF', 0, 100), layer('#000000', 0, 100, { alpha: 0.5, veil: true })]
  const screen = screenOf(layers, 0, solidImage(WIDTH, HEIGHT, '#808080'))
  const paint = samplePaint({ layers, document: DOCUMENT, screens: [screen] })
  t.is(shareOf(paint, '#000000'), 0)
  t.is(shareOf(paint, '#FFFFFF'), 1)
})

test('columns past the screen width are read from the model', t => {
  const wide = { ...DOCUMENT, width: WIDTH * 2 }
  const layers = [{ left: WIDTH, top: 0, right: WIDTH * 2, bottom: 100, hex: '#22C55E', alpha: 1 }]
  const screen = screenOf([], 0, solidImage(WIDTH, HEIGHT, '#FFFFFF'))
  const paint = samplePaint({ layers, document: wide, screens: [screen] })
  t.is(shareOf(paint, '#22C55E'), 0.05)
})

test('a layer hidden under a faint tint is judged by the closest stack the pixels show', t => {
  const layers = [layer('#E6007A')]
  const screen = screenOf(layers, 0, solidImage(WIDTH, HEIGHT, '#FEF5F9'))
  const paint = samplePaint({ layers, document: DOCUMENT, screens: [screen] })
  t.deepEqual(paint, [['#FFFFFF', 1]])
})

test('a layer partly covered by something the DOM does not know counts for the share the pixels show', t => {
  const layers = [layer('#533AFD', 0, 100)]
  const image = solidImage(WIDTH, HEIGHT, '#533AFD', [
    { left: 0, top: 0, right: WIDTH / 2, bottom: HEIGHT, hex: '#FFFFFF' }
  ])
  const paint = samplePaint({
    layers,
    document: { ...DOCUMENT, height: HEIGHT },
    screens: [screenOf(layers, 0, image)]
  })
  t.deepEqual(paint, [
    ['#533AFD', 0.5],
    ['#FFFFFF', 0.5]
  ])
})

test('a layer seen at too few points is left as declared', t => {
  const layers = [{ left: 0, top: 0, right: 10, bottom: 10, hex: '#E6007A', alpha: 1 }]
  const screen = screenOf(layers, 0, solidImage(WIDTH, HEIGHT, '#FFFFFF'))
  t.true(
    shareOf(
      samplePaint({ layers, document: { ...DOCUMENT, height: HEIGHT }, screens: [screen] }),
      '#E6007A'
    ) > 0
  )
})

test('points past the screen width are not judged by the edge of the screenshot', t => {
  const wide = { ...DOCUMENT, width: WIDTH * 2, height: HEIGHT }
  const layers = [
    { left: WIDTH, top: 0, right: WIDTH * 2, bottom: HEIGHT, hex: '#22C55E', alpha: 1 }
  ]
  const screen = screenOf([], 0, solidImage(WIDTH, HEIGHT, '#FFFFFF'))
  screen.rects = [[0, WIDTH, 0, WIDTH * 2, HEIGHT, '#22C55E', 1, 1]]
  screen.after = [[0, WIDTH, 0, WIDTH * 2, HEIGHT, 1]]
  t.is(shareOf(samplePaint({ layers, document: wide, screens: [screen] }), '#22C55E'), 0.5)
})

const FADED = { dormant: true, faded: 0 }
const fadedShare = (live, image = '#FFFFFF') => {
  const layers = [layer('#7C3AED', 0, 100, { ...FADED, live: { hex: '#7C3AED', ...live } })]
  return shareOf(
    samplePaint({
      layers,
      document: DOCUMENT,
      screens: [screenOf(layers, 0, solidImage(WIDTH, HEIGHT, image))]
    }),
    '#7C3AED'
  )
}

test('a layer faded out when the page was read counts once a screen reveals it', t => {
  t.is(fadedShare({ alpha: 1 }, '#7C3AED'), 0.1)
  t.is(fadedShare({ alpha: 0.2, end: 1 }), 0.1)
  t.is(fadedShare({ alpha: 0, end: 1 }), 0.1)
  t.is(fadedShare({ alpha: 0.2, end: 0.2 }), 0.1)
})

test('a layer faded out when the page was read never counts unless a screen reveals it', t => {
  t.is(fadedShare({ alpha: 0, end: 0 }), 0)
  const steady = [
    layer('#7C3AED', 0, 100, {
      dormant: true,
      faded: 0.03,
      live: { hex: '#7C3AED', alpha: 0.03, end: 0.03 }
    })
  ]
  t.is(
    shareOf(
      samplePaint({
        layers: steady,
        document: DOCUMENT,
        screens: [screenOf(steady, 0, solidImage(WIDTH, HEIGHT, '#FFFFFF'))]
      }),
      '#7C3AED'
    ),
    0
  )
  t.is(
    shareOf(
      samplePaint({ layers: [layer('#7C3AED', 0, 100, FADED)], document: DOCUMENT }),
      '#7C3AED'
    ),
    0
  )
  t.is(fadedShare({ alpha: 1 }), 0)
})

test('a layer faded out when the page was read counts when it has started to show by the end of its capture', t => {
  const layers = [
    layer('#7C3AED', 0, 100, { ...FADED, live: { hex: '#7C3AED', alpha: 0, end: 0 } })
  ]
  const screen = screenOf(layers, 0, solidImage(WIDTH, HEIGHT, '#FFFFFF'))
  t.is(shareOf(samplePaint({ layers, document: DOCUMENT, screens: [screen] }), '#7C3AED'), 0)
  screen.after = [[0, 0, 0, WIDTH, 100, 0.2]]
  t.is(shareOf(samplePaint({ layers, document: DOCUMENT, screens: [screen] }), '#7C3AED'), 0.1)
})

test('a layer faded out when the page was read counts when it shows by the end of the extraction, after a delay', t => {
  const layers = [
    layer('#7C3AED', 0, 100, { ...FADED, live: { hex: '#7C3AED', alpha: 0, end: 0 } })
  ]
  const screen = screenOf(layers, 0, solidImage(WIDTH, HEIGHT, '#FFFFFF'))
  t.is(
    shareOf(
      samplePaint({
        layers,
        document: DOCUMENT,
        screens: [screen],
        late: [[0, 0, 0, WIDTH, 100, 0]]
      }),
      '#7C3AED'
    ),
    0
  )
  t.is(
    shareOf(
      samplePaint({
        layers,
        document: DOCUMENT,
        screens: [screen],
        late: [[0, 0, 0, WIDTH, 100, 1]]
      }),
      '#7C3AED'
    ),
    0.1
  )
})

test('a layer that rises from a low opacity counts at the opacity it reaches', t => {
  const rising = [
    layer('#7C3AED', 0, 100, { alpha: 0.2, live: { hex: '#7C3AED', alpha: 0.4, end: 1 } })
  ]
  t.is(
    shareOf(
      samplePaint({
        layers: rising,
        document: DOCUMENT,
        screens: [screenOf(rising, 0, solidImage(WIDTH, HEIGHT, '#FFFFFF'))]
      }),
      '#7C3AED'
    ),
    0.1
  )
  const settled = [
    layer('#7C3AED', 0, 100, { alpha: 0.2, live: { hex: '#7C3AED', alpha: 1, end: 1 } })
  ]
  t.is(
    shareOf(
      samplePaint({
        layers: settled,
        document: DOCUMENT,
        screens: [screenOf(settled, 0, solidImage(WIDTH, HEIGHT, '#FFFFFF'))]
      }),
      '#7C3AED'
    ),
    0
  )
})

test('a faded layer no screen reached counts when every faded layer of its kind the screens reached was revealed', t => {
  const below = { ...FADED, kind: 'SECTION.panel' }
  const layers = [layer('#7C3AED', 0, 100, below), layer('#059669', 900, 1000, below)]
  const revealedScreen = screenOf(layers, 0, solidImage(WIDTH, HEIGHT, '#7C3AED'))
  t.is(
    shareOf(samplePaint({ layers, document: DOCUMENT, screens: [revealedScreen] }), '#059669'),
    0.1
  )
  const otherKind = [layers[0], layer('#059669', 900, 1000, { ...FADED, kind: 'DIV.menu' })]
  t.is(
    shareOf(
      samplePaint({
        layers: otherKind,
        document: DOCUMENT,
        screens: [screenOf(otherKind, 0, solidImage(WIDTH, HEIGHT, '#7C3AED'))]
      }),
      '#059669'
    ),
    0
  )
  const mixed = [...layers, layer('#E11D48', 100, 200, below)]
  const mixedScreen = screenOf(mixed, 0, solidImage(WIDTH, HEIGHT, '#7C3AED'))
  mixedScreen.rects = [mixedScreen.rects[0], [2, 0, 100, WIDTH, 200, '#E11D48', 0, 0]]
  mixedScreen.after = mixedScreen.rects.map(rect => [...rect.slice(0, 5), rect[6]])
  t.is(
    shareOf(samplePaint({ layers: mixed, document: DOCUMENT, screens: [mixedScreen] }), '#059669'),
    0
  )
})

test('a layer under a running animation when its screen is measured casts no vote', t => {
  const layers = [layer('#0EA5E9', 0, 100)]
  const screen = screenOf(layers, 0, solidImage(WIDTH, HEIGHT, '#FFFFFF'), { unsettled: [0] })
  t.is(shareOf(samplePaint({ layers, document: DOCUMENT, screens: [screen] }), '#0EA5E9'), 0.1)
})

const faded = (top, bottom, extra = {}) =>
  layer('#7C3AED', top, bottom, {
    dormant: true,
    faded: 0,
    kind: 'SECTION',
    live: { alpha: 0, end: 0 },
    ...extra
  })
const blank = solidImage(WIDTH, HEIGHT, '#FFFFFF')

test('the late check waits for a faded box our scrolling brought into view that has not shown yet', t => {
  const layers = [faded(150, 250)]
  t.true(
    awaitsReveal({ layers, screens: [screenOf(layers, 0, blank), screenOf(layers, 100, blank)] })
  )
})

test('the late check does not wait for a faded box already on the first screen, such as a closed menu', t => {
  const layers = [faded(10, 60)]
  t.false(
    awaitsReveal({ layers, screens: [screenOf(layers, 0, blank), screenOf(layers, 100, blank)] })
  )
})

test('the late check does not wait for a faded box that has shown, or one no screen reached', t => {
  const shown = [faded(150, 250, { live: { alpha: 1, end: 1 } })]
  t.false(
    awaitsReveal({
      layers: shown,
      screens: [screenOf(shown, 0, blank), screenOf(shown, 100, blank)]
    })
  )
  const unreached = [faded(900, 1000)]
  t.false(
    awaitsReveal({
      layers: unreached,
      screens: [screenOf(unreached, 0, blank), screenOf(unreached, 100, blank)]
    })
  )
})

test('the late check waits for a faded box floating over the page only when it tiles with its siblings or one of its kind revealed', t => {
  const floating = { floating: true, kind: 'DIV:10:floating' }
  const screensOf = layers => [screenOf(layers, 0, blank), screenOf(layers, 100, blank)]
  const lone = [faded(150, 250, floating)]
  t.false(awaitsReveal({ layers: lone, screens: screensOf(lone) }))
  const tiled = [faded(150, 250, { ...floating, tiled: true })]
  t.true(awaitsReveal({ layers: tiled, screens: screensOf(tiled) }))
  const otherKindRevealed = [
    faded(150, 250, floating),
    faded(120, 200, { live: { alpha: 1, end: 1 } })
  ]
  t.false(awaitsReveal({ layers: otherKindRevealed, screens: screensOf(otherKindRevealed) }))
  const sameKindRevealed = [
    faded(150, 250, floating),
    faded(120, 200, { ...floating, live: { alpha: 1, end: 1 } })
  ]
  t.true(awaitsReveal({ layers: sameKindRevealed, screens: screensOf(sameKindRevealed) }))
})

test('the late check does not wait for a faded box pinned to the viewport', t => {
  const layers = [faded(150, 250)]
  const pinned = rows =>
    rows.map(([index, left, , right, , ...rest]) => [index, left, 50, right, 150, ...rest])
  const screens = [screenOf(layers, 100, blank), screenOf(layers, 150, blank)].map(screen => ({
    ...screen,
    rects: pinned(screen.rects)
  }))
  t.false(awaitsReveal({ layers, screens }))
})

test('a faded box with no background takes no part in the paint', t => {
  const layers = [
    layer('#533AFD', 0, 50),
    layer(null, 0, 100, {
      root: true,
      dormant: true,
      faded: 0,
      kind: 'DIV:10',
      live: { alpha: 1, end: 1 }
    })
  ]
  const image = solidImage(WIDTH, HEIGHT, '#FFFFFF', [
    { left: 0, top: 0, right: WIDTH, bottom: 50, hex: '#533AFD' }
  ])
  t.is(
    shareOf(
      samplePaint({ layers, document: DOCUMENT, screens: [screenOf(layers, 0, image)] }),
      '#533AFD'
    ),
    0.05
  )
})

test('the late check does not wait for a faded line of text in the flow, such as a form error', t => {
  const layers = [faded(150, 170)]
  t.false(
    awaitsReveal({ layers, screens: [screenOf(layers, 0, blank), screenOf(layers, 100, blank)] })
  )
})

test('rows below a screen are not judged by the bottom edge of its screenshot', t => {
  const page = { ...DOCUMENT, height: 200 }
  const layers = [layer('#22C55E', 50, 200)]
  const image = solidImage(WIDTH, HEIGHT, '#FFFFFF', [
    { left: 0, top: 50, right: WIDTH, bottom: HEIGHT - 1, hex: '#22C55E' }
  ])
  const paint = samplePaint({ layers, document: page, screens: [screenOf(layers, 0, image)] })
  t.is(shareOf(paint, '#22C55E'), 0.75)
})

test('only page roots are reported as revealed roots', t => {
  const { revealedRoots } = sampleScreens({ layers: [layer('#E6007A')], document: DOCUMENT })
  t.deepEqual(revealedRoots, [])
})

test('paint with the same share is listed by hex', t => {
  const paint = samplePaint({
    layers: [layer('#22C55E', 0, 500), layer('#111111', 500, 1000)],
    document: DOCUMENT
  })
  t.deepEqual(paint, [
    ['#111111', 0.5],
    ['#22C55E', 0.5]
  ])
})

const MASKED = { dormant: true, root: true, masked: true, kind: 'masked:DIV:10' }

const maskedScreen = ({ scrollY, image, rects, after = [] }) => ({
  scrollY,
  width: WIDTH,
  height: HEIGHT,
  scale: 1,
  image,
  rects,
  after
})

test('a masked box counts once a screen shows most of it, and is painted where it was seen', t => {
  const page = { ...DOCUMENT, height: 200 }
  const layers = [layer('#0EA5E9', 0, 100, { ...MASKED, left: 300, right: 400 })]
  const image = solidImage(WIDTH, HEIGHT, '#0EA5E9')
  const shown = [0, 0, 0, WIDTH, HEIGHT, '#0EA5E9', 1, 1, 1]
  const { paint, revealedRoots, unmaskedRoots } = sampleScreens({
    layers,
    document: page,
    screens: [
      maskedScreen({ scrollY: 0, image, rects: [shown], after: [[0, 0, 0, WIDTH, HEIGHT, 1, 1]] })
    ]
  })
  t.is(shareOf(paint, '#0EA5E9'), 0.5)
  t.deepEqual(revealedRoots, [0])
  t.deepEqual(unmaskedRoots, [0])
})

test('a masked box no screen shows the most of never counts, whatever its opacity', t => {
  const layers = [layer('#0EA5E9', 0, 100, MASKED)]
  const image = solidImage(WIDTH, HEIGHT, '#FFFFFF', [
    { left: 0, top: 0, right: WIDTH, bottom: 40, hex: '#0EA5E9' }
  ])
  const { paint, revealedRoots } = sampleScreens({
    layers,
    document: DOCUMENT,
    screens: [
      maskedScreen({
        scrollY: 0,
        image,
        rects: [[0, 0, 0, WIDTH, 40, '#0EA5E9', 1, 1, 0.4]],
        after: [[0, 0, 0, WIDTH, 40, 1, 0.4]]
      })
    ],
    late: [[0, 0, 0, 0, 0, 1, 0]]
  })
  t.is(shareOf(paint, '#0EA5E9'), 0)
  t.deepEqual(revealedRoots, [])
})

test('a masked box shown only by the late read is placed where the page was scrolled then', t => {
  const page = { ...DOCUMENT, height: 400 }
  const layers = [layer('#0EA5E9', 0, 100, MASKED)]
  const { paint, unmaskedRoots } = sampleScreens({
    layers,
    document: page,
    late: [[0, 0, 0, WIDTH, 100, 1, 1]],
    lateScrollY: 300
  })
  t.deepEqual(unmaskedRoots, [0])
  t.is(shareOf(paint, '#0EA5E9'), 0.25)
  const stack = sampleScreens({
    layers: [layer('#111111', 300, 400), ...layers],
    document: page,
    late: [[1, 0, 0, WIDTH, 100, 1, 1]],
    lateScrollY: 300
  }).paint
  t.is(shareOf(stack, '#111111'), 0)
})

test('a masked box still moving inside its clip is painted where it was last seen, not where it first showed in full', t => {
  const page = { ...DOCUMENT, height: 400 }
  const { paint } = sampleScreens({
    layers: [layer('#111111', 300, 400), layer('#0EA5E9', 0, 100, MASKED)],
    document: page,
    late: [
      [1, 0, -300, WIDTH, -200, 1, 1],
      [1, 0, 0, WIDTH, 100, 1, 0.998]
    ],
    lateScrollY: 300
  })
  t.is(shareOf(paint, '#111111'), 0)
  t.is(shareOf(paint, '#0EA5E9'), 0.25)
})

test('a masked box no screen reached counts like its kind only past the last screen', t => {
  const page = { ...DOCUMENT, height: 400 }
  const half = WIDTH / 2
  const image = solidImage(WIDTH, HEIGHT, '#FFFFFF', [
    { left: 0, top: 0, right: half, bottom: HEIGHT, hex: '#0EA5E9' }
  ])
  const layers = [
    layer('#0EA5E9', 0, 100, { ...MASKED, right: half }),
    layer('#22C55E', 0, 100, { ...MASKED, left: half, right: WIDTH }),
    layer('#E11D48', 300, 400, { ...MASKED, right: half })
  ]
  const { paint } = sampleScreens({
    layers,
    document: page,
    screens: [
      maskedScreen({
        scrollY: 0,
        image,
        rects: [[0, 0, 0, half, HEIGHT, '#0EA5E9', 1, 1, 1]],
        after: [[0, 0, 0, half, HEIGHT, 1, 1]]
      })
    ]
  })
  t.is(shareOf(paint, '#22C55E'), 0)
  t.true(shareOf(paint, '#E11D48') > 0)
})

test('a masked box takes its kind from masked boxes only, never from a faded one', t => {
  const page = { ...DOCUMENT, height: 400 }
  const image = solidImage(WIDTH, HEIGHT, '#0EA5E9')
  const layers = [
    layer('#0EA5E9', 0, 100, { dormant: true, root: true, kind: 'DIV:10' }),
    layer('#E11D48', 300, 400, { ...MASKED, kind: 'masked:DIV:10' })
  ]
  const { paint } = sampleScreens({
    layers,
    document: page,
    screens: [
      maskedScreen({
        scrollY: 0,
        image,
        rects: [[0, 0, 0, WIDTH, HEIGHT, '#0EA5E9', 1, 1]],
        after: [[0, 0, 0, WIDTH, HEIGHT, 1]]
      })
    ]
  })
  t.true(shareOf(paint, '#0EA5E9') > 0)
  t.is(shareOf(paint, '#E11D48'), 0)
})

const LOOPING_GROUP = -1

const hiddenRect = (index, share, end = []) => [index, 0, 0, 0, 0, '#0EA5E9', 1, 1, share, ...end]
const trackedRect = (index, share, group = 1, travel = 0, x = 0) => [
  index,
  0,
  0,
  0,
  0,
  1,
  share,
  group,
  travel,
  x,
  0
]

const lastScreenWith = ({ rects = [], motions = [], after = [] }) => [
  {
    scrollY: 0,
    width: WIDTH,
    height: HEIGHT,
    rects: [],
    after: [],
    frameAt: -2000,
    afterAt: -1500
  },
  {
    scrollY: 300,
    width: WIDTH,
    height: HEIGHT,
    rects,
    motions,
    after,
    frameAt: -1000,
    afterAt: -500
  }
]
const pollsOf = (...reads) =>
  reads.map((tracked, position) => ({ tracked, at: position * 100, trackedAt: position * 100 }))
const ALONE = [0, 1].map(() => ({ ...MASKED, movesAlone: true }))

test('the late read keeps waiting while a hidden masked box shows more of itself, and stops once it lands', t => {
  const screens = lastScreenWith({ rects: [hiddenRect(0, 0)], after: [trackedRect(0, 0.1)] })
  t.true(awaitsMotion({ layers: ALONE, screens, polls: pollsOf([trackedRect(0, 0.1)]) }))
  t.true(
    awaitsMotion({
      layers: ALONE,
      screens,
      polls: pollsOf([trackedRect(0, 0.1)], [trackedRect(0, 0.6)])
    })
  )
  t.false(
    awaitsMotion({
      screens,
      polls: pollsOf([trackedRect(0, 0.1)], [trackedRect(0, 1)], [trackedRect(0, 1)])
    })
  )
})

test('the first late read is compared with the screen read, not with the read taken just before it', t => {
  const screens = lastScreenWith({ rects: [hiddenRect(0, 0.2)], after: [trackedRect(0, 0.2)] })
  t.false(awaitsMotion({ layers: ALONE, screens, polls: pollsOf([trackedRect(0, 0.2)]) }))
  const moving = lastScreenWith({ rects: [hiddenRect(0, 0)], after: [trackedRect(0, 0.2)] })
  t.true(awaitsMotion({ layers: ALONE, screens: moving, polls: pollsOf([trackedRect(0, 0.2)]) }))
})

test('the late read follows a box an earlier screen left mid-move', t => {
  const screens = [
    {
      scrollY: 0,
      width: WIDTH,
      height: HEIGHT,
      rects: [hiddenRect(0, 0)],
      after: [trackedRect(0, 0.1)]
    },
    { scrollY: 300, width: WIDTH, height: HEIGHT, rects: [], after: [] }
  ]
  t.true(awaitsMotion({ layers: ALONE, screens, polls: pollsOf([trackedRect(0, 0.4)]) }))
})

test('the late read does not wait for a box a shared track moves, such as a ticker slide', t => {
  const screens = lastScreenWith({ rects: [hiddenRect(0, 0)], after: [trackedRect(0, 0.1)] })
  const shared = [{ ...MASKED, movesAlone: false }]
  t.false(awaitsMotion({ layers: shared, screens, polls: pollsOf([trackedRect(0, 0.3)]) }))
  t.true(awaitsMotion({ layers: ALONE, screens, polls: pollsOf([trackedRect(0, 0.3)]) }))
})

test('the late read does not wait for a box already landed by the end of its animation', t => {
  const screens = lastScreenWith({
    rects: [hiddenRect(0, 0, [0, 0, WIDTH, 100, 1])],
    after: [trackedRect(0, 0.1)]
  })
  t.false(awaitsMotion({ layers: ALONE, screens, polls: pollsOf([trackedRect(0, 0.3)]) }))
})

test('the late read does not wait for a box under a clip where something else moved out, or one a looping animation moves', t => {
  const carousel = lastScreenWith({
    rects: [hiddenRect(0, 0), hiddenRect(1, 1)],
    after: [trackedRect(0, 0), trackedRect(1, 1)]
  })
  t.false(
    awaitsMotion({
      layers: ALONE,
      screens: carousel,
      polls: pollsOf([trackedRect(0, 0.5), trackedRect(1, 0.5)])
    })
  )
  const looping = lastScreenWith({ rects: [hiddenRect(0, 0)], after: [] })
  t.false(
    awaitsMotion({
      layers: ALONE,
      screens: looping,
      polls: pollsOf([trackedRect(0, 0.4, LOOPING_GROUP)])
    })
  )
})

test('a masked box counts once the end of its running animation shows most of it, painted where it ends', t => {
  const page = { ...DOCUMENT, height: 200 }
  const layers = [layer('#0EA5E9', 0, 100, { ...MASKED, left: 300, right: 400 })]
  const image = solidImage(WIDTH, HEIGHT, '#FFFFFF')
  const { paint, unmaskedRoots } = sampleScreens({
    layers,
    document: page,
    screens: [maskedScreen({ scrollY: 0, image, rects: [hiddenRect(0, 0, [0, 0, WIDTH, 100, 1])] })]
  })
  t.deepEqual(unmaskedRoots, [0])
  t.is(shareOf(paint, '#0EA5E9'), 0.5)
})

test('the late check waits for a masked block moved out alone as the only content of its clip, not for a collapsed or shared one', t => {
  const screensWith = hidden =>
    [0, 100, 300].map(scrollY => ({
      scrollY,
      width: WIDTH,
      height: HEIGHT,
      rects: scrollY === 300 ? [hidden] : []
    }))
  const screens = screensWith(hiddenRect(0, 0))
  const faded = { dormant: true, root: true, kind: 'DIV:10' }
  t.true(
    awaitsReveal({
      layers: [layer('#0EA5E9', 300, 600, faded)],
      screens: screensWith([0, 0, 0, WIDTH, HEIGHT, '#0EA5E9', 0, 0])
    })
  )
  t.true(
    awaitsReveal({
      layers: [layer('#0EA5E9', 300, 600, { ...MASKED, movesAlone: true, soleInClip: true })],
      screens
    })
  )
  t.false(awaitsReveal({ layers: [layer('#0EA5E9', 300, 600, MASKED)], screens }))
  t.true(
    awaitsReveal({ layers: [layer('#0EA5E9', 300, 600, { ...MASKED, wiped: true })], screens })
  )
  t.false(
    awaitsReveal({
      layers: [layer('#0EA5E9', 300, 600, { ...MASKED, movesAlone: true, soleInClip: false })],
      screens
    })
  )
  t.false(
    awaitsReveal({
      layers: [
        layer('#0EA5E9', 300, 600, {
          ...MASKED,
          movesAlone: true,
          soleInClip: true,
          floating: true
        })
      ],
      screens
    })
  )
})

test('a masked box partly shown and never revealed counts where it peeks, and its root is read as it shows', t => {
  const peek = { left: 0, top: 0, right: WIDTH, bottom: 20 }
  const layers = [layer('#0EA5E9', 0, 100, { ...MASKED, peek })]
  const { paint, revealedRoots, unmaskedRoots } = sampleScreens({ layers, document: DOCUMENT })
  t.is(shareOf(paint, '#0EA5E9'), 0.02)
  t.deepEqual(revealedRoots, [0])
  t.deepEqual(unmaskedRoots, [])
})

test('the late read follows a box still outside its clip while it closes in, and stops once it holds still', t => {
  const screens = lastScreenWith({ rects: [hiddenRect(0, 0)], motions: [[0, 900, 0, 0]] })
  t.true(awaitsMotion({ layers: ALONE, screens, polls: pollsOf([trackedRect(0, 0, 1, 400)]) }))
  t.false(awaitsMotion({ layers: ALONE, screens, polls: pollsOf([trackedRect(0, 0, 1, 900)]) }))
  t.false(
    awaitsMotion({
      layers: ALONE,
      screens,
      polls: pollsOf([trackedRect(0, 0, 1, 400)], [trackedRect(0, 0, 1, 400)])
    })
  )
  t.false(
    awaitsMotion({
      layers: [{ ...MASKED, movesAlone: false }],
      screens,
      polls: pollsOf([trackedRect(0, 0, 1, 400)])
    })
  )
})

test('the late read follows a box wiped in by its own clip path while it shows more of itself', t => {
  const screens = lastScreenWith({ rects: [hiddenRect(0, 0)] })
  const polls = pollsOf([trackedRect(0, 0.3)])
  t.true(awaitsMotion({ layers: [{ ...MASKED, wiped: true }], screens, polls }))
  t.false(awaitsMotion({ layers: [MASKED], screens, polls }))
})

test('the late check waits for a box that moves by itself and is parked away from its clip', t => {
  const screens = [0, 100, 300].map(scrollY => ({
    scrollY,
    width: WIDTH,
    height: HEIGHT,
    rects: scrollY === 300 ? [hiddenRect(0, 0)] : []
  }))
  const parked = parked =>
    awaitsReveal({
      layers: [layer('#0EA5E9', 300, 600, { ...MASKED, movesAlone: true, parked })],
      screens
    })
  t.true(parked(true))
  t.false(parked(false))
})

const timedPolls = (...reads) => reads.map(([at, tracked]) => ({ at, trackedAt: at, tracked }))
const movedRect = (index, left, travel = 0, group = 1) => [
  index,
  left,
  0,
  left + 100,
  100,
  1,
  1,
  group,
  travel,
  left,
  0
]

test('the late read stops following a box that will not show in full before the follow ends', t => {
  const screens = lastScreenWith({ rects: [hiddenRect(0, 0)], motions: [[0, 900, 0, 0]] })
  const fast = timedPolls(
    [0, [trackedRect(0, 0, 1, 1100, 0)]],
    [100, [trackedRect(0, 0, 1, 800, 300)]],
    [200, [trackedRect(0, 0, 1, 500, 600)]]
  )
  const slow = timedPolls(
    [0, [trackedRect(0, 0, 1, 808, 0)]],
    [100, [trackedRect(0, 0, 1, 800, 8)]],
    [200, [trackedRect(0, 0, 1, 796, 12)]]
  )
  t.true(awaitsMotion({ layers: ALONE, screens, polls: fast, deadline: 2500 }))
  t.false(awaitsMotion({ layers: ALONE, screens, polls: slow, deadline: 2500 }))
  t.true(awaitsMotion({ layers: ALONE, screens, polls: slow, deadline: Infinity }))
})

test('the late read follows a box settling inside its clip while it slows down, not one moving at a steady pace or holding still', t => {
  const screens = lastScreenWith({ rects: [hiddenRect(0, 0)] })
  const settling = timedPolls(
    [0, [movedRect(0, 0)]],
    [100, [movedRect(0, 60)]],
    [200, [movedRect(0, 90)]]
  )
  const steady = timedPolls(
    [0, [movedRect(0, 0)]],
    [100, [movedRect(0, 30)]],
    [200, [movedRect(0, 60)]],
    [300, [movedRect(0, 90)]]
  )
  const still = timedPolls([0, [movedRect(0, 0)]], [100, [movedRect(0, 1)]])
  t.true(awaitsMotion({ layers: ALONE, screens, polls: settling }))
  t.false(awaitsMotion({ layers: ALONE, screens, polls: steady }))
  t.false(awaitsMotion({ layers: ALONE, screens, polls: still }))
})

const peerPolls = (...reads) =>
  reads.map(([at, tracked, peers]) => ({ at, trackedAt: at, tracked, peers }))

test('the late read follows a box in step with a box leaving the same clip for one second at most, as a ticker strip or a swap is, and no time limit applies to a box under another clip', t => {
  const screens = lastScreenWith({ rects: [hiddenRect(0, 0)] })
  const pollsIn = (group, start) =>
    peerPolls(
      [start, [trackedRect(0, 0.05, 1, 315, 915)], [[5, 0.95, group, 35, 0]]],
      [900, [trackedRect(0, 0.1, 1, 300, 900)], [[5, 0.9, group, 20, 0]]],
      [1000, [trackedRect(0, 0.15, 1, 285, 885)], [[5, 0.85, group, 5, 0]]]
    )
  t.true(awaitsMotion({ layers: ALONE, screens, polls: pollsIn(1, 800), deadline: 4000 }))
  t.false(awaitsMotion({ layers: ALONE, screens, polls: pollsIn(1, 0), deadline: 4000 }))
  t.true(awaitsMotion({ layers: ALONE, screens, polls: pollsIn(2, 0), deadline: 4000 }))
})

test('the late read keeps following a reveal that shares its clip with a ticker but moves at its own pace', t => {
  const screens = lastScreenWith({ rects: [hiddenRect(0, 0)] })
  const polls = peerPolls(
    [
      0,
      [trackedRect(0, 0.1, 1, 600, 900)],
      [
        [5, 0.9, 1, 20, 0],
        [6, 1, 1, 400, 0]
      ]
    ],
    [
      100,
      [trackedRect(0, 0.3, 1, 400, 700)],
      [
        [5, 0.85, 1, 5, 0],
        [6, 1, 1, 385, 0]
      ]
    ]
  )
  t.true(awaitsMotion({ layers: ALONE, screens, polls, deadline: 2500 }))
})

test('the late read keeps following a reveal that slides in at a steady pace while nothing leaves its clip', t => {
  const screens = lastScreenWith({ rects: [hiddenRect(0, 0)] })
  const polls = peerPolls(
    [0, [trackedRect(0, 0, 1, 900, 0)], [[5, 1, 1, 0, 0]]],
    [100, [trackedRect(0, 0, 1, 800, 100)], [[5, 1, 1, 0, 0]]],
    [200, [trackedRect(0, 0, 1, 700, 200)], [[5, 1, 1, 0, 0]]],
    [300, [trackedRect(0, 0, 1, 600, 300)], [[5, 1, 1, 0, 0]]]
  )
  t.true(awaitsMotion({ layers: ALONE, screens, polls, deadline: 2500 }))
})

test('the late read follows a box speeding up as an eased reveal starts', t => {
  const screens = lastScreenWith({ rects: [hiddenRect(0, 0)] })
  const polls = timedPolls(
    [0, [trackedRect(0, 0, 1, 900, 0)]],
    [100, [trackedRect(0, 0, 1, 880, 20)]],
    [200, [trackedRect(0, 0, 1, 800, 100)]]
  )
  t.true(awaitsMotion({ layers: ALONE, screens, polls, deadline: 2500 }))
})

test('the late read keeps following a reveal whose speed over two reads matches once by chance', t => {
  const screens = lastScreenWith({ rects: [hiddenRect(0, 0)] })
  const polls = timedPolls(
    [0, [trackedRect(0, 0, 1, 900, 0)]],
    [100, [trackedRect(0, 0, 1, 700, 200)]],
    [200, [trackedRect(0, 0, 1, 400, 500)]],
    [300, [trackedRect(0, 0, 1, 90, 810)]]
  )
  t.true(awaitsMotion({ layers: ALONE, screens, polls, deadline: 2500 }))
})

test('the late read keeps following a box that crawls but speeds up, as a slow-starting ease does', t => {
  const screens = lastScreenWith({ rects: [hiddenRect(0, 0)] })
  const polls = timedPolls(
    [0, [trackedRect(0, 0, 1, 900, 0)]],
    [100, [trackedRect(0, 0, 1, 898, 2)]],
    [200, [trackedRect(0, 0, 1, 890, 10)]]
  )
  t.true(awaitsMotion({ layers: ALONE, screens, polls, deadline: 2500 }))
})

test('two reads of the same frame count as one, so a crawl read twice in one frame still stops the late read', t => {
  const screens = [
    {
      scrollY: 0,
      width: WIDTH,
      height: HEIGHT,
      rects: [],
      after: [],
      frameAt: -2000,
      afterAt: -1500
    },
    {
      scrollY: 300,
      width: WIDTH,
      height: HEIGHT,
      rects: [hiddenRect(0, 0)],
      motions: [[0, 300, 300, 0]],
      after: [trackedRect(0, 0, 1, 297, 297)],
      frameAt: 0,
      afterAt: 50
    }
  ]
  const polls = timedPolls(
    [50, [trackedRect(0, 0, 1, 297, 297)]],
    [150, [trackedRect(0, 0, 1, 291, 291)]]
  )
  t.false(awaitsMotion({ layers: ALONE, screens, polls, deadline: 2500 }))
})

test('the late read drops a box fully shown and moving at an even pace after two reads of its speed', t => {
  const screens = lastScreenWith({ rects: [hiddenRect(0, 0)] })
  const polls = timedPolls(
    [0, [movedRect(0, 0)]],
    [100, [movedRect(0, 30)]],
    [200, [movedRect(0, 59)]]
  )
  t.false(awaitsMotion({ layers: ALONE, screens, polls }))
})

test('the late read keeps following a reveal moving in step with a box shown in full that stays shown, as staggered cards do', t => {
  const screens = lastScreenWith({ rects: [hiddenRect(0, 0)] })
  const polls = peerPolls(
    [0, [trackedRect(0, 0.05, 1, 315, 915)], [[5, 1, 1, 35, 0]]],
    [900, [trackedRect(0, 0.1, 1, 300, 900)], [[5, 1, 1, 20, 0]]],
    [1000, [trackedRect(0, 0.15, 1, 285, 885)], [[5, 1, 1, 5, 0]]]
  )
  t.true(awaitsMotion({ layers: ALONE, screens, polls, deadline: 4000 }))
})

test('the late read keeps following a box that takes the place of one leaving the same clip, as a text roll or a stepping slide does', t => {
  const screens = lastScreenWith({ rects: [hiddenRect(0, 0)] })
  const swap = peerPolls(
    [0, [trackedRect(0, 0.1, 1, 300, 900)], [[5, 0.9, 1, 20, 0]]],
    [100, [trackedRect(0, 0.15, 1, 285, 885)], [[5, 0.85, 1, 5, 0]]]
  )
  const shownThenLeaving = peerPolls(
    [0, [trackedRect(0, 0.1, 1, 300, 900)], [[5, 1, 1, 30, 0]]],
    [100, [trackedRect(0, 0.15, 1, 285, 885)], [[5, 1, 1, 15, 0]]],
    [200, [trackedRect(0, 0.2, 1, 270, 870)], [[5, 0.9, 1, 0, 0]]]
  )
  t.true(awaitsMotion({ layers: ALONE, screens, polls: swap, deadline: 2500 }))
  t.true(awaitsMotion({ layers: ALONE, screens, polls: shownThenLeaving, deadline: 2500 }))
})
