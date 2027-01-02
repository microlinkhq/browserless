'use strict'

const lighthouse = require('./lighthouse')
const getConfig = require('./get-config')
const warmup = require('./warmup')

const runTeardown = async teardown => {
  try {
    await teardown()
  } catch {}
}

module.exports =
  (getBrowserless, { auditWorker } = {}) =>
    async (url, { output = 'json', timeout, flags, ...opts } = {}) => {
      const config = await getConfig({ ...opts, output })
      let teardown
      const browserless = await getBrowserless(fn => (teardown = fn))

      const call = new AbortController()

      const fn = page => () =>
        lighthouse({ flags, config, page, url, signal: call.signal, auditWorker })

      try {
        return await browserless.withPage(fn, { timeout })()
      } finally {
        call.abort()
        if (teardown) await runTeardown(teardown)
      }
    }

module.exports.warmup = warmup
