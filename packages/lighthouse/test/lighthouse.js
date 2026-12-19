'use strict'

const { default: test } = require('ava')
const { createRequire } = require('module')
const { EventEmitter } = require('events')

const { isPerfMarkError } = require('../src/lighthouse')
const errors = require('@browserless/errors')

const openPage = () => {
  const page = new EventEmitter()
  page.closed = false
  page.isClosed = () => page.closed
  page.close = () => {
    page.closed = true
    page.emit('close')
  }
  return page
}

test('isPerfMarkError detects a timing mark cleared by an overlapping run', t => {
  t.true(isPerfMarkError(new Error('no known mark: lh:runner:gather')))
  t.true(isPerfMarkError(new Error('no known mark: lh:runner:audit')))
})

test('isPerfMarkError ignores unrelated errors', t => {
  t.false(isPerfMarkError(new Error('boom')))
  t.false(isPerfMarkError(undefined))
  t.false(isPerfMarkError({}))
})

const withScriptedLighthouse = script => {
  const lighthousePath = require.resolve('lighthouse/core/index.cjs')
  const runnerPath = require.resolve('../src/lighthouse')
  const original = require.cache[lighthousePath]
  require.cache[lighthousePath] = {
    id: lighthousePath,
    filename: lighthousePath,
    loaded: true,
    exports: script
  }
  delete require.cache[runnerPath]
  const run = require('../src/lighthouse')
  delete require.cache[runnerPath]
  if (original) require.cache[lighthousePath] = original
  else delete require.cache[lighthousePath]
  return (url, page = openPage(), signal = new AbortController().signal) =>
    run({ url, config: { settings: { output: 'json' } }, page, signal })
}

const runWithLighthouseError = message =>
  withScriptedLighthouse(async () => {
    throw new Error(message)
  })('url')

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

const runAtLevel = level =>
  withScriptedLighthouse(async () => {
    Log.setLevel(level)
    return { lhr: {} }
  })('url')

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

const deferred = () => {
  let resolve
  const promise = new Promise(_resolve => (resolve = _resolve))
  return { promise, resolve }
}

test.serial('a run starts only once the run before it settles', async t => {
  const events = []
  const first = deferred()
  const run = withScriptedLighthouse(async url => {
    events.push(`start ${url}`)
    if (url === 'first') await first.promise
    events.push(`end ${url}`)
    return { lhr: url }
  })
  const firstRun = run('first')
  const secondRun = run('second')
  await new Promise(resolve => setImmediate(resolve))
  t.deepEqual(events, ['start first'])
  first.resolve()
  t.deepEqual(await Promise.all([firstRun, secondRun]), ['first', 'second'])
  t.deepEqual(events, ['start first', 'end first', 'start second', 'end second'])
})

test.serial('copies of this module sharing one Lighthouse take turns too', async t => {
  const started = []
  const first = deferred()
  const script = async url => {
    started.push(url)
    if (url === 'first') await first.promise
    return { lhr: url }
  }
  const runs = [withScriptedLighthouse(script)('first'), withScriptedLighthouse(script)('second')]
  await new Promise(resolve => setImmediate(resolve))
  t.deepEqual(started, ['first'])
  first.resolve()
  t.deepEqual(await Promise.all(runs), ['first', 'second'])
})

test.serial('a settled run stops listening to its page', async t => {
  const run = withScriptedLighthouse(async url => ({ lhr: url }))
  const page = openPage()
  await run('first', page)
  t.is(page.listenerCount('close'), 0)
})

test.serial('a run that settles within the grace clears its timer', async t => {
  const { setTimeout: realSetTimeout, clearTimeout: realClearTimeout } = global
  const graceTimers = new Set()
  t.teardown(() =>
    Object.assign(global, { setTimeout: realSetTimeout, clearTimeout: realClearTimeout })
  )
  global.setTimeout = (fn, ms) => {
    const timer = realSetTimeout(fn, ms)
    if (ms === 5000) graceTimers.add(timer)
    return timer
  }
  global.clearTimeout = timer => {
    graceTimers.delete(timer)
    realClearTimeout(timer)
  }
  const page = openPage()
  const run = withScriptedLighthouse(async url => {
    page.close()
    return { lhr: url }
  })
  await run('first', page)
  await new Promise(resolve => setImmediate(resolve))
  t.is(graceTimers.size, 0)
})

test.serial('a failed run lets the next one start', async t => {
  const run = withScriptedLighthouse(async url => {
    if (url === 'first') throw new Error('boom')
    return { lhr: url }
  })
  const [first, second] = await Promise.allSettled([run('first'), run('second')])
  t.is(first.reason.message, 'boom')
  t.is(second.value, 'second')
})

