'use strict'

const { default: test } = require('ava')

const runFunction = require('../src/function')
const template = require('../src/template')

const SLOT = '__ISOLATED_FUNCTION_SLOT__'

const noBrowser = {
  timeout: 120000,
  getBrowserless: async () => {
    throw new Error('browser should not start')
  }
}

const overrideBuildTemplate = (t, statement) => {
  const original = runFunction.buildTemplate
  const builds = []
  runFunction.buildTemplate = (code, options) => {
    builds.push(code)
    return original(code, options).replace('return (', `${statement}\n    return (`)
  }
  t.teardown(() => {
    runFunction.buildTemplate = original
  })
  return builds
}

test.serial('buildTemplate is the template builder', t => {
  t.is(runFunction.buildTemplate, template)
})

test.serial('the program a function runs is built through buildTemplate', async t => {
  const builds = overrideBuildTemplate(t, "page.ping = async () => 'overridden'")
  const createFunction = require('..')()

  const { isFulfilled, value } = await createFunction(({ page }) => page.ping(), {
    ...noBrowser,
    extendPage: { ping: 'pong' }
  })('https://example.com')

  t.deepEqual({ isFulfilled, value }, { isFulfilled: true, value: 'overridden' })
  t.deepEqual(builds, [SLOT])
})

test.serial('a direct run with no prebuilt source builds through buildTemplate', async t => {
  const builds = overrideBuildTemplate(t, "page.ping = async () => 'overridden'")
  const isolatedFunction =
    (program, { slot }) =>
      async () => ({
        isFulfilled: true,
        value: program.replace(SLOT, slot)
      })
  const code = '({ page }) => page.ping()'

  const { value } = await runFunction(isolatedFunction)({
    url: 'https://example.com',
    code,
    extendPage: { ping: 'pong' }
  })

  t.true(value.includes("page.ping = async () => 'overridden'"))
  t.deepEqual(builds, [SLOT])
})

test.serial(
  'the full build for an extendPage that mentions the slot goes through buildTemplate',
  async t => {
    const builds = overrideBuildTemplate(t, "page.marker = () => 'overridden'")
    const createFunction = require('..')()
    const code = ({ page }) => page.marker()

    const { isFulfilled, value } = await createFunction(code, {
      ...noBrowser,
      extendPage: {
        marker () {
          return '__ISOLATED_FUNCTION_SLOT__'
        }
      }
    })('https://example.com')

    t.deepEqual({ isFulfilled, value }, { isFulfilled: true, value: 'overridden' })
    t.deepEqual(builds, [SLOT, code.toString()])
  }
)
