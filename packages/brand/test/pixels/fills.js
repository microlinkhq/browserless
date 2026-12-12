'use strict'

const { default: test } = require('ava')

const { planWindows, readFills, applyFills } = require('../../src/pixels/fills')
const { solidImage } = require('./_image')

const FORCED = ['hover', 'focus']
const shown = (fill, around = '#FFFFFF') => ({ fill, around })
const rawWith = control => ({
  controls: [{ candidate: 0, count: 1, top: 0, ...control }],
  input: null
})

test('candidates close together share one window, far ones get their own, up to the cap', t => {
  const boxes = [
    { top: 100, bottom: 140 },
    null,
    { top: 300, bottom: 340 },
    { top: 2000, bottom: 2040 },
    { top: 5000, bottom: 5040 }
  ]
  t.deepEqual(planWindows(boxes, 800, 2), [
    { top: 0, candidates: [0, 2] },
    { top: 1800, candidates: [3] }
  ])
})

test('a fill is read only when both sides of the label agree', t => {
  const image = solidImage(100, 100, '#533AFD', [
    { left: 50, top: 0, right: 100, bottom: 100, hex: '#E6007A' }
  ])
  const points = [
    {
      inside: [
        [10, 50],
        [40, 50]
      ],
      around: [2, 50]
    },
    {
      inside: [
        [10, 50],
        [90, 50]
      ],
      around: null
    }
  ]
  t.deepEqual(readFills(image, 1, points, [0, 1]), { 0: { fill: '#533AFD', around: '#533AFD' } })
})

test('a fill the pixels contradict is replaced by what they show', t => {
  const { raw } = applyFills(
    rawWith({ background: '#533AFD' }),
    {},
    { base: { 0: shown('#0EA5E9') } },
    FORCED
  )
  t.is(raw.controls[0].background, '#0EA5E9')
})

test('a control whose pixels are its surroundings is not shown at all', t => {
  const { raw } = applyFills(
    rawWith({ background: '#533AFD' }),
    {},
    { base: { 0: shown('#FFFFFF', '#FFFFFF') } },
    FORCED
  )
  t.deepEqual(raw.controls, [])
})

test('a white or black sheen over the declared fill keeps the declared fill', t => {
  for (const sheen of ['#7561FD', '#422ECA']) {
    const { raw } = applyFills(
      rawWith({ background: '#533AFD' }),
      {},
      { base: { 0: shown(sheen) } },
      FORCED
    )
    t.is(raw.controls[0].background, '#533AFD', sheen)
  }
})

test('a translucent declared fill is never replaced by its blend', t => {
  const { raw } = applyFills(
    rawWith({ background: '#FFFFFFA6' }),
    {},
    { base: { 0: shown('#E8E8F0') } },
    FORCED
  )
  t.is(raw.controls[0].background, '#FFFFFFA6')
})

test('a hover the pixels show is reported even when the styles hide it', t => {
  const fills = {
    base: { 0: shown('#533AFD') },
    hover: { 0: shown('#E6007A') },
    focus: { 0: shown('#533AFD') }
  }
  const { states } = applyFills(rawWith({ background: '#533AFD' }), {}, fills, FORCED)
  t.deepEqual(states, { 0: { hover: { background: '#E6007A' } } })
})

test('a hover background the pixels never show is dropped, other changes stay', t => {
  const declared = {
    0: { hover: { background: '#E6007A', color: '#000000' }, focus: { background: '#E6007A' } }
  }
  const fills = {
    base: { 0: shown('#533AFD') },
    hover: { 0: shown('#533AFD') },
    focus: { 0: shown('#533AFD') }
  }
  const { states } = applyFills(rawWith({ background: '#533AFD' }), declared, fills, FORCED)
  t.deepEqual(states, { 0: { hover: { color: '#000000' } } })
})

test('a declared hover the pixels confirm is kept as declared', t => {
  const declared = { 0: { hover: { background: '#00000014' } } }
  const fills = { base: { 0: shown('#533AFD') }, hover: { 0: shown('#4C35E9') } }
  const { states } = applyFills(rawWith({ background: '#533AFD' }), declared, fills, FORCED)
  t.deepEqual(states, declared)
})

test('a candidate the pixels could not read keeps its declared states', t => {
  const declared = { 0: { hover: { background: '#4434D4' } } }
  const { raw, states } = applyFills(
    rawWith({ background: '#533AFD' }),
    declared,
    { base: {}, hover: {} },
    FORCED
  )
  t.deepEqual(states, declared)
  t.is(raw.controls[0].background, '#533AFD')
})
