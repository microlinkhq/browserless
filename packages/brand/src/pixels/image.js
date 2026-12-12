'use strict'

const sharp = require('sharp')

const NEIGHBORHOOD_RADIUS = 1

const decode = async base64 => {
  const { data, info } = await sharp(Buffer.from(base64, 'base64'))
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return { data, width: info.width, height: info.height, channels: info.channels }
}

const clamp = (value, max) => Math.min(Math.max(value, 0), max)

const rgbAt = (image, x, y) => {
  const offset =
    (clamp(Math.floor(y), image.height - 1) * image.width + clamp(Math.floor(x), image.width - 1)) *
    image.channels
  return [image.data[offset], image.data[offset + 1], image.data[offset + 2]]
}

const keyOf = ([r, g, b]) => (r << 16) | (g << 8) | b

const dominantRgbAt = (image, x, y) => {
  const counts = new Map()
  const center = rgbAt(image, x, y)
  let best = center
  let bestCount = 0
  for (let dy = -NEIGHBORHOOD_RADIUS; dy <= NEIGHBORHOOD_RADIUS; dy++) {
    for (let dx = -NEIGHBORHOOD_RADIUS; dx <= NEIGHBORHOOD_RADIUS; dx++) {
      const rgb = rgbAt(image, x + dx, y + dy)
      const key = keyOf(rgb)
      const count = (counts.get(key) ?? 0) + 1
      counts.set(key, count)
      if (count > bestCount || (count === bestCount && key === keyOf(center))) {
        best = rgb
        bestCount = count
      }
    }
  }
  return best
}

const byte = value => Math.round(value).toString(16).padStart(2, '0').toUpperCase()

const toHex = ([r, g, b]) => `#${byte(r)}${byte(g)}${byte(b)}`

const toRgb = hex => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16)
]

const alphaOf = hex => (hex.length === 9 ? parseInt(hex.slice(7, 9), 16) / 255 : 1)

const isNear = (a, b, tolerance) =>
  Math.abs(a[0] - b[0]) <= tolerance &&
  Math.abs(a[1] - b[1]) <= tolerance &&
  Math.abs(a[2] - b[2]) <= tolerance

module.exports = { decode, rgbAt, dominantRgbAt, toHex, toRgb, alphaOf, isNear }
