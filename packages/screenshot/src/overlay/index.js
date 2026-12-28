'use strict'

const svgGradient = require('svg-gradient')
const isHttpUrl = require('is-url-http')
const sharp = require('sharp')
const { extname } = require('path')
const got = require('got').default

const {
  assertArea,
  assertSide,
  OVERLAY_PIXELS,
  SHARP_LIMITS,
  SVG_CANVAS
} = require('../side-limit')
const browserFrame = require('./browser-frame')

const DEFAULT_MARGIN = 0.2
const MIN_ENCODER_QUALITY = 1

const toRatio = input =>
  typeof input === 'string' && input.includes('%') ? input.replace('%', '') / 100 : Number(input)

const svgDocument = ({ width, height }, { defs, body }) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs>${defs}</defs>${body}</svg>`
  )

const colorFill = (background, { width, height }) =>
  svgGradient(
    background.includes('gradient')
      ? background
      : `linear-gradient(45deg, ${background} 0%, ${background} 100%)`,
    { width: `${width}px`, height: `${height}px` }
  )

const readAsBytes = (options, next) => {
  if (options) options.responseType = 'buffer'
  return next(options)
}

const download = got.extend({
  handlers: [readAsBytes],
  retry: {
    errorCodes: [...got.defaults.options.retry.errorCodes, 'ERR_HTTP_CONTENT_LENGTH_MISMATCH']
  }
})

const withoutUrl = ({ name, code, message, response }) =>
  Object.assign(
    new Error(
      name === 'HTTPError'
        ? `Response code ${response.statusCode} (${response.statusMessage})`
        : message
    ),
    { name, code }
  )

const downloadBackground = (url, gotOpts) =>
  download(url, gotOpts)
    .buffer()
    .catch(error => {
      throw withoutUrl(error)
    })

const NO_FRAMING = { defs: '', body: '' }

const compose = async ({
  background,
  barHeight,
  canvas,
  frame,
  gotOpts,
  left,
  screenshot,
  top
}) => {
  const framing = frame ? frame.markup({ left, top }) : NO_FRAMING
  const shot = { input: screenshot, left, top: top + barHeight }

  if (!isHttpUrl(background)) {
    const body = colorFill(background || 'transparent', canvas) + framing.body
    return sharp(svgDocument(canvas, { defs: framing.defs, body })).composite([shot])
  }

  const layers = frame ? [{ input: svgDocument(canvas, framing) }, shot] : [shot]
  return sharp(await downloadBackground(background, gotOpts))
    .resize(canvas.width, canvas.height, { fit: 'cover' })
    .composite(layers)
}

const layout = ({ width, height, margin }) => {
  const left = Math.round((width * margin) / 4)
  const top = Math.round((height * margin) / 2)
  return { left, top, canvas: { width: width + left * 2, height: height + top * 2 } }
}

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
  {
    browser: theme,
    background,
    gotOpts,
    margin = DEFAULT_MARGIN,
    path,
    quality,
    type,
    scale = 1,
    url,
    resolveWithObject = false
  }
) => {
  const { width, height } = await sharp(screenshot, { limitInputPixels: false }).metadata()
  const barHeight = browserFrame.barHeight(theme, scale)
  const { left, top, canvas } = layout({
    width,
    height: height + barHeight,
    margin: toRatio(margin)
  })

  const format = outputFormat({ type, path })
  assertSide(SHARP_LIMITS[format], canvas)
  const drawsSvg = barHeight > 0 || !isHttpUrl(background)
  if (drawsSvg) assertSide(SVG_CANVAS, canvas)
  assertArea(OVERLAY_PIXELS, drawsSvg ? canvas : { width, height })

  const frame = await browserFrame(theme, { width, height, scale, url })

  const image = await compose({
    background,
    barHeight,
    canvas,
    frame,
    gotOpts,
    left,
    screenshot,
    top
  })
  const encoded = image.toFormat(format, { quality: encoderQuality(quality) })
  if (path) return encoded.toFile(path)
  if (resolveWithObject) return encoded.toBuffer({ resolveWithObject: true })
  return encoded.toBuffer()
}
