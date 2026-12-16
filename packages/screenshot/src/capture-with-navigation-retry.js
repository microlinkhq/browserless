'use strict'

const debug = require('debug-logfmt')('browserless:screenshot')

const isTransientContextLoss = require('./is-transient-context-loss')
const timeSpan = require('./time-span')

// No pacing on purpose: on a live page `waitUntilAuto` costs at least its
// idle window. The runaway case was retrying a page that was gone, where the
// wait returns instantly, so that case is classified instead.
const captureWithNavigationRetry = async (capture, { page, goto, timeout }) => {
  const elapsed = timeSpan()
  const remaining = () => timeout - elapsed()
  while (true) {
    try {
      return await capture()
    } catch (error) {
      if (!isTransientContextLoss(page, error) || remaining() <= 0) throw error
      debug('captureWithNavigationRetry', { error: error.message })
      await goto.waitUntilAuto(page, { timeout: remaining(), credit: false })
      if (remaining() <= 0) throw error
    }
  }
}

module.exports = captureWithNavigationRetry
