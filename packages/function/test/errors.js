'use strict'

const { getBrowser } = require('@browserless/test')
const path = require('path')
const { default: test } = require('ava')

const browserlessFunction = require('..')()
const { isThrownByFunction } = require('../src/protocol-error')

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
  'Execution context was destroyed',
  'Execution context is not available in detached frame',
  'Attempted to use detached Frame',
  'not attached to an active page',
  'Cannot find context with specified id',
  'waitForFunction failed: frame got detached',
  'Waiting failed: frame detached',
  'Protocol error (Target.createTarget): Failed to find browser context with id',
  'Protocol error (Page.captureScreenshot): Target closed',
  'Requesting main frame too early',
  'Evaluation failed: nope',
  'Cannot read properties of undefined',
  'foo is not defined'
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

test('a user error worded like a missing supplied page is the function result, run once', async t => {
  const { attempts, getPage } = await handOver(t)

  const result = await browserlessFunction(
    'async ({ page }) => { await page.title(); throw new Error("Could not resolve the supplied page") }',
    { getPage, retry: 2, timeout: 120000 }
  )(fileUrl)

  t.is(attempts(), 1)
  t.false(result.isFulfilled)
  t.is(result.value.message, 'Could not resolve the supplied page')
})

test('an unnamed function expression that needs a full build keeps its own throw', async t => {
  const result = await browserlessFunction(
    'async function () { require("lodash"); throw new Error("Session closed") }',
    { getBrowserless: () => browserless, retry: 2, usesPage: false }
  )('https://example.com')

  t.false(result.isFulfilled)
  t.is(result.value.message, 'Session closed')
})

test('a user error worded like a lost page from a helper of the function is its result', async t => {
  const result = await browserlessFunction(
    "() => { const fail = () => { throw new Error('Session closed') }; fail() }",
    { getBrowserless: () => browserless, retry: 2 }
  )(fileUrl)

  t.false(result.isFulfilled)
  t.is(result.value.message, 'Session closed')
})

test('a user error whose message contains a stack line is the function result', async t => {
  const result = await browserlessFunction(
    "() => { throw new Error('Session closed\\n    at x (y.js:1:1)') }",
    { getBrowserless: () => browserless, retry: 2 }
  )(fileUrl)

  t.false(result.isFulfilled)
  t.is(result.value.message, 'Session closed\n    at x (y.js:1:1)')
})

test('a user error worded like a lost page thrown as a string is the function result', async t => {
  const result = await browserlessFunction("() => { throw 'Session closed' }", {
    getBrowserless: () => browserless,
    retry: 2
  })(fileUrl)

  t.false(result.isFulfilled)
  t.is(result.value.message, 'Non-error value: Session closed')
})

test('a user error worded like a lost page thrown as a plain object is the function result', async t => {
  const result = await browserlessFunction("() => { throw { message: 'Session closed' } }", {
    getBrowserless: () => browserless,
    retry: 2
  })(fileUrl)

  t.false(result.isFulfilled)
  t.is(result.value.message, 'Session closed')
})

test('a user error whose stack was removed is the function result', async t => {
  const result = await browserlessFunction(
    "() => { const error = new Error('Session closed'); delete error.stack; throw error }",
    { getBrowserless: () => browserless, retry: 2 }
  )(fileUrl)

  t.false(result.isFulfilled)
  t.is(result.value.message, 'Session closed')
})

test('a user error thrown with no stack frames is the function result', async t => {
  const result = await browserlessFunction(
    "() => { Error.stackTraceLimit = 0; throw new Error('Session closed') }",
    { getBrowserless: () => browserless, retry: 2 }
  )(fileUrl)

  t.false(result.isFulfilled)
  t.is(result.value.message, 'Session closed')
})

test('a user error worded like a lost page on a full build is the function result', async t => {
  const result = await browserlessFunction(
    "() => { require('lodash'); throw new Error('Session closed') }",
    {
      getBrowserless: () => browserless,
      retry: 2,
      vmOpts: { allow: { dependencies: ['lodash'] } }
    }
  )(fileUrl)

  t.false(result.isFulfilled)
  t.is(result.value.message, 'Session closed')
})

