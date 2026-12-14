'use strict'

const { default: test } = require('ava')

const { measureScreen, candidateBoxes, probeCandidates } = require('../../src/page/screen')
const { openDocument } = require('./_page')

const KEY = 'probe'

const box = style =>
  `<div class="layer" style="position:absolute;background:#E11D48;${style}"></div>`

const track = (run, selector) =>
  run(
    ({ key, selector }) => {
      const elements = [...document.querySelectorAll(selector)]
      globalThis[key] = elements
      globalThis[`${key}:layers`] = elements
    },
    { key: KEY, selector }
  )

test('a screen keeps the boxes it shows and leaves out empty ones and ones outside it', async t => {
  const { run } = await openDocument(
    t,
    `<div style="height:3000px;width:100px"></div>${[
      'left:10px;top:10px;width:100px;height:40px',
      'left:10px;top:60px;width:100px;height:0',
      'left:10px;top:70px;width:0;height:40px',
      'left:10px;top:-100px;width:100px;height:40px',
      'left:10px;top:2000px;width:100px;height:40px',
      'left:-200px;top:10px;width:100px;height:40px',
      'left:5000px;top:10px;width:100px;height:40px'
    ]
      .map(box)
      .join('')}`
  )
  await track(run, '.layer')
  const { rects } = await run(measureScreen, { candidatesKey: KEY, top: 0 })
  t.deepEqual(
    rects.map(([index]) => index),
    [0]
  )
  t.deepEqual((await run(candidateBoxes, { candidatesKey: KEY })).slice(0, 3), [
    { top: 10, bottom: 50 },
    null,
    null
  ])
})

test('a screen read only to scroll scrolls and tracks, and reads nothing else', async t => {
  const { run } = await openDocument(
    t,
    `<div style="height:3000px;width:100px"></div>${box(
      'left:10px;top:10px;width:100px;height:40px'
    )}`
  )
  await track(run, '.layer')
  const scrolled = await run(measureScreen, {
    candidatesKey: KEY,
    top: 500,
    track: [0],
    readsScreen: false
  })
  t.deepEqual(Object.keys(scrolled).sort(), ['before', 'tracked'])
  t.is(scrolled.before, 0)
  t.deepEqual(
    scrolled.tracked.map(([index, , top]) => [index, top]),
    [[0, 10]]
  )
  t.is(await run(() => window.scrollY), 500)
})

test('a box moved since it was placed is reported where it shows, unless its clip now hides it', async t => {
  const { run } = await openDocument(
    t,
    `<div style="position:relative;overflow:hidden;width:100px;height:50px">${box(
      'left:150px;top:0;width:50px;height:50px'
    )}</div>${box('left:300px;top:0;width:50px;height:50px')}`
  )
  await track(run, '.layer')
  await run(
    ({ key }) => {
      globalThis[`${key}:placed`] = [
        [0, 0, 50, 50, 0],
        [200, 0, 250, 50, 0]
      ]
    },
    { key: KEY }
  )
  const { moved } = await run(measureScreen, {
    candidatesKey: KEY,
    documentKey: `${KEY}:document`,
    top: 0
  })
  t.deepEqual(moved, [[1, 300, 0, 350, 50, 1]])
})

test('a screen already settled where it is read is not scrolled again', async t => {
  const { run } = await openDocument(
    t,
    `<div style="height:3000px;width:100px"></div>${box(
      'left:10px;top:10px;width:100px;height:40px'
    )}`
  )
  await track(run, '.layer')
  const { scrollY } = await run(measureScreen, {
    candidatesKey: KEY,
    documentKey: `${KEY}:document`,
    top: 500,
    settled: true
  })
  t.is(scrollY, 0)
})

const CONTROL =
  'position:absolute;top:100px;display:inline-block;font:16px sans-serif;background:#533AFD;color:#FFFFFF'

