'use strict'

const { default: test } = require('ava')

const createGoto = require('../../src')

const TIMEOUT = 30000

test('a navigation step gets 1/11 of the 2/3 of the timeout goto keeps for itself', t => {
  const { timeouts } = createGoto({ timeout: TIMEOUT })
  t.is(timeouts.navigationStep(TIMEOUT), 1818)
  t.is(timeouts.navigationStep(), 1818)
})

test('a post-navigation step gets 1/11 of the whole timeout, from the third goto leaves', t => {
  const { timeouts } = createGoto({ timeout: TIMEOUT })
  t.is(timeouts.postNavigationStep(TIMEOUT), 2727)
  t.is(timeouts.postNavigationStep(), 2727)
})

test('a post-navigation step fits in the time goto leaves after its own budget', t => {
  const { timeouts } = createGoto({ timeout: TIMEOUT })
  const leftAfterGoto = TIMEOUT - timeouts.base(TIMEOUT)
  t.true(2 * timeouts.postNavigationStep(TIMEOUT) < leftAfterGoto)
})
