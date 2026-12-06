'use strict'

const { default: test } = require('ava')

const createRunFunction = require('../src/function')
const template = require('../src/template')

const spyOnIsUsingPage = () => {
  const original = template.isUsingPage
  const calls = []
  const spy = code => {
    calls.push(code)
    return original(code)
  }
  template.isUsingPage = spy
  createRunFunction.isUsingPage = spy
  const restore = () => {
    template.isUsingPage = original
    createRunFunction.isUsingPage = original
  }
  return { calls, restore }
}

const UNPARSEABLE = '({ page }) => {'

const run = async opts => {
  const spy = spyOnIsUsingPage()
  let program
  let options
  const fake = (source, vmOptions) => {
    program = source
    options = vmOptions
    return async () => ({ isFulfilled: true, value: null, profiling: { phases: {} } })
  }
  try {
    await createRunFunction(fake)({ url: 'https://example.com', code: '() => 1', ...opts })
  } finally {
    spy.restore()
  }
  return { calls: spy.calls, program, options }
}

const slotMention = { slotMention: () => '__ISOLATED_FUNCTION_SLOT__' }

for (const usesPage of [true, false]) {
  test(`usesPage ${usesPage} skips the parse and is honored`, async t => {
    const { calls, program } = await run({ usesPage, needsNetwork: usesPage })
    t.deepEqual(calls, [])
    t.is(program.includes('puppeteer'), usesPage)
  })
}

test('usesPage true skips the parse when the template is rebuilt', async t => {
  const { calls, program, options } = await run({
    usesPage: true,
    needsNetwork: true,
    extendPage: slotMention
  })
  t.deepEqual(calls, [])
  t.false('slot' in options)
  t.true(program.includes('puppeteer'))
  t.true(program.includes('() => 1'))
})

test('usesPage skips the parse that decides the default needsNetwork', async t => {
  const { calls } = await run({ usesPage: false })
  t.deepEqual(calls, [])
})

test('without usesPage the code is parsed', async t => {
  const { calls, program } = await run({ code: '({ page }) => page.title()', needsNetwork: true })
  t.true(calls.length > 0)
  t.true(calls.every(code => code === '({ page }) => page.title()'))
  t.true(program.includes('puppeteer'))
})

test('without usesPage the rebuilt template parses the code again', async t => {
  const { calls, options } = await run({
    code: '({ page }) => page.title()',
    extendPage: slotMention,
    needsNetwork: false
  })
  t.false('slot' in options)
  t.is(calls.length, 2)
})

test('usesPage is not forwarded to the isolate', async t => {
  const fake = () => async (url, endpoint, opts) => ({ isFulfilled: true, value: opts })
  const result = await createRunFunction(fake)({
    url: 'https://example.com',
    code: '() => 1',
    usesPage: false,
    needsNetwork: false
  })
  t.false('usesPage' in result.value)
})

test('a per-call code override is analyzed for its own code', async t => {
  const createFunction = require('..')()
  t.teardown(() => createFunction.teardown())
  const spy = spyOnIsUsingPage()
  try {
    const myFn = createFunction('() => 2', { usesPage: false })
    const result = await myFn('https://example.com', { code: '() => 3' })
    t.is(result.value, 3)
  } finally {
    spy.restore()
  }
  t.deepEqual(spy.calls, ['() => 3'])
})

test('the code the option was given for skips the parse', async t => {
  const createFunction = require('..')()
  t.teardown(() => createFunction.teardown())
  const spy = spyOnIsUsingPage()
  try {
    const myFn = createFunction('() => 2', { usesPage: false })
    const result = await myFn('https://example.com')
    t.is(result.value, 2)
  } finally {
    spy.restore()
  }
  t.deepEqual(spy.calls, [])
})

test('usesPage false runs code it never parses', async t => {
  await t.throwsAsync(run({ code: UNPARSEABLE }), { name: 'SyntaxError' })
  await t.notThrowsAsync(run({ code: UNPARSEABLE, usesPage: false }))
})

test('usesPage false creates a function from code it never parses', t => {
  const createFunction = require('..')()
  t.teardown(() => createFunction.teardown())
  t.throws(() => createFunction(UNPARSEABLE), { name: 'SyntaxError' })
  t.notThrows(() => createFunction(UNPARSEABLE, { usesPage: false }))
})

test('the code the option was given for skips the parse when the template is rebuilt', async t => {
  const createFunction = require('..')()
  t.teardown(() => createFunction.teardown())
  const spy = spyOnIsUsingPage()
  try {
    const myFn = createFunction('({ page }) => page.slotMention()', {
      usesPage: true,
      extendPage: slotMention
    })
    const result = await myFn('https://example.com')
    t.is(result.value, '__ISOLATED_FUNCTION_SLOT__')
  } finally {
    spy.restore()
  }
  t.deepEqual(spy.calls, [])
})

test('usesPage true still parses the code to decide whether Chromium starts', t => {
  const createFunction = require('..')()
  t.teardown(() => createFunction.teardown())
  t.throws(() => createFunction(UNPARSEABLE, { usesPage: true }), { name: 'SyntaxError' })
  t.notThrows(() => createFunction(UNPARSEABLE, { usesPage: true, needsBrowser: true }))
})
