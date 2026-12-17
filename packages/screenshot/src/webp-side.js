'use strict'

const { imageSize } = require('@browserless/errors')

// libwebp refuses an image whose width or height passes 16383 pixels, and
// Chrome answers `Unable to encode screenshot` every time.
const WEBP_MAX_SIDE = 16383

const assertWebpSide = ({ width, height }) => {
  if (Math.max(width, height) > WEBP_MAX_SIDE) {
    throw imageSize({ width, height, limit: WEBP_MAX_SIDE, type: 'WebP' })
  }
}

module.exports = { assertWebpSide }
