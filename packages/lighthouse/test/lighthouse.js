'use strict'

const { default: test } = require('ava')

const { isPerfMarkError } = require('../src/lighthouse')
const errors = require('@browserless/errors')

test('isPerfMarkError detects a timing mark cleared by an overlapping run', t => {
  t.true(isPerfMarkError(new Error('no known mark: lh:runner:gather')))
  t.true(isPerfMarkError(new Error('no known mark: lh:runner:audit')))
})

test('isPerfMarkError ignores unrelated errors', t => {
  t.false(isPerfMarkError(new Error('boom')))
  t.false(isPerfMarkError(undefined))
  t.false(isPerfMarkError({}))
})

const runWithLighthouseError = message => {
  const lighthousePath = require.resolve('lighthouse/core/index.cjs')
  const runnerPath = require.resolve('../src/lighthouse')
  const original = require.cache[lighthousePath]
  require.cache[lighthousePath] = {
    id: lighthousePath,
    filename: lighthousePath,
    loaded: true,
    exports: async () => {
      throw new Error(message)
    }
  }
  delete require.cache[runnerPath]
  try {
    return require('../src/lighthouse')({ config: { settings: {} } })
  } finally {
    delete require.cache[runnerPath]
    if (original) require.cache[lighthousePath] = original
    else delete require.cache[lighthousePath]
  }
}

test('a perf-mark failure is retried by withPage', async t => {
  const error = await t.throwsAsync(runWithLighthouseError('no known mark: lh:runner:gather'))
  t.true(errors.isRetryable(error))
})

test('any other lighthouse failure is not retried', async t => {
  const error = await t.throwsAsync(runWithLighthouseError('boom'))
  t.false(errors.isRetryable(error))
  t.is(error.message, 'boom')
})
