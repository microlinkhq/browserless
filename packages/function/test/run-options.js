'use strict'

const { spawnSync } = require('child_process')
const { default: test } = require('ava')
const { browserTimeout } = require('@browserless/errors')

const browserlessFunction = require('..')()

const PAGE_URL = 'data:text/html,<title>default path</title>'
const SPAWN_TIMEOUT = 60000

const failWithProtocolError = `
  return { isFulfilled: false, value: protocolError({ message: 'Target closed' }) }
`

const resolveAfter = ms => `
  await new Promise(resolve => setTimeout(resolve, ${ms}))
  return { isFulfilled: true, value: 'late' }
`

const runDefaultPath = ({ attempt, fnOpts = {}, browserOpts = {} }) => {
  const script = `
    const Module = require('module')
    const originalLoad = Module._load
    const { protocolError } = require(${JSON.stringify(require.resolve('@browserless/errors'))})

    let attempts = 0
    Module._load = function (request, parent, isMain) {
      if (request === 'isolated-function') {
        return () => {
          const instance = () => async () => {
            attempts += 1
            ${attempt}
          }
          instance.teardown = async () => {}
          return instance
        }
      }
      return originalLoad(request, parent, isMain)
    }

    const browser = require(${JSON.stringify(require.resolve('browserless'))})(${JSON.stringify(
    browserOpts
  )})
    const browserlessFunction = require(${JSON.stringify(require.resolve('..'))})()
    const fn = browserlessFunction(({ page }) => page.title(), {
      getBrowserless: () => browser,
      ...${JSON.stringify(fnOpts)}
    })

    fn(${JSON.stringify(PAGE_URL)})
      .then(result => ({ value: result.value }), error => ({ code: error.code }))
      .then(async outcome => {
        await browser.close()
        process.stdout.write(JSON.stringify({ attempts, ...outcome }), () => process.exit())
      })
  `
  const { status, stdout, stderr, error } = spawnSync(process.execPath, ['-e', script], {
    encoding: 'utf8',
    timeout: SPAWN_TIMEOUT
  })
  if (error) throw error
  if (status !== 0) throw new Error(stderr)
  return JSON.parse(stdout)
}

test('retry: 0 runs a page function once on the default path', t => {
  t.deepEqual(runDefaultPath({ attempt: failWithProtocolError, fnOpts: { retry: 0 } }), {
    attempts: 1,
    code: 'EPROTOCOL'
  })
})

test('retry bounds the attempts on the default path', t => {
  t.deepEqual(runDefaultPath({ attempt: failWithProtocolError, fnOpts: { retry: 1 } }), {
    attempts: 2,
    code: 'EPROTOCOL'
  })
})

test('the default path retries twice when retry is not set', t => {
  t.deepEqual(runDefaultPath({ attempt: failWithProtocolError }), {
    attempts: 3,
    code: 'EPROTOCOL'
  })
})

test('timeout bounds the run on the default path, below the browserless timeout', t => {
  const { code } = runDefaultPath({
    attempt: resolveAfter(10000),
    fnOpts: { timeout: 3000 },
    browserOpts: { timeout: 30000 }
  })
  t.is(code, 'EBRWSRTIMEOUT')
})

test('timeout extends the run on the default path, above the browserless timeout', t => {
  t.deepEqual(
    runDefaultPath({
      attempt: resolveAfter(2000),
      fnOpts: { timeout: 10000 },
      browserOpts: { timeout: 1000 }
    }),
    { attempts: 1, value: 'late' }
  )
})

test('an omitted timeout on the default path keeps the browserless timeout', t => {
  const { code } = runDefaultPath({
    attempt: resolveAfter(10000),
    browserOpts: { timeout: 3000 }
  })
  t.is(code, 'EBRWSRTIMEOUT')
})

test('a zero timeout rejects at once on the default path, ignoring the browserless timeout', t => {
  const { code } = runDefaultPath({
    attempt: resolveAfter(2000),
    fnOpts: { timeout: 0 },
    browserOpts: { timeout: 4000 }
  })
  t.is(code, 'EBRWSRTIMEOUT')
})

const withFailingCleanup = withPage =>
  browserlessFunction(({ page }) => page.title(), {
    getBrowserless: async () => ({
      createContext: async () => ({
        withPage: () => withPage,
        destroyContext: async () => {
          throw new Error('the context never opened')
        }
      })
    })
  })

test('a failed context cleanup keeps the timeout of the default path', async t => {
  const fn = withFailingCleanup(async () => {
    throw browserTimeout({ timeout: 10 })
  })
  await t.throwsAsync(fn(PAGE_URL), { code: 'EBRWSRTIMEOUT' })
})

test('a failed context cleanup keeps the result of the default path', async t => {
  const fn = withFailingCleanup(async () => ({ isFulfilled: true, value: 'done' }))
  t.deepEqual(await fn(PAGE_URL), { isFulfilled: true, value: 'done' })
})

const noBrowser = {
  getBrowserless: () => {
    throw new Error('the browser was asked for')
  }
}

test('timeout rejects a function that never needs the browser', async t => {
  const fn = browserlessFunction(() => new Promise(resolve => setTimeout(resolve, 3000)), {
    ...noBrowser,
    timeout: 500
  })
  await t.throwsAsync(fn(PAGE_URL), { code: 'EBRWSRTIMEOUT' })
})

test('a function that never needs the browser resolves within its timeout', async t => {
  const fn = browserlessFunction(
    () => new Promise(resolve => setTimeout(() => resolve('late'), 200)),
    { ...noBrowser, timeout: 10000 }
  )
  const { isFulfilled, value } = await fn(PAGE_URL)
  t.deepEqual({ isFulfilled, value }, { isFulfilled: true, value: 'late' })
})

test('a zero timeout rejects at once a function that never needs the browser', async t => {
  const fn = browserlessFunction(() => new Promise(resolve => setTimeout(resolve, 3000)), {
    ...noBrowser,
    timeout: 0
  })
  await t.throwsAsync(fn(PAGE_URL), { code: 'EBRWSRTIMEOUT' })
})
