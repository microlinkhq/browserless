'use strict'

const { createRequire } = require('node:module')
const { spawn } = require('node:child_process')

const KILL_GROUP_ON_STDIN_EOF = 'read _; kill -9 -"$0" 2>/dev/null'

const loadPuppeteer = () =>
  createRequire(require.resolve('browserless'))('require-one-of')(['puppeteer', 'puppeteer-core'])

const warnUnwatched = error =>
  process.emitWarning(`Chrome may outlive this process: ${error.message}`)

const isRunning = browserProcess =>
  browserProcess?.exitCode === null && browserProcess.signalCode === null

const killGroupOnParentExit = browserProcess => {
  if (!isRunning(browserProcess)) return
  try {
    const watcher = spawn('/bin/sh', ['-c', KILL_GROUP_ON_STDIN_EOF, String(browserProcess.pid)], {
      detached: true,
      stdio: ['pipe', 'ignore', 'ignore']
    })
    watcher.on('error', warnUnwatched)
    watcher.unref()
    watcher.stdin?.unref()
    browserProcess.once('exit', () => watcher.stdin?.end())
  } catch (error) {
    warnUnwatched(error)
  }
}

const withKillOnParentExit = (opts = {}) => {
  if (process.platform === 'win32') return opts
  const puppeteer = opts.puppeteer ?? loadPuppeteer()
  return {
    ...opts,
    puppeteer: Object.create(puppeteer, {
      connect: { value: connectOpts => puppeteer.connect(connectOpts) },
      launch: {
        value: async launchOpts => {
          const browser = await puppeteer.launch(launchOpts)
          killGroupOnParentExit(browser.process())
          return browser
        }
      }
    })
  }
}

module.exports = { withKillOnParentExit }
