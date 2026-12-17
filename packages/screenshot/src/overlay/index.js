'use strict'

const svgGradient = require('svg-gradient')
const isHttpUrl = require('is-url-http')
const sharp = require('sharp')
const { extname, resolve } = require('path')
const got = require('@kikobeats/got')

const { assertWebpSide } = require('../webp-side')

const toPx = str => `${str}px`

const toPercentage = input => {
  if (typeof input === 'number') return input
  if (input.includes('%')) return input.replace('%', '') / 100
  return input
}

const getBackground = async (bg = 'transparent', { margin = 0.2, viewport }) => {
  if (isHttpUrl(bg)) return got(bg).buffer()

  if (!bg.includes('gradient')) {
    bg = `linear-gradient(45deg, ${bg} 0%, ${bg} 100%)`
  }

  const { width, height, deviceScaleFactor = 1 } = viewport

  const totalWidth = width * deviceScaleFactor
  const totalHeight = height * deviceScaleFactor
  const marginPercentage = toPercentage(margin)

  const overlayViewport = {
    width: toPx(totalWidth + (totalWidth * marginPercentage) / 2),
    height: toPx(totalHeight + totalHeight * marginPercentage)
  }

  return Buffer.from(svgGradient(bg, overlayViewport))
}

const BROWSER_THEMES = {
  dark: resolve(__dirname, 'dark.png'),
  light: resolve(__dirname, 'light.png')
}

const MIN_ENCODER_QUALITY = 1

const outputFormat = ({ type, path }) => {
  const extension = extname(path ?? '').slice(1)
  return (type ?? (extension || 'png')).toLowerCase()
}

const encoderQuality = quality => {
  if (quality === undefined || quality === null) return undefined
  const rounded = Math.round(quality)
  if (rounded < MIN_ENCODER_QUALITY) return MIN_ENCODER_QUALITY
  return rounded
}

module.exports = async (
  screenshot,
  { browser: theme, background, margin, path, quality, type, viewport }
) => {
  const browserOverlay = BROWSER_THEMES[theme]

  const inputs = browserOverlay
    ? [{ input: browserOverlay }, { input: screenshot }]
    : [{ input: screenshot }]

  const bg = await getBackground(background, { margin, viewport })
  const format = outputFormat({ type, path })
  const image = sharp(bg)
  if (format === 'webp') assertWebpSide(await image.metadata())

  const encoded = image.composite(inputs).toFormat(format, { quality: encoderQuality(quality) })
  return path ? encoded.toFile(path) : encoded.toBuffer()
}
