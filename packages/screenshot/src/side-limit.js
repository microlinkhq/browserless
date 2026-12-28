'use strict'

const { imageSize } = require('@browserless/errors')

// libwebp refuses an image whose width or height passes 16383 pixels, and
// Chrome answers `Unable to encode screenshot` every time.
const WEBP = { type: 'WebP', limit: 16383 }
const CAPTURE_JPEG = { type: 'JPEG', limit: 65535 }
const SHARP_JPEG = { type: 'JPEG', limit: 65500 }

const SVG_CANVAS = { type: 'the overlay', limit: 32767 }
const SHARP_MAX_PIXELS = 268402689
const OVERLAY_PIXELS = { type: 'the overlay', limit: SHARP_MAX_PIXELS, measure: 'limit' }
const PROBE_PIXELS = { type: 'the blank page check', limit: SHARP_MAX_PIXELS, measure: 'limit' }

const CAPTURE_LIMITS = { webp: WEBP, jpeg: CAPTURE_JPEG }
const SHARP_LIMITS = { webp: WEBP, jpeg: SHARP_JPEG, jpg: SHARP_JPEG, jpe: SHARP_JPEG }

const fitsSide = (side, { width, height }) => Math.max(width, height) <= side.limit

const assertSide = (side, { width, height }) => {
  if (side && !fitsSide(side, { width, height })) {
    throw imageSize({ width, height, ...side })
  }
}

const assertArea = (area, { width, height }) => {
  if (width * height > area.limit) {
    throw imageSize({ width, height, ...area })
  }
}

module.exports = {
  assertArea,
  assertSide,
  fitsSide,
  CAPTURE_LIMITS,
  OVERLAY_PIXELS,
  PROBE_PIXELS,
  SHARP_LIMITS,
  SVG_CANVAS
}
