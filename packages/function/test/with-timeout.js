'use strict'

const { default: test } = require('ava')

const withTimeout = require('../src/with-timeout')

const NEVER = new Promise(() => {})

test('a zero budget rejects with the timeout error', async t => {
  const error = await t.throwsAsync(withTimeout(NEVER, 0))
  t.is(error.name, 'TimeoutError')
  t.is(error.message, 'Promise timed out after 0 milliseconds')
})

test('a zero budget runs the fallback', async t => {
  const error = new Error('fallback')
  t.is(
    await t.throwsAsync(
      withTimeout(NEVER, 0, () => {
        throw error
      })
    ),
    error
  )
  t.is(await withTimeout(NEVER, 0, () => 'fallback'), 'fallback')
})

test('a NaN budget rejects with the timeout error', async t => {
  const error = await t.throwsAsync(withTimeout(NEVER, NaN))
  t.is(error.name, 'TimeoutError')
  t.is(error.message, 'Promise timed out after NaN milliseconds')
})

test('a positive budget rejects with the timeout error', async t => {
  const error = await t.throwsAsync(withTimeout(NEVER, 5))
  t.is(error.name, 'TimeoutError')
  t.is(error.message, 'Promise timed out after 5 milliseconds')
})

test('a promise settling within the budget wins', async t => {
  t.is(await withTimeout(Promise.resolve('value'), 0), 'value')
  t.is(await withTimeout(Promise.resolve('value'), 1000, () => 'fallback'), 'value')
  const error = new Error('rejected')
  t.is(await t.throwsAsync(withTimeout(Promise.reject(error), 1000)), error)
})

test('an infinite budget never times out', async t => {
  t.is(await withTimeout(Promise.resolve('value'), Infinity), 'value')
})

test('an invalid budget rejects with a TypeError', async t => {
  for (const budget of [-1, undefined, null, '1000']) {
    await t.throwsAsync(withTimeout(NEVER, budget), { instanceOf: TypeError })
  }
})
