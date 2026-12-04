'use strict'

const { default: test } = require('ava')

const createRunFunction = require('../src/function')
const template = require('../src/template')

const spyOnIsUsingPage = () => {
  const original = template.isUsingPage
  const calls = []
  template.isUsingPage = code => {
    calls.push(code)
    return original(code)
  }
  return { calls, restore: () => (template.isUsingPage = original) }
}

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
