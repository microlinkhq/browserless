'use strict'

const createScreencast = require('@browserless/screencast')
const { even, record } = require('../recorder')
const createCapture = require('../create-capture')
const { EMPTY_VIDEO_MESSAGE } = require('../constants')

// CDP `Page.startScreencast` delivers frames at the CSS-pixel layout viewport,
// NOT device pixels (unlike tab capture, which is retina/device-px). Size the
// output to the CSS viewport so frames fill it exactly without padding/upscaling.
const getViewportSize = viewport => ({
  width: even(viewport.width),
  height: even(viewport.height)
})

const startSource = async ({ page, muxer, width, height, quality }) => {
  const screencast = createScreencast(page, {
    quality: Math.round(quality),
    maxWidth: width,
    maxHeight: height
  })
  // metadata.timestamp is the compositor frame-swap wall time, in seconds.
  screencast.onFrame((data, metadata) =>
    muxer.write(Buffer.from(data, 'base64'), metadata.timestamp)
  )
  await screencast.start()
  return () => screencast.stop()
}

const runScreencast = (page, opts, viewport, hooks) =>
  record(page, opts, viewport, { ...hooks, getSize: getViewportSize, startSource })

module.exports = createCapture({
  mode: 'screencast',
  run: runScreencast,
  videoOnly: true,
  emptyBufferMessage: EMPTY_VIDEO_MESSAGE
})
