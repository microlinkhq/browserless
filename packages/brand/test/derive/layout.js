'use strict'

const { default: test } = require('ava')

const deriveLayout = require('../../src/derive/layout')
const { raw } = require('./_fixture')
const { assertLinear } = require('../_linear')

test('spacing base is the coarsest grid within tolerance of the best fit', t => {
  const spacing = [
    [8, 40],
    [16, 30],
    [24, 24],
    [4, 4],
    [12, 2]
  ]
  t.is(deriveLayout.spacingBase(spacing), 8)
})

test('spacing falls back to a 4px base when 8 does not fit', t => {
  const spacing = [
    [4, 30],
    [12, 30],
    [8, 20],
    [6, 5]
  ]
  t.deepEqual(deriveLayout(raw({ spacing })).spacing, { base: 4, scale: [4, 8, 12] })
})

test('spacing base is null when no grid covers 60% of the values', t => {
  t.is(
    deriveLayout.spacingBase([
      [5.53, 10],
      [7.37, 10],
      [3, 5],
      [8, 5]
    ]),
    null
  )
})

test('pill radius becomes full and is kept out of the scale', t => {
  const radius = [
    [4, 10],
    ['full', 6],
    [8, 3]
  ]
  t.deepEqual(deriveLayout(raw({ radius })).radius, { scale: [4, 8], full: true })
})

test('shadows drop transparent placeholder layers and move the color last', t => {
  t.is(
    deriveLayout.normalizeShadow('transparent 0px 0px 0px 0px, #32325D1F 0px 16px 32px 0px'),
    '0 16px 32px 0 #32325D1F'
  )
  t.is(deriveLayout.normalizeShadow('#00000000 0px 0px 0px 0px'), null)
  t.is(deriveLayout.normalizeShadow('#FFFFFF14 0px 0px 0px 1px inset'), '0 0 0 1px inset #FFFFFF14')
})

test('shadows are deduplicated after normalizing', t => {
  const shadows = [
    ['#0000001A 0px 1px 2px 0px', 9],
    ['transparent 0px 0px 0px 0px, #0000001A 0px 1px 2px 0px', 4]
  ]
  t.deepEqual(deriveLayout(raw({ shadows })).shadows, ['0 1px 2px 0 #0000001A'])
})

test('maxWidth is the container width that governs the most area', t => {
  t.is(
    deriveLayout(
      raw({
        maxWidths: [
          [1266, 9e6],
          [1440, 1e5]
        ]
      })
    ).maxWidth,
    1266
  )
})

test('shadows keep at most five distinct values', t => {
  const shadows = Array.from({ length: 8 }, (_, index) => [
    `#0000001A 0px ${index + 1}px 2px 0px`,
    10 - index
  ])
  t.is(deriveLayout(raw({ shadows })).shadows.length, 5)
})

test('a shadow with thousands of layers normalizes in linear time', t => {
  assertLinear(t, scale => {
    const value = Array.from(
      { length: 50000 * scale },
      (_, index) => `#0000001A 0px ${index % 9}px 1px`
    ).join(', ')
    return () => deriveLayout(raw({ shadows: [[value, 1]] }))
  })
})

test('radius is full only when a pill radius was painted', t => {
  t.deepEqual(deriveLayout(raw({ radius: [[8, 3]] })).radius, { scale: [8], full: false })
  t.deepEqual(
    deriveLayout(
      raw({
        radius: [
          [8, 3],
          ['full', 1]
        ]
      })
    ).radius,
    { scale: [8], full: true }
  )
})
