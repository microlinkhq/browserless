'use strict'

const { default: test } = require('ava')
const { createRequire } = require('module')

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

const lighthouseRequire = createRequire(require.resolve('lighthouse/core/index.cjs'))
const debug = lighthouseRequire('debug')
const { default: Log } = lighthouseRequire('./lib/lighthouse-logger.js')

const withHostNamespaces = (t, namespaces) => {
  const hostNamespaces = debug.namespaces
  debug.enable(namespaces)
  t.teardown(() => debug.enable(hostNamespaces))
}

const runAtLevel = level => {
  const lighthousePath = require.resolve('lighthouse/core/index.cjs')
  const runnerPath = require.resolve('../src/lighthouse')
  const original = require.cache[lighthousePath]
  require.cache[lighthousePath] = {
    id: lighthousePath,
    filename: lighthousePath,
    loaded: true,
    exports: async () => {
      Log.setLevel(level)
      return { lhr: {} }
    }
  }
  delete require.cache[runnerPath]
  try {
    return require('../src/lighthouse')({ config: { settings: { output: 'json' } } })
  } finally {
    delete require.cache[runnerPath]
    if (original) require.cache[lighthousePath] = original
    else delete require.cache[lighthousePath]
  }
}

test('a run at any level keeps the host debug namespaces', async t => {
  withHostNamespaces(t, 'host,other:*')
  for (const level of ['silent', 'error', 'warn', 'info', 'verbose']) {
    await runAtLevel(level)
    t.true(debug('host').enabled, level)
    t.true(debug('other:thing').enabled, level)
    t.false(debug('unrelated').enabled, level)
  }
})

test('the run level still decides which lighthouse namespaces log', async t => {
  withHostNamespaces(t, 'host')
  await runAtLevel('error')
  t.false(debug('LH:status').enabled)
  await runAtLevel('verbose')
  t.true(debug('LH:status').enabled)
  await runAtLevel('silent')
  t.false(debug('LH:status').enabled)
})

test('repeated runs do not pile up lighthouse namespaces', async t => {
  withHostNamespaces(t, 'host')
  await runAtLevel('error')
  const once = debug.namespaces
  await runAtLevel('error')
  t.is(debug.namespaces, once)
})

test('a host that changes its namespaces between runs keeps the new ones', async t => {
  withHostNamespaces(t, 'host')
  await runAtLevel('error')
  debug.enable('changed')
  await runAtLevel('error')
  t.true(debug('changed').enabled)
  t.false(debug('host').enabled)
})

test('lighthouse namespaces the host carries over do not override the run level', async t => {
  withHostNamespaces(t, 'host app:LH:job -LH:*')
  await runAtLevel('error')
  debug.enable(`${debug.namespaces},added`)
  await runAtLevel('verbose')
  t.true(debug('LH:status').enabled)
  t.true(debug('host').enabled)
  t.true(debug('app:LH:job').enabled)
  t.true(debug('added').enabled)
})

test('a host without namespaces gets only the lighthouse ones', async t => {
  withHostNamespaces(t, undefined)
  await runAtLevel('verbose')
  t.true(debug('LH:status').enabled)
  t.false(debug('host').enabled)
})
