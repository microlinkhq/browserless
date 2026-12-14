'use strict'

const { default: test } = require('ava')

const { samplePaint: sampleScreens, awaitsReveal } = require('../../src/pixels/sample')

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

test('a box a script moved since collect is counted where its screen saw it, not under what covers its old place', t => {
  const amber = { ...layer('#B45309', 0, 100), left: WIDTH / 2 }
  const purple = { ...layer('#7C3AED', 0, 100), left: WIDTH / 2 }
  const seen = [{ ...amber, left: 0, right: WIDTH / 2 }, purple]
  const image = solidImage(WIDTH, HEIGHT, '#FFFFFF', [
    { left: 0, top: 0, right: WIDTH / 2, bottom: 100, hex: '#B45309' },
    { left: WIDTH / 2, top: 0, right: WIDTH, bottom: 100, hex: '#7C3AED' }
  ])
  const screen = { ...screenOf(seen, 0, image), moved: [[0, 0, 0, WIDTH / 2, 100, 1]] }
  const paint = samplePaint({ layers: [amber, purple], document: DOCUMENT, screens: [screen] })
  t.is(shareOf(paint, '#B45309'), 0.05)
  t.is(shareOf(paint, '#7C3AED'), 0.05)
})

test('a moved box seen at a smaller share later keeps the box where it was seen best', t => {
  const amber = { ...layer('#B45309', 0, 100), left: WIDTH / 2 }
  const purple = { ...layer('#7C3AED', 0, 100), left: WIDTH / 2 }
  const image = solidImage(WIDTH, HEIGHT, '#FFFFFF')
  const best = { ...screenOf([], 0, image), moved: [[0, 0, 0, WIDTH / 2, 100, 1]] }
  const worse = { ...screenOf([], 0, image), moved: [[0, WIDTH / 2, 0, WIDTH, 100, 0.2]] }
  const paint = samplePaint({ layers: [amber, purple], document: DOCUMENT, screens: [best, worse] })
  t.is(shareOf(paint, '#B45309'), 0.05)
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
    screens: [
      maskedScreen({
        scrollY: 0,
        image: solidImage(WIDTH, HEIGHT, '#0EA5E9'),
        rects: [[1, 0, 0, WIDTH, 100, '#0EA5E9', 1, 1, 1]]
      })
    ],
    late: [[1, 0, 0, WIDTH, 100, 1, 0.998]],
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

const hiddenRect = (index, share, end = []) => [index, 0, 0, 0, 0, '#0EA5E9', 1, 1, share, ...end]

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

const endOfMove = ({ opacity, endOpacity, share, endShare, seekedOpacity }) => {
  const page = { ...DOCUMENT, height: 200 }
  const layers = [layer('#0EA5E9', 0, 100, { ...MASKED, left: 300, right: 400 })]
  const image = solidImage(WIDTH, HEIGHT, '#FFFFFF')
  const rect = [
    0,
    0,
    0,
    0,
    0,
    '#0EA5E9',
    opacity,
    endOpacity,
    share,
    0,
    0,
    WIDTH,
    100,
    endShare,
    seekedOpacity
  ]
  return sampleScreens({
    layers,
    document: page,
    screens: [maskedScreen({ scrollY: 0, image, rects: [rect] })]
  })
}

test('a masked box that fades out before its move shows most of it is not revealed by the opacity it had while hidden', t => {
  const { paint, unmaskedRoots } = endOfMove({
    opacity: 1,
    endOpacity: 0,
    share: 0.1,
    endShare: 1,
    seekedOpacity: 0
  })
  t.deepEqual(unmaskedRoots, [])
  t.is(shareOf(paint, '#0EA5E9'), 0)
})

test('a masked box whose fade ends after its move counts at the opacity its fade ends at', t => {
  const { paint, unmaskedRoots } = endOfMove({
    opacity: 0,
    endOpacity: 1,
    share: 0,
    endShare: 1,
    seekedOpacity: 0
  })
  t.deepEqual(unmaskedRoots, [0])
  t.is(shareOf(paint, '#0EA5E9'), 0.5)
})

test('a masked box partly shown and never revealed counts where it peeks, and its root is read as it shows', t => {
  const peek = { left: 0, top: 0, right: WIDTH, bottom: 20 }
  const layers = [layer('#0EA5E9', 0, 100, { ...MASKED, peek })]
  const { paint, revealedRoots, unmaskedRoots } = sampleScreens({ layers, document: DOCUMENT })
  t.is(shareOf(paint, '#0EA5E9'), 0.02)
  t.deepEqual(revealedRoots, [0])
  t.deepEqual(unmaskedRoots, [])
})

test('a masked box revealed below where the page ended when it was read lengthens the page it is painted on', t => {
  const page = { ...DOCUMENT, height: 100 }
  const { paint } = sampleScreens({
    layers: [layer('#0EA5E9', 0, 100, MASKED)],
    document: page,
    late: [[0, 0, 100, WIDTH, 200, 1, 1]]
  })
  t.is(shareOf(paint, '#0EA5E9'), 0.5)
})

test('a box that paints nothing does not lengthen the page it is moved below', t => {
  const page = { ...DOCUMENT, height: 100 }
  const layers = [
    layer('#0EA5E9', 0, 50),
    layer('#000000', 0, 50, { alpha: 0.5, veil: true }),
    layer(null, 0, 50, { root: true }),
    layer('#E11D48', 0, 50, { alpha: 0, dormant: true, kind: 'DIV:10' })
  ]
  const belowThePage = index => [index, 0, 150, WIDTH, 250, 1]
  const screen = {
    scrollY: 0,
    width: WIDTH,
    height: HEIGHT,
    rects: [],
    moved: [belowThePage(1), belowThePage(2), belowThePage(3)]
  }
  for (const screens of [[], [screen]]) {
    const paint = samplePaint({ layers, document: page, screens })
    t.is(shareOf(paint, '#0EA5E9'), 0.5)
    t.is(shareOf(paint, '#E11D48'), 0)
  }
})

test('a slide clipped on one side when first read and moved to show its other side hides what is under it where it shows, not where it was clipped', t => {
  const blueUnder = clipped => {
    const blue = layer('#1D4ED8', 0, 100)
    const amber = { ...layer('#B45309', 0, 100), ...(clipped ? { clipped } : {}) }
    const seen = [1, 0, 0, WIDTH, 100, '#B45309', 1, 1, 1]
    const under = [0, 0, 0, WIDTH, 100, '#1D4ED8', 1, 1, 1]
    const screen = {
      scrollY: 0,
      width: WIDTH,
      height: HEIGHT,
      scale: 1,
      image: solidImage(WIDTH, HEIGHT, '#1D4ED8', [
        { left: 0, top: 0, right: WIDTH / 2, bottom: 100, hex: '#B45309' }
      ]),
      rects: [under, seen],
      after: [
        [...under.slice(0, 5), 1, 1],
        [...seen.slice(0, 5), 1, 1]
      ],
      moved: [[1, 0, 0, WIDTH / 2, 100, 0.5]]
    }
    return shareOf(
      samplePaint({ layers: [blue, amber], document: DOCUMENT, screens: [screen] }),
      '#1D4ED8'
    )
  }
  t.true(blueUnder(null) > 0)
  t.is(blueUnder([WIDTH / 2, 0, 0, 0]), blueUnder(null))
})

test('a slide clipped on one side when first read and moved into its clip is refuted where it shows, though its old clip lies outside where it shows now', t => {
  const amberOver = clipped => {
    const blue = layer('#1D4ED8', 0, 100)
    const amber = { ...layer('#B45309', 0, 100), ...(clipped ? { clipped } : {}) }
    const seen = [1, 0, 0, WIDTH, 100, '#B45309', 1, 1, 1]
    const under = [0, 0, 0, WIDTH, 100, '#1D4ED8', 1, 1, 1]
    const screen = {
      scrollY: 0,
      width: WIDTH,
      height: HEIGHT,
      scale: 1,
      image: solidImage(WIDTH, HEIGHT, '#1D4ED8'),
      rects: [under, seen],
      after: [
        [...under.slice(0, 5), 1, 1],
        [...seen.slice(0, 5), 1, 1]
      ],
      moved: [[1, 0, 0, WIDTH / 2, 100, 0.5]]
    }
    return shareOf(
      samplePaint({ layers: [blue, amber], document: DOCUMENT, screens: [screen] }),
      '#B45309'
    )
  }
  t.is(amberOver(null), 0)
  t.is(amberOver([WIDTH / 2, 0, 0, 0]), 0)
})

test('a box moved partly out of its clip is judged only where its clip lets it show, so its clip is not counted twice', t => {
  const amber = layer('#B45309', 200, 300)
  const seen = [0, 0, 0, WIDTH, 100, '#B45309', 1, 1, 1]
  const image = solidImage(WIDTH, HEIGHT, '#FFFFFF', [
    { left: 0, top: 0, right: WIDTH, bottom: 40, hex: '#B45309' }
  ])
  const screen = {
    scrollY: 0,
    width: WIDTH,
    height: HEIGHT,
    scale: 1,
    image,
    rects: [seen],
    after: [[...seen.slice(0, 5), 1, 1]],
    moved: [[0, 0, 0, WIDTH, 40, 0.4]]
  }
  const paint = samplePaint({ layers: [amber], document: DOCUMENT, screens: [screen] })
  t.is(shareOf(paint, '#B45309'), 0.04)
})

test('a masked box is placed where a screen saw it revealed, not where it showed most while transparent', t => {
  const page = { ...DOCUMENT, height: 400 }
  const { paint } = sampleScreens({
    layers: [layer('#111111', 300, 400), layer('#0EA5E9', 0, 100, MASKED)],
    document: page,
    screens: [
      maskedScreen({
        scrollY: 0,
        image: solidImage(WIDTH, HEIGHT, '#FFFFFF'),
        rects: [[1, 0, 0, WIDTH, 100, '#0EA5E9', 0, 0, 1]],
        after: [[1, 0, 0, WIDTH, 100, 0, 1]]
      })
    ],
    late: [[1, 0, 0, WIDTH, 100, 1, 0.75]],
    lateScrollY: 300
  })
  t.is(shareOf(paint, '#111111'), 0)
  t.is(shareOf(paint, '#0EA5E9'), 0.25)
})

test('a masked box is not placed where a screen saw it transparent, though its fade ends visible there', t => {
  const page = { ...DOCUMENT, height: 400 }
  const { paint } = sampleScreens({
    layers: [layer('#111111', 300, 400), layer('#0EA5E9', 0, 100, MASKED)],
    document: page,
    screens: [
      maskedScreen({
        scrollY: 0,
        image: solidImage(WIDTH, HEIGHT, '#FFFFFF'),
        rects: [[1, 0, 0, WIDTH, 100, '#0EA5E9', 0, 1, 1]]
      })
    ],
    late: [[1, 0, 0, WIDTH, 100, 1, 0.75]],
    lateScrollY: 300
  })
  t.is(shareOf(paint, '#111111'), 0)
  t.is(shareOf(paint, '#0EA5E9'), 0.25)
})

test('a masked box read after its capture with the page scrolled elsewhere is placed where the page was scrolled then', t => {
  const page = { ...DOCUMENT, height: 400 }
  const { paint } = sampleScreens({
    layers: [layer('#111111', 300, 400), layer('#0EA5E9', 0, 100, MASKED)],
    document: page,
    screens: [
      {
        ...maskedScreen({
          scrollY: 200,
          image: solidImage(WIDTH, HEIGHT, '#FFFFFF'),
          rects: [hiddenRect(1, 0)],
          after: [[1, 0, 50, WIDTH, 150, 1, 1]]
        }),
        afterScrollY: 250
      }
    ]
  })
  t.is(shareOf(paint, '#111111'), 0)
  t.is(shareOf(paint, '#0EA5E9'), 0.25)
})

test('a screen whose positions were checked with the page scrolled elsewhere casts no vote', t => {
  const layers = [layer('#E6007A')]
  const image = solidImage(WIDTH, HEIGHT, '#FFFFFF')
  const paint = samplePaint({
    layers,
    document: DOCUMENT,
    screens: [screenOf(layers, 0, image, { afterScrollY: 10 })]
  })
  t.deepEqual(paint, [['#E6007A', 1]])
})

test('a masked box revealed only by its kind is counted but keeps its clip when its content is read', t => {
  const page = { ...DOCUMENT, height: 400 }
  const half = WIDTH / 2
  const image = solidImage(WIDTH, HEIGHT, '#FFFFFF', [
    { left: 0, top: 0, right: half, bottom: HEIGHT, hex: '#0EA5E9' }
  ])
  const { paint, revealedRoots, unmaskedRoots } = sampleScreens({
    layers: [
      layer('#0EA5E9', 0, 100, { ...MASKED, right: half }),
      layer('#E11D48', 300, 400, { ...MASKED, right: half })
    ],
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
  t.true(shareOf(paint, '#E11D48') > 0)
  t.deepEqual(revealedRoots, [0, 1])
  t.deepEqual(unmaskedRoots, [0])
})

test('a faded root a screen reveals is read inside its clips, since no clip hid it', t => {
  const layers = [
    layer('#7C3AED', 0, 100, { ...FADED, root: true, live: { hex: '#7C3AED', alpha: 1 } })
  ]
  const { revealedRoots, unmaskedRoots } = sampleScreens({
    layers,
    document: DOCUMENT,
    screens: [screenOf(layers, 0, solidImage(WIDTH, HEIGHT, '#7C3AED'))]
  })
  t.deepEqual(revealedRoots, [0])
  t.deepEqual(unmaskedRoots, [])
})
