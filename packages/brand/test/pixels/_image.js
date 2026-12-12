'use strict'

const { toRgb } = require('../../src/pixels/image')

const CHANNELS = 3

const solidImage = (width, height, hex, regions = []) => {
  const data = Buffer.alloc(width * height * CHANNELS)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const region = regions.findLast(
        ({ left, top, right, bottom }) => x >= left && x < right && y >= top && y < bottom
      )
      const rgb = toRgb(region ? region.hex : hex)
      data.set(rgb, (y * width + x) * CHANNELS)
    }
  }
  return { data, width, height, channels: CHANNELS }
}

module.exports = { solidImage }