test('a control is probed on both sides of its label, and beside it on the side with room', async t => {
  const { run } = await openDocument(
    t,
    `<a class="c" style="${CONTROL};left:100px;padding:10px 30px">Go</a>
    <a class="c" style="${CONTROL};left:0;top:200px;padding:10px 30px">Go</a>
    <a class="c" style="${CONTROL};left:300px;padding:10px 30px"><span style="position:absolute;inset:0"></span>Go</a>
    <a class="c" style="${CONTROL};left:500px;padding:10px 30px 10px 0">Go</a>
    <a class="c" style="${CONTROL};left:700px;padding:10px 30px"><svg style="position:absolute;left:0;top:0" width="0" height="20"></svg>Go</a>`
  )
  await track(run, '.c')
  const expected = await run(() =>
    [...document.querySelectorAll('.c')].map(element => {
      const rect = element.getBoundingClientRect()
      const range = document.createRange()
      range.selectNodeContents(element.lastChild)
      const label = range.getBoundingClientRect()
      const y = rect.top + rect.height / 2
      return {
        inside: [
          [(rect.left + label.left) / 2, y],
          [(rect.right + label.right) / 2, y]
        ],
        left: rect.left - 3,
        right: rect.right + 3
      }
    })
  )
  const { points } = await run(probeCandidates, { candidatesKey: KEY, top: 0 })
  const [centered, atEdge, covered, flush, emptyGraphic] = points
  t.deepEqual(centered, {
    inside: expected[0].inside,
    around: [expected[0].left, expected[0].inside[0][1]]
  })
  t.deepEqual(atEdge.around, [expected[1].right, expected[1].inside[0][1]])
  t.deepEqual(covered?.inside, expected[2].inside)
  t.is(flush, null)
  t.deepEqual(emptyGraphic?.inside, expected[4].inside)
})

const SHADOW_SPIN =
  '<style>@keyframes spin { to { transform: rotate(1turn) } }</style><div style="animation:spin 10s linear infinite"><slot></slot></div>'

test('a control is left unprobed while its shadow wrapper or its own shadow tree animates', async t => {
  const { run } = await openDocument(
    t,
    `<div id="wrapping"><a class="c" style="${CONTROL};left:100px;padding:10px 30px">Go</a></div>
    <brand-button id="owning" class="c" style="${CONTROL};left:300px;padding:10px 30px">Go</brand-button>
    <a class="c" style="${CONTROL};left:500px;padding:10px 30px">Go</a>`
  )
  await run(spin => {
    document.getElementById('wrapping').attachShadow({ mode: 'open' }).innerHTML = spin
    document.getElementById('owning').attachShadow({ mode: 'open' }).innerHTML = spin
  }, SHADOW_SPIN)
  await track(run, '.c')
  const { points } = await run(probeCandidates, { candidatesKey: KEY, top: 0 })
  t.deepEqual(
    points.map(point => point !== null),
    [false, false, true]
  )
})

test('a layer animating inside a shadow tree is unsettled on its screen', async t => {
  const { run } = await openDocument(
    t,
    '<div id="host"></div><div class="layer" style="position:absolute;top:200px;width:100px;height:40px;background:#E11D48"></div>'
  )
  await run(() => {
    document.getElementById('host').attachShadow({ mode: 'open' }).innerHTML =
      '<style>@keyframes spin { to { transform: rotate(1turn) } }</style><div class="inner" style="width:100px;height:40px;background:#533AFD;animation:spin 10s linear infinite"></div>'
  })
  await run(
    ({ key }) => {
      const elements = [
        document.getElementById('host').shadowRoot.querySelector('.inner'),
        document.querySelector('.layer')
      ]
      globalThis[key] = elements
      globalThis[`${key}:layers`] = elements
    },
    { key: KEY }
  )
  const { unsettled } = await run(measureScreen, { candidatesKey: KEY, top: 0 })
  t.deepEqual(unsettled, [0])
})

test('a layer under a display: contents wrapper is not faded by the opacity or filter the wrapper cannot paint', async t => {
  const { run } = await openDocument(
    t,
    `<div style="display:contents;opacity:0.2;filter:opacity(0.5)">${box(
      'left:10px;top:10px;width:100px;height:40px'
    )}</div>
    <div style="opacity:0.2">${box('left:10px;top:60px;width:100px;height:40px')}</div>`
  )
  await track(run, '.layer')
  const { rects } = await run(measureScreen, { candidatesKey: KEY, top: 0 })
  t.deepEqual(
    rects.map(([index, , , , , , opacity, endOpacity]) => [index, opacity, endOpacity]),
    [
      [0, 1, 1],
      [1, 0.2, 0.2]
    ]
  )
})

