'use strict'

const { default: test } = require('ava')

const createGoto = require('../../src')

const TIMEOUT = 30000
const POST_NAVIGATION_STEPS = 2

test('a navigation step gets 1/11 of the 2/3 of the timeout goto keeps for itself', t => {
  const { timeouts } = createGoto({ timeout: TIMEOUT })
  t.is(timeouts.navigationStep(TIMEOUT), 1818)
  t.is(timeouts.navigationStep(), 1818)
})

test('a post-navigation step gets 1/11 of the whole timeout', t => {
  const { timeouts } = createGoto({ timeout: TIMEOUT })
  t.is(timeouts.postNavigationStep(TIMEOUT), 2727)
  t.is(timeouts.postNavigationStep(), 2727)
})

test('two post-navigation steps fit in the time goto leaves after its own budget', t => {
  const { timeouts } = createGoto({ timeout: TIMEOUT })
  const leftAfterGoto = TIMEOUT - timeouts.base(TIMEOUT)
  t.true(POST_NAVIGATION_STEPS * timeouts.postNavigationStep(TIMEOUT) < leftAfterGoto)
})
