'use strict'

const pTimeout = require('p-timeout').default

const SMALLEST_TIMER_DELAY = 1

const toTimerDelay = milliseconds =>
  milliseconds === 0 || Number.isNaN(milliseconds) ? SMALLEST_TIMER_DELAY : milliseconds

module.exports = (promise, milliseconds, fallback) =>
  pTimeout(promise, {
    milliseconds: toTimerDelay(milliseconds),
    message: `Promise timed out after ${milliseconds} milliseconds`,
    fallback
  })
