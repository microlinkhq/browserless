'use strict'

const { execFile } = require('child_process')
const { promisify } = require('util')
const path = require('path')
const { default: test } = require('ava')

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
