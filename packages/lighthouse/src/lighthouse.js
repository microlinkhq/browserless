'use strict'

const errors = require('@browserless/errors')
const lighthouse = require('lighthouse/core/index.cjs')

// Lighthouse keeps phase timing marks in one process-wide map that every run
// clears when it finishes, so an overlapping run (or a torn-down context)
// leaves `no known mark: lh:…`. It is transient: map it to a retryable error.
const isPerfMarkError = error => error?.message?.startsWith('no known mark: ') ?? false

module.exports = async ({ url, config, flags, page }) => {
  try {
    const { lhr, report } = await lighthouse(url, flags, config, page)
    return config.settings.output === 'json' ? lhr : report
  } catch (error) {
    if (isPerfMarkError(error)) throw errors.contextDisconnected()
    throw error
  }
}

module.exports.isPerfMarkError = isPerfMarkError
