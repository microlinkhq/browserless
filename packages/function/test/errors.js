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

const LOST_PAGE_MESSAGES = [
  'Session closed',
  'Connection closed',
  'frame was detached',
  'Execution context was destroyed'
]

for (const message of LOST_PAGE_MESSAGES) {
  test(`a user error worded like a lost page (${message}) is the function result, run once`, async t => {
    const { attempts, getPage } = await handOver(t)

    const result = await browserlessFunction(
      `async ({ page }) => { await page.title(); throw new Error(${JSON.stringify(message)}) }`,
      { getPage, retry: 2, timeout: 120000 }
    )(fileUrl)

    t.is(attempts(), 1)
    t.false(result.isFulfilled)
    t.is(result.value.name, 'Error')
    t.is(result.value.message, message)
  })
}

test('a user error worded like a lost page from a helper of the function is its result', async t => {
  const result = await browserlessFunction(
    "() => { const fail = () => { throw new Error('Session closed') }; fail() }",
    { getBrowserless: () => browserless, retry: 2 }
  )(fileUrl)

  t.false(result.isFulfilled)
  t.is(result.value.message, 'Session closed')
})

test('a lost page Puppeteer raised and the function rethrew is still classified', async t => {
  const error = await t.throwsAsync(
    browserlessFunction(
      'async ({ page }) => { await page.close(); try { await page.title() } catch (error) { throw error } }',
      { getBrowserless: () => browserless, retry: 0, timeout: 120000 }
    )(fileUrl)
  )

  t.is(error.code, 'EBRWSRCONTEXTCONNRESET')
})
