'use strict'

const lighthouse = require('./lighthouse')
const getConfig = require('./get-config')

module.exports =
  getBrowserless =>
    async (url, { output = 'json', timeout, flags, ...opts } = {}) => {
      const config = await getConfig({ ...opts, output })
      let teardown
      const browserless = await getBrowserless(fn => (teardown = fn))

      const fn = page => () => lighthouse({ flags, config, page, url })

      try {
        return await browserless.withPage(fn, { timeout })()
      } finally {
        if (teardown) await teardown()
      }
    }