const FRAME = 'position:relative;overflow:hidden;width:400px;height:200px'
const CANDIDATE = 'position:absolute;top:0;left:0;width:400px;height:200px;background:#E11D48'
const SLIDE_IN = "[{ transform: 'translateX(100%)' }, { transform: 'none' }]"
const SLIDE_OUT = "[{ transform: 'none' }, { transform: 'translateX(-100%)' }]"
const UNREAD = 9
const ENDPOINT_SHARE = 13

const screenAfter = async (t, body, script, head = '') => {
  const { page, run } = await openDocument(
    t,
    `${body}<div style="height:3000px;width:10px"></div>`,
    head
  )
  await track(run, '.layer')
  await page.evaluate(script)
  return run(measureScreen, {
    candidatesKey: KEY,
    documentKey: `${KEY}:document`,
    top: 0,
    masked: [0]
  })
}

const entryOf = ({ rects }) => rects.find(([index]) => index === 0)

const SEEKS = {
  'a running animation that brings it into its clip': {
    script: `document.querySelector('.layer').animate(${SLIDE_IN}, { duration: 2000, fill: 'forwards' })`,
    seeked: true
  },
  'a running animation that ends 4 s ahead at its own rate': {
    script: `document.querySelector('.layer').animate(${SLIDE_IN}, { duration: 4000, fill: 'forwards' })`,
    seeked: true
  },
  'a running animation slowed down so that its last 4 s end 40 s ahead': {
    script: `document.querySelector('.layer').animate(${SLIDE_IN}, { duration: 4000, fill: 'forwards' }).playbackRate = 0.1`,
    seeked: false
  },
  'a running animation cut short to end 4 s ahead by a negative end delay': {
    script: `document.querySelector('.layer').animate(${SLIDE_IN}, { duration: 6000, endDelay: -2000, fill: 'forwards' })`,
    seeked: true
  },
  'a running animation shorter than a millisecond after a delay': {
    script: `document.querySelector('.layer').animate(${SLIDE_IN}, { delay: 3000, duration: 0.5, fill: 'both' })`,
    seeked: true
  },
  'a running animation of no length after a delay': {
    script: `document.querySelector('.layer').animate(${SLIDE_IN}, { delay: 3000, duration: 0, fill: 'both' })`,
    seeked: true
  },
  'a paused animation': {
    script: `document.querySelector('.layer').animate(${SLIDE_IN}, { duration: 2000, fill: 'forwards' }).pause()`,
    seeked: false
  },
  'an animation on another timeline': {
    script: `new Animation(new KeyframeEffect(document.querySelector('.layer'), ${SLIDE_IN}, { duration: 2000, fill: 'forwards' }), new DocumentTimeline()).play()`,
    seeked: false
  },
  'an animation running backwards': {
    script: `const animation = document.querySelector('.layer').animate(${SLIDE_IN}, { duration: 2000, fill: 'both' }); animation.currentTime = 100; animation.playbackRate = -1`,
    seeked: false
  },
  'a slide stepping out of the same clip from another wrapper': {
    before:
      '<div style="position:absolute;inset:0"><div class="slide" style="width:400px;height:200px;background:#0EA5E9"></div></div>',
    script: `document.querySelector('.layer').animate(${SLIDE_IN}, { duration: 2000, fill: 'forwards' }); document.querySelector('.slide').animate(${SLIDE_OUT}, { duration: 2000, fill: 'forwards' })`,
    seeked: false
  }
}

