'use strict'

const { default: test } = require('ava')

const { dominantRgbAt, toRgb } = require('../../src/pixels/image')

const CHANNELS = 3

const grid = hexes => {
  const data = Buffer.alloc(hexes.length * CHANNELS)
  hexes.forEach((hex, index) => data.set(toRgb(hex), index * CHANNELS))
  return { data, width: 3, height: 3, channels: CHANNELS }
}

const RED = '#FF0000'
const BLUE = '#0000FF'
const GREEN = '#00FF00'

test('the dominant color around a point is the one most of its neighborhood paints', t => {
  const image = grid([BLUE, BLUE, BLUE, BLUE, RED, BLUE, BLUE, BLUE, BLUE])
  t.deepEqual(dominantRgbAt(image, 1, 1), toRgb(BLUE))
})

test('a neighborhood tie goes to the color of the point itself', t => {
  const image = grid([BLUE, BLUE, BLUE, BLUE, RED, RED, RED, RED, GREEN])
  t.deepEqual(dominantRgbAt(image, 1, 1), toRgb(RED))
})

test('a color the point shares is not taken over a neighborhood majority it does not reach', t => {
  const image = grid([BLUE, BLUE, BLUE, BLUE, RED, GREEN, GREEN, RED, GREEN])
  t.deepEqual(dominantRgbAt(image, 1, 1), toRgb(BLUE))
})
