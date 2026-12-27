'use strict'

const { getBrowser } = require('@browserless/test')
const path = require('path')
const { default: test } = require('ava')

const browserlessFunction = require('..')()

const browserless = getBrowser()

const fileUrl = `file://${path.join(__dirname, './fixtures/example.html')}`

const LOOKALIKE = "throw new Error('Protocol error: my own message')"

const handOver = async t => {
  const context = await browserless.createContext()
  t.teardown(() => context.destroyContext())
  const page = await context.page('errors')
  await page.goto(fileUrl)
  let attempts = 0
  return {
    attempts: () => attempts,
    getPage: async () => {
      attempts++
      return { page }
    }
  }
}

test('a user error that looks like a protocol error is the function result', async t => {
  const result = await browserlessFunction(`() => { ${LOOKALIKE} }`, {
    getBrowserless: () => browserless
  })(fileUrl)

  t.false(result.isFulfilled)
  t.is(result.value.name, 'Error')
  t.is(result.value.message, 'Protocol error: my own message')
})

test('a throw in a timer of the function is the function result', async t => {
  const result = await browserlessFunction(
    "() => new Promise(() => setTimeout(() => { throw new Error('boom later') }, 10))",
    { getBrowserless: () => browserless }
  )(fileUrl)

  t.false(result.isFulfilled)
  t.is(result.value.name, 'Error')
  t.is(result.value.message, 'boom later')
})

test('a rejection the function does not handle is the function result', async t => {
  const result = await browserlessFunction(
    "() => new Promise(() => { Promise.reject(new Error('boom unhandled')) })",
    { getBrowserless: () => browserless }
  )(fileUrl)

  t.false(result.isFulfilled)
  t.is(result.value.name, 'Error')
  t.is(result.value.message, 'boom unhandled')
})

test('a lost page the function does not await is classified like one it awaits', async t => {
  const error = await t.throwsAsync(
    browserlessFunction(
      'async ({ page }) => { await page.close(); page.title(); await new Promise(() => {}) }',
      { getBrowserless: () => browserless, retry: 0, timeout: 120000 }
    )(fileUrl)
  )

  t.is(error.code, 'EBRWSRCONTEXTCONNRESET')
  t.false(error.result.isFulfilled)
  t.is(error.result.value.message, 'Execution context was destroyed')
})

test('a crash after the answer keeps its stack and is not retried as a lost page', async t => {
  let runs = 0

  const error = await t.throwsAsync(
    browserlessFunction(
      `async ({ page }) => {
        await page.countRun()
        await page.title()
        process.once('beforeExit', () => { throw new Error('Session closed. My own message') })
      }`,
      {
        getBrowserless: () => browserless,
        hostPage: { countRun: () => ++runs },
        retry: 1,
        timeout: 120000
      }
    )(fileUrl)
  )

  t.is(error.name, 'ChildProcessError')
  t.regex(error.message, /Error: Session closed\. My own message\n {4}at /)
  t.is(runs, 1)
})

test('a user error that looks like a protocol error is not retried', async t => {
  const { attempts, getPage } = await handOver(t)

  const result = await browserlessFunction(
    `async ({ page }) => { await page.title(); ${LOOKALIKE} }`,
    { getPage, retry: 2, timeout: 120000 }
  )(fileUrl)

  t.is(attempts(), 1)
  t.false(result.isFulfilled)
  t.is(result.value.name, 'Error')
  t.is(result.value.message, 'Protocol error: my own message')
})

test('a protocol error Puppeteer raised is classified and keeps the rejected result', async t => {
  const { attempts, getPage } = await handOver(t)

  const error = await t.throwsAsync(
    browserlessFunction(
      "async ({ page }) => { const session = await page.createCDPSession(); return session.send('Page.nope') }",
      { getPage, retry: 1, timeout: 120000 }
    )(fileUrl)
  )

  t.is(attempts(), 2)
  t.is(error.code, 'EPROTOCOL')
  t.false(error.result.isFulfilled)
  t.is(error.result.value.name, 'ProtocolError')
  t.regex(error.result.value.message, /^Protocol error \(Page\.nope\): /)
  t.true(!!error.result.profiling)
})

test('a destroyed context keeps its original message on the non-serialized result', async t => {
  const error = await t.throwsAsync(
    browserlessFunction('async ({ page }) => { await page.close(); return page.title() }', {
      getBrowserless: () => browserless,
      retry: 0,
      timeout: 120000
    })(fileUrl)
  )

  t.is(error.code, 'EBRWSRCONTEXTCONNRESET')
  t.false(error.result.isFulfilled)
  t.is(error.result.value.message, 'Execution context was destroyed')
  t.true(!!error.result.profiling)
  t.false(Object.keys(error).includes('result'))
})
