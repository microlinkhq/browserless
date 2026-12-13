'use strict'

const { default: test } = require('ava')

const { growthOf } = require('./_linear')

const LINEAR_STEPS = 20000000
const QUADRATIC_SIDE = 6000

const spin = steps => {
  let sum = 0
  for (let step = 0; step < steps; step++) sum += step % 7
  return sum
}

test('work that grows with the input passes the growth check', t => {
  t.true(growthOf(scale => () => spin(LINEAR_STEPS * scale)).linear)
})

test('work that grows with the square of the input fails the growth check', t => {
  t.false(growthOf(scale => () => spin((QUADRATIC_SIDE * scale) ** 2)).linear)
})

test('work too fast to time passes the growth check', t => {
  t.true(growthOf(scale => () => spin(1000 * scale ** 4)).linear)
})

const NOISE_STEPS = LINEAR_STEPS * 10

test('a pause that hits only the first run is measured again before it fails the check', t => {
  const pausedOnce = scale => {
    let paused = scale === 1
    return () => {
      spin(LINEAR_STEPS * scale)
      if (!paused) {
        paused = true
        spin(NOISE_STEPS)
      }
    }
  }
  t.true(growthOf(pausedOnce).linear)
})

test('a pause on every run of the larger input still fails the check', t => {
  t.false(growthOf(scale => () => spin(LINEAR_STEPS * scale + (scale - 1) * NOISE_STEPS)).linear)
})

test('a pause that hits only the first run of the smaller input does not let quadratic work pass', t => {
  const pausedFirst = scale => {
    let paused = scale !== 1
    return () => {
      spin((QUADRATIC_SIDE * scale) ** 2)
      if (!paused) {
        paused = true
        spin(2 * QUADRATIC_SIDE ** 2)
      }
    }
  }
  t.false(growthOf(pausedFirst).linear)
})