test.serial(
  'an abandoned run that never settles holds the next one for the grace only',
  async t => {
    const keepAlive = setInterval(() => {}, 1000)
    t.teardown(() => clearInterval(keepAlive))
    const abandonedPage = openPage()
    const run = withScriptedLighthouse(async url => {
      if (url === 'abandoned') return new Promise(() => {})
      return { lhr: url }
    })
    run('abandoned', abandonedPage)
    const next = run('next')
    let started = false
    next.then(() => (started = true))
    await new Promise(resolve => setTimeout(resolve, 100))
    t.false(started)
    const closedAt = Date.now()
    abandonedPage.close()
    t.is(await next, 'next')
    t.true(Date.now() - closedAt >= 4900)
  }
)

test.serial('a run whose page closed while it waited never starts', async t => {
  const first = deferred()
  const started = []
  const run = withScriptedLighthouse(async url => {
    started.push(url)
    if (url === 'first') await first.promise
    return { lhr: url }
  })
  const waitingPage = openPage()
  const firstRun = run('first')
  const waiting = run('waiting', waitingPage)
  waitingPage.close()
  first.resolve()
  await firstRun
  const error = await t.throwsAsync(waiting)
  t.is(error.code, 'EBRWSRCONTEXTCONNRESET')
  t.is(await run('later'), 'later')
  t.deepEqual(started, ['first', 'later'])
})

test.serial('a run whose call ended while it waited never starts', async t => {
  const first = deferred()
  const started = []
  const run = withScriptedLighthouse(async url => {
    started.push(url)
    if (url === 'first') await first.promise
    return { lhr: url }
  })
  const call = new AbortController()
  const firstRun = run('first')
  const waiting = run('waiting', openPage(), call.signal)
  call.abort()
  first.resolve()
  await firstRun
  const error = await t.throwsAsync(waiting)
  t.is(error.code, 'EBRWSRCONTEXTCONNRESET')
  t.is(await run('later'), 'later')
  t.deepEqual(started, ['first', 'later'])
})

test.serial('an ended call holds the next one for the grace only, page still open', async t => {
  const keepAlive = setInterval(() => {}, 1000)
  t.teardown(() => clearInterval(keepAlive))
  const call = new AbortController()
  const run = withScriptedLighthouse(async url => {
    if (url === 'abandoned') return new Promise(() => {})
    return { lhr: url }
  })
  run('abandoned', openPage(), call.signal)
  const next = run('next')
  await new Promise(resolve => setImmediate(resolve))
  const endedAt = Date.now()
  call.abort()
  t.is(await next, 'next')
  t.true(Date.now() - endedAt >= 4900)
})

test.serial('the grace starts once, at the first sign the run is abandoned', async t => {
  const keepAlive = setInterval(() => {}, 1000)
  t.teardown(() => clearInterval(keepAlive))
  const call = new AbortController()
  const page = openPage()
  const run = withScriptedLighthouse(async url => {
    if (url === 'abandoned') return new Promise(() => {})
    return { lhr: url }
  })
  run('abandoned', page, call.signal)
  const next = run('next')
  await new Promise(resolve => setImmediate(resolve))
  const endedAt = Date.now()
  call.abort()
  await new Promise(resolve => setTimeout(resolve, 2000))
  page.close()
  t.is(await next, 'next')
  t.true(Date.now() - endedAt < 6500)
})

test.serial('a call that rejects with its page open never starts its queued run', async t => {
  const lighthousePath = require.resolve('lighthouse/core/index.cjs')
  const original = require.cache[lighthousePath]
  const fresh = ['../src', '../src/lighthouse'].map(path => require.resolve(path))
  const first = deferred()
  const started = []
  require.cache[lighthousePath] = {
    id: lighthousePath,
    filename: lighthousePath,
    loaded: true,
    exports: async url => {
      started.push(url)
      if (url === 'first') await first.promise
      return { lhr: url }
    }
  }
  fresh.forEach(path => delete require.cache[path])
  const createLighthouse = require('../src')
  fresh.forEach(path => delete require.cache[path])
  if (original) require.cache[lighthousePath] = original
  else delete require.cache[lighthousePath]

  let queued
  const lighthouseWith = settle =>
    createLighthouse(async () => ({
      withPage: fn => () => settle(fn(openPage())())
    }))
  const timedOut = lighthouseWith(running => {
    queued = running
    return Promise.reject(new Error('timeout'))
  })
  const completed = lighthouseWith(running => running)

  const firstCall = completed('first')
  await new Promise(resolve => setImmediate(resolve))
  await t.throwsAsync(timedOut('second'), { message: 'timeout' })
  first.resolve()
  await firstCall
  await t.throwsAsync(queued)
  t.deepEqual(started, ['first'])
})
