'use strict'

const { default: test } = require('ava')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { driver } = require('browserless')

const createHelpers = require('../src/create')

const TIMEOUT = 30000
const PUBLIC_URL = 'http://example.com'
const HOST_RESOLVER_RULES = '--host-resolver-rules='

const withOnlineEnv = (t, value) => {
  const previous = process.env.BROWSERLESS_TEST_ONLINE
  process.env.BROWSERLESS_TEST_ONLINE = value
  t.teardown(() => {
    if (previous === undefined) delete process.env.BROWSERLESS_TEST_ONLINE
    else process.env.BROWSERLESS_TEST_ONLINE = previous
  })
}

const launch = (t, opts) => {
  const helpers = createHelpers({ timeout: TIMEOUT, ...opts })
  t.teardown(() => helpers.getBrowser().close())
  return helpers
}

const launchOffline = (t, opts) => {
  withOnlineEnv(t, '0')
  return launch(t, opts)
}

const spawnArgs = async helpers => (await helpers.getInternalBrowser()).process().spawnargs

const hasResolverRules = args => args.some(arg => arg.startsWith(HOST_RESOLVER_RULES))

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
  await assertUnresolved(t, launchOffline(t))
})

test('a public host does not resolve when the helpers get their own args', async t => {
  const ownArg = '--browserless-test-own-arg'
  const helpers = launchOffline(t, { args: [...driver.defaultArgs, ownArg] })
  t.true((await spawnArgs(helpers)).includes(ownArg))
  await assertUnresolved(t, helpers)
})

for (const hostname of ['127.0.0.1', 'localhost', 'fixture.localhost']) {
  test(`${hostname} resolves`, async t => {
    const helpers = launchOffline(t)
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
  t.true(hasResolverRules(await spawnArgs(launchOffline(t))))
})

const REPO_ROOT = path.resolve(__dirname, '../../..')
const BROWSERLESS_MAIN = fs.realpathSync(require.resolve('browserless'))
const LAUNCH_METHODS = ['puppeteer.launch', 'driver.spawn']
const REQUIRE_CALL = /\brequire\('([^']+)'\)/g
const ALIAS = /\bconst (\w+) = require\('([^']+)'\)/g
const STUB_PUPPETEER = /\bconst puppeteer = createFake\w*\(/
const REAL_PUPPETEER = /\brequire\('puppeteer(-core)?'\)/

const listTestFiles = dir =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) return listTestFiles(file)
    return /\.[cm]?js$/.test(entry.name) ? [file] : []
  })

const listPackageTestFiles = packagesDir =>
  fs
    .readdirSync(packagesDir)
    .map(name => path.join(packagesDir, name, 'test'))
    .filter(dir => fs.existsSync(dir))
    .flatMap(listTestFiles)

const resolveFrom = (file, specifier) => {
  try {
    return fs.realpathSync(require.resolve(specifier, { paths: [path.dirname(file)] }))
  } catch {
    return undefined
  }
}

const isBrowserlessEntry = (file, specifier) => resolveFrom(file, specifier) === BROWSERLESS_MAIN

const argumentsOf = (source, openIndex) => {
  let depth = 0
  for (let index = openIndex; index < source.length; index++) {
    if (source[index] === '(') depth++
    if (source[index] === ')' && --depth === 0) return source.slice(openIndex + 1, index)
  }
  return source.slice(openIndex + 1)
}

const escapeRegExp = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const launchCallsOf = (file, source) => {
  const aliases = [...source.matchAll(ALIAS)]
    .filter(([, , specifier]) => isBrowserlessEntry(file, specifier))
    .map(([, name]) => `(?<![.\\w])${name}\\(`)
  const requires = [...source.matchAll(REQUIRE_CALL)]
    .filter(([, specifier]) => isBrowserlessEntry(file, specifier))
    .map(([call]) => `${escapeRegExp(call)}\\(`)
  const methods = LAUNCH_METHODS.map(method => `\\b${escapeRegExp(method)}\\(`)
  const launcher = new RegExp([...methods, ...aliases, ...requires].join('|'), 'g')
  const stubsPuppeteer = STUB_PUPPETEER.test(source) && !REAL_PUPPETEER.test(source)
  return [...source.matchAll(launcher)].map(match => {
    const openIndex = match.index + match[0].length - 1
    return {
      at: `${path.relative(REPO_ROOT, file)}:${source.slice(0, match.index).split('\n').length}`,
      args: argumentsOf(source, openIndex).trim(),
      stubsPuppeteer
    }
  })
}

