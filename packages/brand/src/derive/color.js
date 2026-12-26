'use strict'

const LIGHT_LUMINANCE = 0.179
const GREY_CHROMA = 15

const parse = hex => ({
  r: parseInt(hex.slice(1, 3), 16),
  g: parseInt(hex.slice(3, 5), 16),
  b: parseInt(hex.slice(5, 7), 16),
  alpha: hex.length === 9 ? parseInt(hex.slice(7, 9), 16) / 255 : 1
})

const opaque = hex => hex.slice(0, 7)

const alphaOf = hex => parse(hex).alpha

const chroma = hex => {
  const { r, g, b } = parse(hex)
  return Math.max(r, g, b) - Math.min(r, g, b)
}

const hue = hex => {
  const { r, g, b } = parse(hex)
  const max = Math.max(r, g, b)
  const delta = max - Math.min(r, g, b)
  if (delta === 0) return 0
  const sector =
    max === r ? ((g - b) / delta) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4
  return (sector * 60 + 360) % 360
}

const hueDistance = (a, b) => {
  const distance = Math.abs(hue(a) - hue(b))
  return Math.min(distance, 360 - distance)
}

const channel = value => {
  const srgb = value / 255
  return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4
}

const luminance = hex => {
  const { r, g, b } = parse(hex)
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

const isLight = hex => luminance(hex) > LIGHT_LUMINANCE

const contrastRatio = (a, b) => {
  const [darker, lighter] = [luminance(a), luminance(b)].sort((x, y) => x - y)
  return (lighter + 0.05) / (darker + 0.05)
}

const isGrey = hex => chroma(hex) < GREY_CHROMA

const saturation = hex => {
  const { r, g, b } = parse(hex)
  const max = Math.max(r, g, b) / 255
  const min = Math.min(r, g, b) / 255
  const lightness = (max + min) / 2
  const spread = 1 - Math.abs(2 * lightness - 1)
  return spread === 0 ? 0 : (max - min) / spread
}

const channelDistance = (a, b) => {
  const first = parse(a)
  const second = parse(b)
  return Math.max(
    Math.abs(first.r - second.r),
    Math.abs(first.g - second.g),
    Math.abs(first.b - second.b)
  )
}

const toByte = value => Math.round(value).toString(16).padStart(2, '0').toUpperCase()

const composite = (hex, background) => {
  const top = parse(hex)
  if (top.alpha === 1) return opaque(hex)
  const bottom = parse(background)
  const mix = key => top[key] * top.alpha + bottom[key] * (1 - top.alpha)
  return `#${toByte(mix('r'))}${toByte(mix('g'))}${toByte(mix('b'))}`
}

module.exports = {
  GREY_CHROMA,
  alphaOf,
  channelDistance,
  chroma,
  composite,
  contrastRatio,
  hue,
  hueDistance,
  isGrey,
  isLight,
  luminance,
  opaque,
  parse,
  saturation,
  toByte
}