test('a user error worded like a lost page after a dynamic import is the function result', async t => {
  const result = await browserlessFunction(
    "async () => { await import('node:fs'); throw new Error('Session closed') }",
    { getBrowserless: () => browserless, retry: 2 }
  )(fileUrl)

  t.false(result.isFulfilled)
  t.is(result.value.message, 'Session closed')
})

test('a user error worded like a lost page when extendPage mentions the slot is the function result', async t => {
  const result = await browserlessFunction(
    "({ page }) => { page.slotMention(); throw new Error('Session closed') }",
    {
      getBrowserless: () => browserless,
      retry: 2,
      extendPage: { slotMention: () => '__ISOLATED_FUNCTION_SLOT__' }
    }
  )(fileUrl)

  t.false(result.isFulfilled)
  t.is(result.value.message, 'Session closed')
})

test('a shell build leaves the template url out of the function scope', async t => {
  const result = await browserlessFunction('() => typeof url', {
    getBrowserless: () => browserless,
    usesPage: false
  })('https://example.com')

  t.is(result.value, 'undefined')
})

test('a full build keeps the template url in the function scope', async t => {
  const result = await browserlessFunction(
    "async () => { await import('node:fs'); return typeof url }",
    { getBrowserless: () => browserless, usesPage: false }
  )('https://example.com')

  t.is(result.value, 'string')
})

test('a lost page Puppeteer raised on a full build is still classified', async t => {
  const error = await t.throwsAsync(
    browserlessFunction(
      "async ({ page }) => { await import('node:fs'); await page.close(); return page.title() }",
      { getBrowserless: () => browserless, retry: 0, timeout: 120000 }
    )(fileUrl)
  )

  t.is(error.code, 'EBRWSRCONTEXTCONNRESET')
})

test('a user error worded like a lost page after require of a builtin the shell does not keep is the function result', async t => {
  const result = await browserlessFunction(
    "() => { require('assert'); throw new Error('Session closed') }",
    { getBrowserless: () => browserless, retry: 2 }
  )(fileUrl)

  t.false(result.isFulfilled)
  t.is(result.value.message, 'Session closed')
})

test('a call-time esbuild plugin still leaves a user error as the function result', async t => {
  const result = await browserlessFunction("() => { throw new Error('Session closed') }", {
    getBrowserless: () => browserless,
    retry: 2
  })(fileUrl, {
    vmOpts: { esbuild: { plugins: [{ name: 'probe', setup () {} }] } }
  })

  t.false(result.isFulfilled)
  t.is(result.value.message, 'Session closed')
})

test('a lost keyboard call Puppeteer raised after the function cleared stack frames is still classified', async t => {
  const error = await t.throwsAsync(
    browserlessFunction(
      'async ({ page }) => { Error.stackTraceLimit = 0; await page.close(); return page.keyboard.press("a") }',
      { getBrowserless: () => browserless, retry: 0, timeout: 120000 }
    )(fileUrl)
  )

  t.is(error.code, 'EBRWSRCONTEXTCONNRESET')
})

test('a lost mouse call Puppeteer raised after the function cleared stack frames is still classified', async t => {
  const error = await t.throwsAsync(
    browserlessFunction(
      'async ({ page }) => { Error.stackTraceLimit = 0; await page.close(); return page.mouse.click(0, 0) }',
      { getBrowserless: () => browserless, retry: 0, timeout: 120000 }
    )(fileUrl)
  )

  t.is(error.code, 'EBRWSRCONTEXTCONNRESET')
})

test('a lost element handle Puppeteer raised after the function cleared stack frames is still classified', async t => {
  const error = await t.throwsAsync(
    browserlessFunction(
      'async ({ page }) => { const element = await page.$("html"); Error.stackTraceLimit = 0; await page.close(); return element.click() }',
      { getBrowserless: () => browserless, retry: 0, timeout: 120000 }
    )(fileUrl)
  )

  t.is(error.code, 'EBRWSRCONTEXTCONNRESET')
})

test('a lost frame from frames Puppeteer raised after the function cleared stack frames is still classified', async t => {
  const error = await t.throwsAsync(
    browserlessFunction(
      'async ({ page }) => { const frame = page.frames()[0]; Error.stackTraceLimit = 0; await page.close(); return frame.title() }',
      { getBrowserless: () => browserless, retry: 0, timeout: 120000 }
    )(fileUrl)
  )

  t.is(error.code, 'EBRWSRCONTEXTCONNRESET')
})