const launchesItsOwnBrowser = ({ args, stubsPuppeteer }) =>
  !/mode: 'connect'/.test(args) && !(stubsPuppeteer && /^\{ puppeteer\b/.test(args))

const skipsOfflineArgs = ({ args }) => !args.startsWith('withOfflineArgs(')

test('the launch scan reads the js, mjs and cjs files of every package test directory', t => {
  const packagesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'browserless-scan-'))
  t.teardown(() => fs.rmSync(packagesDir, { recursive: true, force: true }))
  const testFiles = ['a.js', 'b.mjs', 'c.cjs', 'd.ts', 'e.mts', 'helpers/f.js']
  for (const file of testFiles.map(name => path.join(packagesDir, 'with-tests/test', name))) {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, '')
  }
  fs.mkdirSync(path.join(packagesDir, 'without-tests/src'), { recursive: true })
  t.deepEqual(
    listPackageTestFiles(packagesDir)
      .map(file => path.relative(path.join(packagesDir, 'with-tests/test'), file))
      .sort(),
    ['a.js', 'b.mjs', 'c.cjs', path.join('helpers', 'f.js')]
  )
})

test('the launch scan finds each way a test starts a browser', t => {
  const file = path.join(REPO_ROOT, 'packages/browserless/test/scan-fixture.js')
  const source = [
    'puppeteer.launch({ args: [] })',
    'driver.spawn()',
    "require('browserless')({})",
    "require('..')({})",
    "require('../src')({})",
    "require('../src/index')({})",
    "const createBrowser = require('browserless')",
    'createBrowser({})',
    'factory.createBrowser()',
    "require('../src/driver')({})"
  ].join('\n')
  t.deepEqual(
    launchCallsOf(file, source).map(({ at }) => Number(at.split(':').pop())),
    [1, 2, 3, 4, 5, 6, 8]
  )
  const notLaunching = [
    "require('browserless')({ browserWSEndpoint: endpoint(), mode: 'connect' })",
    'const puppeteer = createFakePuppeteer(() => {})',
    'driver.spawn({ puppeteer, ignoreDefaultArgs: true })'
  ].join('\n')
  t.deepEqual(launchCallsOf(file, notLaunching).filter(launchesItsOwnBrowser), [])
  for (const name of ['puppeteer', 'puppeteer-core']) {
    const realPuppeteer = [
      `const puppeteer = ${['require', `('${name}')`].join('')}`,
      "driver.spawn({ puppeteer, args: ['--no-sandbox'] })"
    ].join('\n')
    t.is(launchCallsOf(file, realPuppeteer).filter(launchesItsOwnBrowser).length, 1, name)
    const realBesideStub = `${realPuppeteer}\nconst puppeteer = createFakePuppeteer(() => {})`
    t.is(launchCallsOf(file, realBesideStub).filter(launchesItsOwnBrowser).length, 1, name)
  }
  const helper = path.join(REPO_ROOT, 'packages/browserless/test/helpers/scan-fixture.js')
  const packageRootLaunch = ['require(', "'../..'", ')({})'].join('')
  t.is(launchCallsOf(helper, packageRootLaunch).length, 1)
  t.deepEqual(
    launchCallsOf(file, 'driver.spawn()\ndriver.spawn(withOfflineArgs())').map(skipsOfflineArgs),
    [true, false]
  )
})

test('every browser a test launches goes through withOfflineArgs', t => {
  const launches = listPackageTestFiles(path.join(REPO_ROOT, 'packages'))
    .filter(file => file !== __filename)
    .flatMap(file => launchCallsOf(file, fs.readFileSync(file, 'utf8')))
    .filter(launchesItsOwnBrowser)

  t.true(launches.some(({ at }) => at.startsWith('packages/agent/test/chrome.js:')))
  t.deepEqual(
    launches.filter(skipsOfflineArgs).map(({ at }) => at),
    []
  )
})