for (const [name, { before = '', script, seeked }] of Object.entries(SEEKS)) {
  test(`a masked box ${seeked ? 'is' : 'is not'} read at the end of ${name}`, async t => {
    const screen = await screenAfter(
      t,
      `<div style="${FRAME}">${before}<div style="position:absolute;inset:0"><div class="layer" style="${CANDIDATE};transform:translateX(100%)"></div></div></div>`,
      script
    )
    t.is(entryOf(screen).length > UNREAD, seeked, JSON.stringify(screen.rects))
  })
}

test('a masked box cut short by a negative end delay is read where its animation stops', async t => {
  const screen = await screenAfter(
    t,
    `<div style="${FRAME}"><div style="position:absolute;inset:0"><div class="layer" style="${CANDIDATE};transform:translateX(100%)"></div></div></div>`,
    `document.querySelector('.layer').animate(${SLIDE_IN}, { duration: 4000, endDelay: -2000, fill: 'forwards' })`
  )
  const share = entryOf(screen)?.[ENDPOINT_SHARE]
  t.true(share > 0.45 && share < 0.55, JSON.stringify(screen.rects))
})

const GROWING = {
  'a box that widens from nothing around it, clipping nothing': {
    target: 'position:relative;width:0;height:200px',
    candidate: `${CANDIDATE};left:auto;right:0`,
    keyframes: "[{ width: '0px' }, { width: '400px' }]",
    seeked: true
  },
  'a box that grows taller around it, clipping nothing': {
    target: 'position:relative;width:400px;height:100px',
    candidate: `${CANDIDATE};left:400px`,
    keyframes: "[{ height: '100px' }, { height: '200px' }]",
    seeked: false
  },
  'a box that grows taller around it and stops clipping it by its end': {
    target: 'position:relative;width:400px;height:100px;overflow:hidden',
    candidate: `${CANDIDATE};top:150px;height:40px`,
    keyframes:
      "[{ height: '100px', overflow: 'hidden' }, { height: '200px', overflow: 'visible' }]",
    seeked: true
  },
  'a box that grows taller around it, clipping it with a clip path': {
    target: 'position:relative;width:400px;height:100px;clip-path:inset(0)',
    candidate: `${CANDIDATE};top:150px;height:40px`,
    keyframes: "[{ height: '100px' }, { height: '200px' }]",
    seeked: true
  }
}

for (const [name, { target, candidate, keyframes, seeked }] of Object.entries(GROWING)) {
  test(`a masked box ${seeked ? 'is' : 'is not'} read at the end of ${name}`, async t => {
    const screen = await screenAfter(
      t,
      `<div style="${FRAME}"><div class="grow" style="${target}"><div class="layer" style="${candidate}"></div></div></div>`,
      `document.querySelector('.grow').animate(${keyframes}, { delay: 500, duration: 2000, fill: 'both' })`
    )
    t.is(entryOf(screen).length > UNREAD, seeked, JSON.stringify(screen.rects))
  })
}

const TRACK = 'position:absolute;top:0;left:0;width:800px;height:200px'
const PANEL = `${CANDIDATE};left:400px`
const SLIDE_TRACK = "[{ transform: 'none' }, { transform: 'translateX(-400px)' }]"

const TRACKS = {
  'a track that slides it in from its empty half while staying as much in view': {
    track: `<div class="layer" style="${PANEL}"></div>`,
    seeked: true
  },
  'a track nested in the moving track that slides it in from its empty half': {
    track: `<div style="${TRACK}"><div class="layer" style="${PANEL}"></div></div>`,
    seeked: true
  },
  'a track that swaps it in for the slide it moves out': {
    track: `<div class="slide" style="${CANDIDATE};background:#0EA5E9"></div><div class="layer" style="${PANEL}"></div>`,
    seeked: false
  },
  'a track that swaps it in for a slide it moves out from a nested track': {
    track: `<div style="${TRACK}"><div class="slide" style="${CANDIDATE};background:#0EA5E9"></div><div class="layer" style="${PANEL}"></div></div>`,
    seeked: false
  }
}

