'use strict'

const { default: test } = require('ava')

const createFunctionWith = require('..')
const createRunFunction = require('../src/function')

const { pageAccessOf } = createFunctionWith
const { needsBrowser, needsBrowserFor } = createRunFunction

const UNPARSEABLE = '({ page }) => {'

const CONTENT = { content: async () => '<html>stub</html>' }

const noBrowser = () => {
  throw new Error('a browser should not start')
}

const browserStarts = t => async () => {
  t.pass()
  throw new Error('stop')
}

const DECISIONS = [
  ['() => 1', false],
  ['({ page }) => page.content()', false],
  ['({ page: tab }) => tab.content()', false],
  ['(input) => input.page.content()', false],
  ['(input) => input.page.content() && use(input.page)', true],
  ['({ page }) => page.title()', true],
  ['({ page }) => page.content() + page.title()', true],
  ['({ page }) => 1', true],
  ['({ page }) => page[method]()', true],
  ['({ page }) => inspect(page)', true],
  ['({ ...page }) => 1', true],
  ['({ page, response }) => page.content()', true],
  ['({ page }) => page.content() + page[method]()', true],
  ['({ page }) => page.content() && inspect(page)', true],
  ['({ page }) => { { const [...page] = []; return page.content() } }', true]
]

for (const [code, expected] of DECISIONS) {
  test(`${code} ${
    expected ? 'needs' : 'does not need'
  } a browser when only content is stubbed`, t => {
    const access = pageAccessOf(code)
    t.deepEqual(structuredClone(access), access)
    t.is(needsBrowserFor(access, CONTENT), expected)
    t.is(needsBrowser(code, CONTENT), expected)
  })
}

const withoutParsing = work => {
  const original = createRunFunction.isUsingPage
  createRunFunction.isUsingPage = () => {
    throw new Error('the code was parsed')
  }
  try {
    return work()
  } finally {
    createRunFunction.isUsingPage = original
  }
}

test('pageAccess creates a function from code it never parses', t => {
  const createFunction = createFunctionWith()
  t.teardown(() => createFunction.teardown())
  const pageAccess = pageAccessOf('({ page }) => page.content()')
  t.throws(() => createFunction(UNPARSEABLE, { hostPage: CONTENT }), { name: 'SyntaxError' })
  t.notThrows(() =>
    withoutParsing(() => createFunction(UNPARSEABLE, { pageAccess, hostPage: CONTENT }))
  )
})

test('pageAccess runs without Chromium when the call provides every method', async t => {
  const createFunction = createFunctionWith()
  t.teardown(() => createFunction.teardown())
  const code = '({ page }) => page.content()'
  const run = withoutParsing(() =>
    createFunction(code, {
      pageAccess: pageAccessOf(code),
      hostPage: CONTENT,
      getBrowserless: noBrowser
    })
  )
  const result = await run('https://example.com')
  t.true(result.isFulfilled)
  t.is(result.value, '<html>stub</html>')
})

test('pageAccess starts Chromium for a method the call does not provide', async t => {
  t.plan(2)
  const createFunction = createFunctionWith()
  t.teardown(() => createFunction.teardown())
  const code = '({ page }) => page.title()'
  const run = createFunction(code, {
    pageAccess: pageAccessOf(code),
    hostPage: CONTENT,
    getBrowserless: browserStarts(t)
  })
  await t.throwsAsync(run('https://example.com'))
})

test('usesPage takes precedence over pageAccess', async t => {
  const createFunction = createFunctionWith()
  t.teardown(() => createFunction.teardown())
  const code = '({ page }) => 1'
  const run = createFunction(code, {
    usesPage: false,
    pageAccess: pageAccessOf(code),
    getBrowserless: noBrowser
  })
  const result = await run('https://example.com')
  t.true(result.isFulfilled)
  t.is(result.value, 1)
})

test('pageAccess is not forwarded to the function', async t => {
  const createFunction = createFunctionWith()
  t.teardown(() => createFunction.teardown())
  const code = '(input) => Object.keys(input)'
  const result = await createFunction(code, {
    pageAccess: pageAccessOf(code),
    getBrowserless: noBrowser
  })('https://example.com')
  t.true(result.isFulfilled)
  t.false(result.value.includes('pageAccess'))
})
