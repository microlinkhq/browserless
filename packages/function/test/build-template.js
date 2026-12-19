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

test.serial('a direct run marks a full build in the source it compiles', async t => {
  const optionsSeen = []
  const original = runFunction.buildTemplate
  runFunction.buildTemplate = (code, options) => {
    optionsSeen.push(options?.fullBuild)
    return original(code, options)
  }
  t.teardown(() => {
    runFunction.buildTemplate = original
  })

  const isolatedFunction = program => async () => ({ isFulfilled: true, value: program })
  const { value } = await runFunction(isolatedFunction)({
    url: 'https://example.com',
    code: "() => require('lodash')",
    usesPage: false
  })

  t.true(optionsSeen[0])
  t.true(value.includes('if (!true || typeof require'))
})

test.serial('a prebuilt full build is marked before the function runs', async t => {
  const optionsSeen = []
  const original = runFunction.buildTemplate
  runFunction.buildTemplate = (code, options) => {
    optionsSeen.push(options?.fullBuild)
    return original(code, options)
  }
  t.teardown(() => {
    runFunction.buildTemplate = original
  })

  const createFunction = require('..')()
  await createFunction("() => require('lodash')", {
    ...noBrowser,
    usesPage: false,
    retry: 0,
    vmOpts: { allow: { dependencies: ['lodash'] } }
  })('https://example.com')

  t.true(optionsSeen[0])
})

test.serial('a prebuilt source that already matches the full build is not rebuilt', async t => {
  const builds = []
  const original = runFunction.buildTemplate
  runFunction.buildTemplate = (code, options) => {
    builds.push(code)
    return original(code, options)
  }
  t.teardown(() => {
    runFunction.buildTemplate = original
  })

  const source = original(SLOT, { usesPage: false, needsBrowser: false, fullBuild: true })
  const isolatedFunction = program => async () => ({ isFulfilled: true, value: program })
  await runFunction(isolatedFunction)({
    url: 'https://example.com',
    code: "() => require('lodash')",
    usesPage: false,
    source
  })

  t.deepEqual(builds, [])
})

test.serial('a direct run with no prebuilt source builds through buildTemplate', async t => {
  const builds = overrideBuildTemplate(t, "page.ping = async () => 'overridden'")
  const isolatedFunction = program => async () => ({ isFulfilled: true, value: program })

  const { value } = await runFunction(isolatedFunction)({
    url: 'https://example.com',
    code: '({ page }) => page.ping()',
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