for (const [name, { track, seeked }] of Object.entries(TRACKS)) {
  test(`a masked box ${seeked ? 'is' : 'is not'} read at the end of ${name}`, async t => {
    const screen = await screenAfter(
      t,
      `<div style="${FRAME}"><div class="track" style="${TRACK}">${track}</div></div>`,
      `document.querySelector('.track').animate(${SLIDE_TRACK}, { duration: 2000, fill: 'forwards' })`
    )
    t.is(entryOf(screen).length > UNREAD, seeked, JSON.stringify(screen.rects))
  })
}

const FADE_IN_FRAME = '[{ opacity: 0.9 }, { opacity: 1 }]'

const FADING_FRAME_TRACKS = {
  'a track that slides it in from its empty half inside a frame fading in': {
    track: `<div class="layer" style="${PANEL}"></div>`,
    seeked: true
  },
  'a track that swaps it in for the slide it moves out inside a frame fading in': {
    track: `<div class="slide" style="${CANDIDATE};background:#0EA5E9"></div><div class="layer" style="${PANEL}"></div>`,
    seeked: false
  }
}

for (const [name, { track, seeked }] of Object.entries(FADING_FRAME_TRACKS)) {
  test(`a masked box ${seeked ? 'is' : 'is not'} read at the end of ${name}`, async t => {
    const screen = await screenAfter(
      t,
      `<div class="frame" style="${FRAME}"><div class="track" style="${TRACK}">${track}</div></div>`,
      `document.querySelector('.frame').animate(${FADE_IN_FRAME}, { duration: 2000, fill: 'forwards' }); document.querySelector('.track').animate(${SLIDE_TRACK}, { duration: 2000, fill: 'forwards' })`
    )
    t.is(entryOf(screen).length > UNREAD, seeked, JSON.stringify(screen.rects))
  })
}

const SLIDE_TRACK_FRAMES = [{ transform: 'none' }, { transform: 'translateX(-400px)' }]

const SHADOW_TRACKS = {
  'a shadow host track that slides it in from its empty half': {
    host: '',
    shadow: `<div class="layer" style="${PANEL}"></div>`,
    animated: 'host',
    seeked: true
  },
  'a track in a shadow tree that slides it in from its empty half through a slot': {
    host: `<div class="layer" style="${PANEL}"></div>`,
    shadow: `<div class="track" style="${TRACK}"><slot></slot></div>`,
    animated: 'shadow',
    seeked: true
  },
  'a shadow host track that swaps it in for the slide it moves out': {
    host: '',
    shadow: `<div class="slide" style="${CANDIDATE};background:#0EA5E9"></div><div class="layer" style="${PANEL}"></div>`,
    animated: 'host',
    seeked: false
  },
  'a track in a shadow tree that swaps it in through a slot for the slide it moves out': {
    host: `<div class="slide" style="${CANDIDATE};background:#0EA5E9"></div><div class="layer" style="${PANEL}"></div>`,
    shadow: `<div class="track" style="${TRACK}"><slot></slot></div>`,
    animated: 'shadow',
    seeked: false
  }
}

for (const [name, { host, shadow, animated, seeked }] of Object.entries(SHADOW_TRACKS)) {
  test(`a masked box ${seeked ? 'is' : 'is not'} read at the end of ${name}`, async t => {
    const { run } = await openDocument(
      t,
      `<div style="${FRAME}"><div id="host" style="${TRACK}">${host}</div></div>`
    )
    await run(
      ({ key, shadow, animated, keyframes }) => {
        const host = document.getElementById('host')
        host.attachShadow({ mode: 'open' }).innerHTML = shadow
        const layer = host.querySelector('.layer') ?? host.shadowRoot.querySelector('.layer')
        globalThis[key] = [layer]
        globalThis[`${key}:layers`] = [layer]
        const moving = animated === 'host' ? host : host.shadowRoot.querySelector('.track')
        moving.animate(keyframes, { duration: 2000, fill: 'forwards' })
      },
      { key: KEY, shadow, animated, keyframes: SLIDE_TRACK_FRAMES }
    )
    const screen = await run(measureScreen, {
      candidatesKey: KEY,
      documentKey: `${KEY}:document`,
      top: 0,
      masked: [0]
    })
    t.is(entryOf(screen).length > UNREAD, seeked, JSON.stringify(screen.rects))
  })
}

