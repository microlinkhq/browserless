'use strict'

const { default: test } = require('ava')

const createRunFunction = require('../src/function')

const UNPARSEABLE = '({ page }) => {'

const run = async opts => {
  let program
  let options
  const fake = (source, vmOptions) => {
    program = source
    options = vmOptions
    return async () => ({ isFulfilled: true, value: null, profiling: { phases: {} } })
  }
  await createRunFunction(fake)({ url: 'https://example.com', code: '() => 1', ...opts })
  return { program, options }
}

const slotMention = { slotMention: () => '__ISOLATED_FUNCTION_SLOT__' }

for (const usesPage of [true, false]) {
  test(`usesPage ${usesPage} is honored for code it never parses`, async t => {
    const { program } = await run({ code: UNPARSEABLE, usesPage, needsNetwork: usesPage })
    t.is(program.includes('puppeteer'), usesPage)
  })
}

test('usesPage true rebuilds the template around code it never parses', async t => {
  const { program, options } = await run({
    code: UNPARSEABLE,
    usesPage: true,
    needsNetwork: true,
    extendPage: slotMention
  })
  t.false('slot' in options)
  t.true(program.includes('puppeteer'))
  t.true(program.includes(UNPARSEABLE))
})

test('usesPage false runs code it never parses', async t => {
  await t.throwsAsync(run({ code: UNPARSEABLE }), { name: 'SyntaxError' })
  await t.notThrowsAsync(run({ code: UNPARSEABLE, usesPage: false }))
})

test('without usesPage the code decides whether the page is used', async t => {
  const { program } = await run({ code: '({ page }) => page.title()', needsNetwork: true })
  t.true(program.includes('puppeteer'))
})

test('without usesPage a rebuilt template still reads the code', async t => {
  const { options } = await run({
    code: '({ page }) => page.title()',
    extendPage: slotMention,
    needsNetwork: false
  })
  t.false('slot' in options)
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

const createReal = t => {
  const createFunction = require('..')()
  t.teardown(() => createFunction.teardown())
  return createFunction
}

test('a per-call code override is analyzed for its own code', async t => {
  const createFunction = createReal(t)
  const fn = createFunction('() => 2', { usesPage: false })

  t.is((await fn('https://example.com', { code: '() => 3' })).value, 3)
  await t.throwsAsync(fn('https://example.com', { code: UNPARSEABLE }), { name: 'SyntaxError' })
})

test('usesPage false creates a function from code it never parses', t => {
  const createFunction = createReal(t)
  t.throws(() => createFunction(UNPARSEABLE), { name: 'SyntaxError' })
  t.notThrows(() => createFunction(UNPARSEABLE, { usesPage: false }))
})

test('a function whose stubs mention the slot sentinel still runs', async t => {
  const createFunction = createReal(t)
  const result = await createFunction('({ page }) => page.slotMention()', {
    usesPage: true,
    extendPage: slotMention
  })('https://example.com')

  t.is(result.value, '__ISOLATED_FUNCTION_SLOT__')
})

test('usesPage true still parses the code to decide whether Chromium starts', t => {
  const createFunction = createReal(t)
  t.throws(() => createFunction(UNPARSEABLE, { usesPage: true }), { name: 'SyntaxError' })
  t.notThrows(() => createFunction(UNPARSEABLE, { usesPage: true, needsBrowser: true }))
})
