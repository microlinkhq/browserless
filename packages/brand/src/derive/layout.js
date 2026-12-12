'use strict'

const { splitTopLevel } = require('./css')

const SPACING_BASES = [8, 4]
const SPACING_MIN_COVERAGE = 0.6
const SPACING_COARSE_TOLERANCE = 0.08
const SPACING_SCALE_SIZE = 8
const RADIUS_SCALE_SIZE = 6
const MAX_SHADOWS = 5
const COLOR_TOKEN = /^(?:#[0-9A-F]{6,8}|transparent)$/i

const counted = pairs => pairs.reduce((total, [, count]) => total + count, 0)

const coverage = (spacing, base) =>
  counted(spacing.filter(([value]) => value % base === 0)) / counted(spacing)

const spacingBase = spacing => {
  const fits = SPACING_BASES.map(base => [base, coverage(spacing, base)])
  const best = Math.max(...fits.map(([, fit]) => fit))
  if (best < SPACING_MIN_COVERAGE) return null
  return fits.find(([, fit]) => fit >= best - SPACING_COARSE_TOLERANCE)[0]
}

const toSpacing = spacing => {
  if (!spacing.length) return null
  const base = spacingBase(spacing)
  const values = base ? spacing.filter(([value]) => value % base === 0) : spacing
  return {
    base,
    scale: values
      .slice(0, SPACING_SCALE_SIZE)
      .map(([value]) => value)
      .sort((a, b) => a - b)
  }
}

const FULL = 'full'

const toRadius = radius => {
  if (!radius.length) return null
  const scale = radius
    .filter(([value]) => value !== FULL)
    .slice(0, RADIUS_SCALE_SIZE)
    .map(([value]) => value)
    .sort((a, b) => a - b)
  return { scale, full: radius.some(([value]) => value === FULL) }
}

const layerColor = tokens => tokens.find(token => COLOR_TOKEN.test(token))

const isTransparentLayer = tokens => {
  const color = layerColor(tokens)
  return !color || color === 'transparent' || /^#[0-9A-F]{6}00$/i.test(color)
}

const normalizeLayer = tokens => {
  const color = layerColor(tokens)
  const rest = tokens.filter(token => token !== color).map(token => (token === '0px' ? '0' : token))
  return [...rest, color].join(' ')
}

const normalizeShadow = value => {
  const layers = splitTopLevel(value)
    .map(layer => layer.trim().split(/\s+/))
    .filter(tokens => !isTransparentLayer(tokens))
  return layers.length ? layers.map(normalizeLayer).join(', ') : null
}

const toShadows = shadows => {
  const seen = new Set()
  for (const [value] of shadows) {
    const shadow = normalizeShadow(value)
    if (shadow) seen.add(shadow)
    if (seen.size === MAX_SHADOWS) break
  }
  return [...seen]
}

module.exports = (raw, { breakpoints = [], motion = null } = {}) => ({
  spacing: toSpacing(raw.spacing),
  radius: toRadius(raw.radius),
  shadows: toShadows(raw.shadows),
  maxWidth: raw.maxWidths[0]?.[0] ?? null,
  breakpoints,
  motion
})

module.exports.normalizeShadow = normalizeShadow
module.exports.spacingBase = spacingBase