const OUT_OF_VIEW = {
  'within a screen below the viewport, in a clip on screen': {
    frame: 'top:0',
    shift: 'translateY(150vh)',
    seeked: true
  },
  'more than a screen below the viewport, in a clip on screen': {
    frame: 'top:0',
    shift: 'translateY(400vh)',
    seeked: false
  },
  'within a screen below the viewport, in a clip off screen': {
    frame: 'top:500vh',
    shift: 'translateY(-350vh)',
    seeked: false
  }
}

for (const [name, { frame, shift, seeked }] of Object.entries(OUT_OF_VIEW)) {
  test(`a masked box out of view ${seeked ? 'is' : 'is not'} read at its end ${name}`, async t => {
    const screen = await screenAfter(
      t,
      `<div style="${FRAME};position:absolute;left:0;${frame}"><div class="layer" style="${CANDIDATE};transform:${shift}"></div></div>`,
      `document.querySelector('.layer').animate([{ transform: '${shift}' }, { transform: 'none' }], { duration: 2000, fill: 'forwards' })`
    )
    const entry = entryOf(screen)
    if (seeked) t.true(entry?.[ENDPOINT_SHARE] >= 0.5, JSON.stringify(screen.rects))
    else t.is(entry, undefined, JSON.stringify(screen.rects))
  })
}

test('a box that is not masked shows its whole box on its screen, clipped or not', async t => {
  const { run } = await openDocument(
    t,
    `<div style="position:relative;overflow:hidden;width:100px;height:50px">${box(
      'left:50px;top:0;width:100px;height:50px'
    )}</div>`
  )
  await track(run, '.layer')
  const { rects } = await run(measureScreen, { candidatesKey: KEY, top: 0 })
  t.deepEqual(rects[0].slice(0, 5), [0, 50, 0, 150, 50])
  t.is(rects[0].at(-1), 1)
})

test('a masked box its clip hides on its screen shows no box there', async t => {
  const { run } = await openDocument(
    t,
    `<div style="position:relative;overflow:hidden;width:100px;height:50px">${box(
      'left:120px;top:0;width:100px;height:50px'
    )}</div>`
  )
  await track(run, '.layer')
  const { rects } = await run(measureScreen, { candidatesKey: KEY, top: 0, masked: [0] })
  t.deepEqual(rects[0].slice(0, 5), [0, 0, 0, 0, 0])
  t.is(rects[0].at(-1), 0)
})

test('a box is reported moved only when it moved both in the page and in the viewport', async t => {
  const { run } = await openDocument(
    t,
    `<div style="height:3000px;width:10px"></div>${box(
      'left:10px;top:10px;width:100px;height:40px'
    )}${box('position:fixed;left:10px;top:0;width:100px;height:40px')}`
  )
  await track(run, '.layer')
  await run(
    ({ key }) => {
      globalThis[`${key}:placed`] = [
        [10, 10, 110, 50, 0],
        [10, 0, 110, 40, 0]
      ]
    },
    { key: KEY }
  )
  const { moved, rects } = await run(measureScreen, {
    candidatesKey: KEY,
    documentKey: `${KEY}:document`,
    top: 5
  })
  t.deepEqual(
    rects.map(([index]) => index),
    [0, 1]
  )
  t.deepEqual(moved, [])
})

test('a masked box entering the canvas is read at its end while a box leaves the canvas, even when the root contains its paint', async t => {
  const screen = await screenAfter(
    t,
    `<div class="slide" style="width:400px;height:200px;background:#0EA5E9"></div>
    <div class="layer" style="width:400px;height:200px;background:#E11D48;transform:translateX(-120%)"></div>`,
    "document.querySelector('.layer').animate([{ transform: 'translateX(-120%)' }, { transform: 'none' }], { duration: 2000, fill: 'forwards' }); document.querySelector('.slide').animate([{ transform: 'none' }, { transform: 'translateX(-120%)' }], { duration: 2000, fill: 'forwards' })",
    '<style>html { contain: paint }</style>'
  )
  t.true(entryOf(screen).length > UNREAD, JSON.stringify(screen.rects))
})
