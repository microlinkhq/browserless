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