test('a lost frame Puppeteer raised after the function cleared stack frames is still classified', async t => {
  const error = await t.throwsAsync(
    browserlessFunction(
      'async ({ page }) => { Error.stackTraceLimit = 0; await page.close(); return page.mainFrame().title() }',
      { getBrowserless: () => browserless, retry: 0, timeout: 120000 }
    )(fileUrl)
  )

  t.is(error.code, 'EBRWSRCONTEXTCONNRESET')
})

test('a lost page Puppeteer raised after the function cleared stack frames is still classified', async t => {
  const error = await t.throwsAsync(
    browserlessFunction(
      'async ({ page }) => { Error.stackTraceLimit = 0; await page.close(); return page.title() }',
      { getBrowserless: () => browserless, retry: 0, timeout: 120000 }
    )(fileUrl)
  )

  t.is(error.code, 'EBRWSRCONTEXTCONNRESET')
})

test('a user error worded like a lost page after import.meta is the function result', async t => {
  const result = await browserlessFunction(
    "() => { void import.meta.url; throw new Error('Session closed') }",
    { getBrowserless: () => browserless, retry: 2, usesPage: false }
  )('https://example.com')

  t.false(result.isFulfilled)
  t.is(result.value.message, 'Session closed')
})

test('a user error worded like a lost page after a mentioned esbuild define is the function result', async t => {
  const result = await browserlessFunction(
    "() => { void DEFINED; throw new Error('Session closed') }",
    {
      getBrowserless: () => browserless,
      retry: 2,
      usesPage: false,
      vmOpts: { esbuild: { define: { DEFINED: '1' } } }
    }
  )('https://example.com')

  t.false(result.isFulfilled)
  t.is(result.value.message, 'Session closed')
})

test('a user error worded like a lost page after a dynamic require is the function result', async t => {
  const result = await browserlessFunction(
    "() => { const name = 'fs'; require(name); throw new Error('Session closed') }",
    { getBrowserless: () => browserless, retry: 2, usesPage: false }
  )('https://example.com')

  t.false(result.isFulfilled)
  t.is(result.value.message, 'Session closed')
})

test('a page call that returns nothing still succeeds', async t => {
  const result = await browserlessFunction(
    'async ({ page }) => page.setDefaultTimeout(1000) === undefined && page.setDefaultNavigationTimeout(1000) === undefined',
    { getBrowserless: () => browserless, timeout: 120000 }
  )(fileUrl)

  t.true(result.isFulfilled)
  t.true(result.value)
})

test('a page call restores the stack limit the function set', async t => {
  const result = await browserlessFunction(
    'async ({ page }) => { Error.stackTraceLimit = 0; await page.title(); return Error.stackTraceLimit }',
    { getBrowserless: () => browserless, timeout: 120000 }
  )(fileUrl)

  t.true(result.isFulfilled)
  t.is(result.value, 0)
})

test('an error whose stack is not a string is not treated as a function throw', t => {
  t.false(isThrownByFunction({ name: 'Error', message: 'Session closed', stack: 1 }))
  t.true(
    isThrownByFunction({ name: 'Error', message: 'Session closed', stack: 'Error: Session closed' })
  )
})

test('an error whose message is not a string still reads its stack frames', t => {
  t.false(
    isThrownByFunction({
      name: 'Error',
      message: 1,
      stack: 'Error\n    at Page.title (puppeteer.js:1:1)'
    })
  )
})

test('an error whose message is absent from its stack still reads its stack frames', t => {
  t.false(
    isThrownByFunction({
      name: 'Error',
      message: 'a message that is not in this stack and is long enough to cover the frame',
      stack: 'Error: Session closed\n    at Page.title (puppeteer.js:1:1)'
    })
  )
})

test('a NonError is a function throw even when its stack names another frame', t => {
  t.true(
    isThrownByFunction({
      name: 'NonError',
      message: 'Non-error value: Session closed',
      stack: 'NonError: Non-error value: Session closed\n    at host (host.js:1:1)'
    })
  )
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
