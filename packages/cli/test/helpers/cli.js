'use strict'

const { execFile } = require('child_process')
const { promisify } = require('util')
const path = require('path')

const CLI = path.resolve(__dirname, '../../src/index.js')

const UNLAUNCHABLE_BROWSER = path.resolve(__dirname, '../fixtures/no-such-browser')

const runCli = (args, env = {}) =>
  promisify(execFile)(process.execPath, [CLI, ...args, '--no-verbose'], {
    env: { ...process.env, ...env }
  }).then(
    ({ stdout, stderr }) => ({ code: 0, stdout, stderr }),
    ({ code, stdout, stderr }) => ({ code, stdout, stderr })
  )

module.exports = { runCli, UNLAUNCHABLE_BROWSER }
