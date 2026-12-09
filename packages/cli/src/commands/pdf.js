'use strict'

module.exports = async ({ url, browserless, opts, isPageReady }) => {
  opts.isPageReady = isPageReady
  return [await browserless.pdf(url, opts)]
}
