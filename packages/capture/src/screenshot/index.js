'use strict'

// Animated capture via polled `Page.captureScreenshot`, sent on the page's CDP
// session rather than through `page.screenshot`, whose browser-wide lock a
// stalled frame would hold for every later one. Unlike the screencast/extension
// modes — which capture live compositor frames and render accelerated layers
// (WebGL/canvas/video) black in headless — `captureScreenshot` forces a full
// composite, so WebGL content is in the frame. The frames mode uses the same
// CDP command. Cost: a per-frame round-trip, so the effective frame rate is
// bounded by screenshot latency (frames are mapped onto the constant-fps grid
// by their real capture time; missed slots hold the last frame). Also captures
// at device pixels (retina), not the screencast's CSS-px.

const { setTimeout: delay } = require('timers/promises')
const { getDeviceSize, record } = require('../recorder')
const createCapture = require('../create-capture')
const { EMPTY_VIDEO_MESSAGE, NOOP, toTimerDelay } = require('../constants')
const captureScreenshot = require('../capture-screenshot')
const { isFrameGone } = require('@browserless/errors')

const MIN_FRAME_STALL_MS = 1000
const FRAME_STALL_INTERVALS = 4

class FrameStalledError extends Error {}

const shootWithin = (page, quality, ms, stopped) => {
  let timer
  const stalled = new Promise((_resolve, reject) => {
    timer = setTimeout(() => reject(new FrameStalledError()), toTimerDelay(ms))
  })
  return Promise.race([captureScreenshot(page._client(), quality), stalled, stopped]).finally(() =>
    clearTimeout(timer)
  )
}

const isSkippableFrameError = error => error instanceof FrameStalledError || isFrameGone(error)

const startSource = ({ page, muxer, fps, quality }) => {
  const capture = new AbortController()
  const intervalMs = Math.max(1, Math.round(1000 / fps))
  const stallMs = Math.max(MIN_FRAME_STALL_MS, intervalMs * FRAME_STALL_INTERVALS)
  const stopped = new Promise((_resolve, reject) => {
    capture.signal.addEventListener('abort', () => reject(new FrameStalledError()), { once: true })
  })
  stopped.catch(NOOP)

  const polling = (async () => {
    while (!capture.signal.aborted) {
      const startedAt = Date.now()
      try {
        const frame = await shootWithin(page, quality, stallMs, stopped)
        muxer.write(frame, Date.now() / 1000)
      } catch (error) {
        if (!isSkippableFrameError(error)) throw error
      }
      const remaining = intervalMs - (Date.now() - startedAt)
      if (remaining > 0) {
        await delay(toTimerDelay(remaining), undefined, { signal: capture.signal }).catch(NOOP)
      }
    }
  })()
  polling.catch(NOOP)

  return async () => {
    capture.abort()
    await polling
  }
}

const runScreenshot = (page, opts, viewport, hooks) =>
  record(page, opts, viewport, { ...hooks, getSize: getDeviceSize, startSource })

module.exports = createCapture({
  mode: 'screenshot',
  run: runScreenshot,
  videoOnly: true,
  emptyBufferMessage: EMPTY_VIDEO_MESSAGE
})
