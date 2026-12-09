'use strict'

const { execFile } = require('child_process')
const { promisify } = require('util')
const path = require('path')
const { default: test } = require('ava')

const { MODES, extensionId, extensionPath } = require('@browserless/capture')
const { runCli, UNLAUNCHABLE_BROWSER } = require('./helpers/cli')
const capture = require('../src/commands/capture')

const VIDEO_ONLY_MODES = MODES.filter(mode => mode !== 'extension')

const fakeBrowserless = () => {
  const page = { isClosed: () => false, close: async () => {}, setViewport: async () => {} }
  const goto = async () => {}
  goto.getDevice = () => ({ viewport: { width: 1280, height: 800 } })
  return {
    goto,
    browser: async () => ({ defaultBrowserContext: () => ({ newPage: async () => page }) })
  }
}

test('the extension mode loads the extension and runs headless', t => {
  const { headless, args, ignoreDefaultArgs } = capture.launchOptions({ mode: 'extension' })
  t.is(headless, 'new')
  t.true(args.includes(`--allowlisted-extension-id=${extensionId}`))
  t.true(args.includes(`--disable-extensions-except=${extensionPath}`))
  t.true(args.includes(`--load-extension=${extensionPath}`))
  t.deepEqual(ignoreDefaultArgs, ['--disable-extensions'])
})

test('the extension is the default mode', t => {
  t.deepEqual(capture.launchOptions({}), capture.launchOptions({ mode: 'extension' }))
})

test('the extension mode honors --no-headless', t => {
  t.is(capture.launchOptions({ headless: false }).headless, false)
})

for (const mode of VIDEO_ONLY_MODES) {
  test(`the ${mode} mode launches without the extension`, t => {
    t.deepEqual(capture.launchOptions({ mode }), {})
  })
}

for (const mode of VIDEO_ONLY_MODES) {
  test(`--mode=${mode} runs the ${mode} mode`, async t => {
    await t.throwsAsync(
      capture({
        url: 'https://example.com',
        browserless: fakeBrowserless(),
        opts: { mode, video: false }
      }),
      {
        instanceOf: TypeError,
        message: `The ${mode} mode captures video; \`video\` cannot be disabled.`
      }
    )
  })
}

test('--mode=extension runs the extension mode', async t => {
  await t.throwsAsync(
    capture({
      url: 'https://example.com',
      browserless: fakeBrowserless(),
      opts: { mode: 'extension', video: false }
    }),
    { message: /At least one of `audio` or `video` must be true/ }
  )
})

test('an unknown mode is rejected with the supported modes', async t => {
  const message = `Unknown capture mode "nope". Expected one of: ${MODES.join(', ')}.`
  t.throws(() => capture.launchOptions({ mode: 'nope' }), { instanceOf: TypeError, message })
  await t.throwsAsync(
    capture({ url: 'https://example.com', browserless: fakeBrowserless(), opts: { mode: 'nope' } }),
    { instanceOf: TypeError, message }
  )
})

test('browserless capture rejects an unknown mode without starting the browser', async t => {
  const { code, stderr } = await runCli(['capture', 'https://example.com', '--mode=nope'], {
    PUPPETEER_EXECUTABLE_PATH: UNLAUNCHABLE_BROWSER
  })
  t.is(code, 1)
  t.true(stderr.includes('Unknown capture mode'))
})

const MISSING_LIGHTHOUSE = `
const Module = require('module')
const resolve = Module._resolveFilename
Module._resolveFilename = function (request, ...rest) {
  if (request === '@browserless/lighthouse') {
    throw Object.assign(new Error('Cannot find module'), { code: 'MODULE_NOT_FOUND' })
  }
  return resolve.call(this, request, ...rest)
}
require(${JSON.stringify(path.resolve(__dirname, '../src/commands/lighthouse'))})
`

test('the lighthouse command explains how to install the missing package and exits with 1', async t => {
  const error = await t.throwsAsync(
    promisify(execFile)(process.execPath, ['-e', MISSING_LIGHTHOUSE])
  )
  t.is(error.code, 1)
  t.is(
    error.stderr,
    'The @browserless/lighthouse package is not installed.\n' +
      'Please install it by running: npm install -g @browserless/lighthouse\n'
  )
})

test('the lighthouse command loads the installed package', t => {
  t.is(typeof require('../src/commands/lighthouse'), 'function')
})
