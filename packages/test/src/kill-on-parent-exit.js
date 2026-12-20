'use strict'

const { createRequire } = require('node:module')
const { spawn } = require('node:child_process')

const KILL_GROUP_ON_STDIN_EOF = 'read _; kill -9 -"$0" 2>/dev/null'

const loadPuppeteer = () => {
  const load = createRequire(require.resolve('browserless'))
  try {
    return load('puppeteer')
  } catch {
    return load('puppeteer-core')
  }
}

const killGroupOnParentExit = browserProcess => {
  const watcher = spawn('/bin/sh', ['-c', KILL_GROUP_ON_STDIN_EOF, String(browserProcess.pid)], {
    detached: true,
    stdio: ['pipe', 'ignore', 'ignore']
  })
  watcher.on('error', error =>
    process.emitWarning(`Chrome may outlive this process: ${error.message}`)
  )
  watcher.unref()
  watcher.stdin?.unref()
  browserProcess.once('exit', () => watcher.kill())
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
