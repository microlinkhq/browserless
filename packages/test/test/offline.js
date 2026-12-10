'use strict'

const { default: test } = require('ava')
const { driver } = require('browserless')

const createHelpers = require('../src/create')

const TIMEOUT = 30000
const PUBLIC_URL = 'http://example.com'
const HOST_RESOLVER_RULES = '--host-resolver-rules='

const launch = (t, opts) => {
  const helpers = createHelpers({ timeout: TIMEOUT, ...opts })
  t.teardown(() => helpers.getBrowser().close())
  return helpers
}

const spawnArgs = async helpers => (await helpers.getInternalBrowser()).process().spawnargs

const hasResolverRules = args => args.some(arg => arg.startsWith(HOST_RESOLVER_RULES))

const withOnlineEnv = (t, value) => {
  const previous = process.env.BROWSERLESS_TEST_ONLINE
  process.env.BROWSERLESS_TEST_ONLINE = value
  t.teardown(() => {
    if (previous === undefined) delete process.env.BROWSERLESS_TEST_ONLINE
    else process.env.BROWSERLESS_TEST_ONLINE = previous
  })
}

const assertUnresolved = async (t, helpers) => {
  const page = await helpers.getPage(t)
  await t.throwsAsync(page.goto(PUBLIC_URL), { message: /ERR_NAME_NOT_RESOLVED/ })
}

const serve = (t, helpers) =>
  helpers.runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/plain')
    res.end('local')
  })

test('a public host does not resolve', async t => {
  await assertUnresolved(t, launch(t))
})

test('a public host does not resolve when the helpers get their own args', async t => {
  await assertUnresolved(t, launch(t, { args: driver.defaultArgs }))
})

for (const hostname of ['127.0.0.1', 'localhost', 'fixture.localhost']) {
  test(`${hostname} resolves`, async t => {
    const helpers = launch(t)
    const url = new URL(await serve(t, helpers))
    url.hostname = hostname
    const page = await helpers.getPage(t)
    const response = await page.goto(url.toString())
    t.is(await response.text(), 'local')
  })
}

test('BROWSERLESS_TEST_ONLINE=1 launches without resolver rules', async t => {
  withOnlineEnv(t, '1')
  t.false(hasResolverRules(await spawnArgs(launch(t))))
})

test('BROWSERLESS_TEST_ONLINE with another value stays offline', async t => {
  withOnlineEnv(t, '0')
  t.true(hasResolverRules(await spawnArgs(launch(t))))
})
