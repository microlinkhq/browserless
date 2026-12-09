'use strict'

const debug = require('debug-logfmt')('browserless:goto:network-idle')

const STATE = Symbol.for('browserless.networkIdle')

const IDLE_TIME = 500
const CONCURRENCY = 2

/**
 * Puppeteer's `waitForNetworkIdle` starts measuring its idle window when it is
 * called, so a page whose network went quiet before the call still pays the
 * full window. This tracks when the page actually became quiet, from as early
 * as possible, so the window already served can be credited against it.
 *
 * "Quiet" matches Puppeteer's own definition: no more than `CONCURRENCY`
 * requests in flight.
 */
const track = page => {
  if (page[STATE]) return

  const state = { inflight: 0, quietSince: Date.now() }

  const onRequest = () => {
    state.inflight++
    if (state.inflight > CONCURRENCY) state.quietSince = undefined
  }

  const onSettled = () => {
    if (state.inflight > 0) state.inflight--
    if (state.inflight <= CONCURRENCY && state.quietSince === undefined) {
      state.quietSince = Date.now()
    }
  }

  page.on('request', onRequest)
  page.on('requestfinished', onSettled)
  page.on('requestfailed', onSettled)

  page[STATE] = state
}

const quietFor = page => {
  const { quietSince } = page[STATE] ?? {}
  return quietSince === undefined ? 0 : Date.now() - quietSince
}

const remainingWindow = page => Math.max(0, IDLE_TIME - quietFor(page))

// related https://github.com/puppeteer/puppeteer/issues/1353
const waitForIdle = async (page, { credit = true } = {}) => {
  let idleTime = credit ? remainingWindow(page) : IDLE_TIME
  debug('credit', { idleTime })

  // Puppeteer restarts its timer with the same idleTime after inflight
  // exceeds concurrency. If the tracker reset while that call was
  // pending, the leftover remainder is not a full window — ask again.
  while (true) {
    const since = page[STATE]?.quietSince
    await page.waitForNetworkIdle({ idleTime, concurrency: CONCURRENCY })
    if (page[STATE]?.quietSince === since) return
    idleTime = remainingWindow(page)
  }
}

module.exports = { track, waitForIdle }
