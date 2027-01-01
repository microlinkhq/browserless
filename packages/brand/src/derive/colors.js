'use strict'

const {
  GREY_CHROMA,
  alphaOf,
  chroma,
  composite,
  contrastRatio,
  hueDistance,
  isGrey,
  isLight,
  luminance,
  saturation,
  opaque,
  toByte
} = require('./color')
const { callsToAction } = require('./calls-to-action')

const DEFAULT_CANVAS = '#FFFFFF'
const BACKGROUND_MIN_ALPHA = 0.9
const PALETTE_SIZE = 8
const VOUCHED_AREA_SHARE = 0.005
const AREA_ONLY_MAX_LUMINANCE = 0.85
const AREA_ONLY_MIN_CHROMA = 96
const MUTED_SATURATION = 0.15
const SOLID_TEXT_MIN_ALPHA = 0.8
const MIN_EXPOSED_CHARACTERS = 200
const READABLE_MIN_CONTRAST = 3
const DECLARED_BOOST = 120
const ACCENT_MIN_HUE_DISTANCE = 30
const ACCENT_MIN_CHROMA = 60
const SURFACE_MAX_CHROMA = 40
const MUTED_MIN_SHARE = 0.05
const MUTED_MAX_CHROMA = 64
const LOGO_MIN_SHARE = 0.25
const MONOCHROME_MIN_CONTROLS = 2
const MAX_VARIABLES = 100
const USER_AGENT_LINKS = new Set(['#0000EE', '#551A8B'])

const PREFIX = '--(?:color-|colors-|clr-)?'
const DECLARED_PRIMARY = new RegExp(
  `^(?:${PREFIX}(?:brand|primary)(?:-color|-500|-600|-base|-default)?|--(?:color-)?(?:background-|bg-)?brand)$`
)
const SURFACE_VARIABLE = new RegExp(`^${PREFIX}(?:surface|card|muted)(?:-background|-bg)?$`)
const MUTED_TEXT_VARIABLE = new RegExp(
  `^${PREFIX}(?:muted-foreground|text-muted|text-secondary|foreground-muted|muted-text)$`
)
const TEXT_VARIABLE = new RegExp(`^${PREFIX}(?:text-primary|foreground|text|body-text)$`)
const BORDER_VARIABLE = new RegExp(`^${PREFIX}border(?:-color|-default)?$`)
const FRAMEWORK_VARIABLE = /^--(?:tw-|chakra-|el-|mantine-|wp--preset--|wp-admin)/
const LENGTH = /^-?[\d.]+(?:px|rem|em|%|vw|vh|ch)$/
const FONT_STACK = /,\s*(?:sans-serif|serif|monospace|system-ui|ui-[a-z-]+)\s*$/
const HSL_TRIPLET = /^([\d.]+)(?:deg)?\s+([\d.]+)%\s+([\d.]+)%$/

const isPercent = value => Number.isFinite(value) && value >= 0 && value <= 100

const hslToHex = (hue, s, l) => {
  if (!Number.isFinite(hue) || !isPercent(s) || !isPercent(l)) return null
  const h = ((hue % 360) + 360) % 360
  const saturationRatio = s / 100
  const lightness = l / 100
  const amount = saturationRatio * Math.min(lightness, 1 - lightness)
  const component = n => {
    const k = (n + h / 30) % 12
    const value = lightness - amount * Math.max(-1, Math.min(k - 3, 9 - k, 1))
    return toByte(value * 255)
  }
  return `#${component(0)}${component(8)}${component(4)}`
}

const variableColor = ({ value, color }) => {
  if (color) return color
  const triplet = value.match(HSL_TRIPLET)
  return triplet ? hslToHex(+triplet[1], +triplet[2], +triplet[3]) : null
}

const colorVariables = variables =>
  Object.entries(variables)
    .map(([name, variable]) => [name, variableColor(variable)])
    .filter(([, color]) => color)

const findVariable = (pairs, pattern) => pairs.find(([name]) => pattern.test(name))?.[1] ?? null

const findPainted = (entries, hex) =>
  entries.find(([painted]) => opaque(painted) === opaque(hex))?.[0] ?? null

const findPaintedVariable = (pairs, pattern, entries) => {
  const hex = findVariable(pairs, pattern)
  return hex ? findPainted(entries, hex) : null
}

const sumBy = (pairs, weightOf = ([, weight]) => weight) =>
  pairs.reduce((total, pair) => total + weightOf(pair), 0)

const usage = share => Number(share.toPrecision(2))

const toPalette = (areas, total) =>
  areas.slice(0, PALETTE_SIZE).map(([hex, area]) => ({ hex, usage: usage(area / total) }))

const CANVAS_OVERRIDE_MIN_SHARE = 0.25
const CANVAS_OVERRIDE_RATIO = 2

const pickBackground = (areas, canvas) => {
  const fills = opaqueAreas(areas)
  const [top, topShare] = fills[0] ?? []
  if (!top) return opaque(canvas ?? DEFAULT_CANVAS)
  const canvasHex = canvas && opaque(canvas)
  if (!canvasHex || top === canvasHex) return top
  const shareOf = predicate => sumBy(fills.filter(([hex]) => predicate(hex)))
  const canvasShare = shareOf(hex => hex === canvasHex)
  const rivalShare =
    isLight(top) === isLight(canvasHex) ? topShare : shareOf(hex => isLight(hex) === isLight(top))
  const dominates =
    rivalShare >= Math.max(CANVAS_OVERRIDE_MIN_SHARE, canvasShare * CANVAS_OVERRIDE_RATIO)
  return dominates ? top : canvasHex
}

const opaqueAreas = areas =>
  areas
    .filter(([hex]) => alphaOf(hex) >= BACKGROUND_MIN_ALPHA)
    .map(([hex, area]) => [opaque(hex), area])

const pickInverse = (areas, background) =>
  opaqueAreas(areas).find(([hex]) => isLight(hex) !== isLight(background))?.[0] ?? null

const isSurface = (hex, background) =>
  hex !== background && isLight(hex) === isLight(background) && chroma(hex) < SURFACE_MAX_CHROMA

const pickSurface = (areas, background, declared) => {
  const surfaces = opaqueAreas(areas).filter(([hex]) => isSurface(hex, background))
  const declaredSurface = declared && surfaces.find(([hex]) => hex === opaque(declared))
  return (declaredSurface ?? surfaces[0])?.[0] ?? null
}

const isReadable = (hex, background) =>
  contrastRatio(composite(hex, background), background) >= READABLE_MIN_CONTRAST

const contrastsWith =
  background =>
    ([hex]) =>
      isReadable(hex, background)

const isSolidText = ([hex]) => alphaOf(hex) >= SOLID_TEXT_MIN_ALPHA

const pickText = ({ paragraphs, texts, links }, background, declared) =>
  paragraphs.find(contrastsWith(background))?.[0] ??
  (declared && contrastsWith(background)([declared]) ? declared : null) ??
  texts.filter(isSolidText).find(contrastsWith(background))?.[0] ??
  texts.find(contrastsWith(background))?.[0] ??
  links.find(contrastsWith(background))?.[0] ??
  null

const paragraphColors = ({ paragraphTexts = [], exposedParagraphTexts = [] }) =>
  sumBy(exposedParagraphTexts) >= MIN_EXPOSED_CHARACTERS
    ? [...exposedParagraphTexts, ...paragraphTexts]
    : paragraphTexts

const isMutedText = (hex, text, background) => {
  const seen = composite(hex, background)
  const seenText = composite(text, background)
  return (
    chroma(seen) < MUTED_MAX_CHROMA &&
    contrastRatio(seen, background) < contrastRatio(seenText, background) &&
    isReadable(hex, background)
  )
}

const pickMutedText = (texts, text, background, declared) => {
  if (declared && isMutedText(declared, text, background)) return declared
  const total = sumBy(texts)
  const muted = texts.find(
    ([hex, weight]) => isMutedText(hex, text, background) && weight / total >= MUTED_MIN_SHARE
  )
  return muted ? muted[0] : null
}

const pickBorder = (borders, declared) => {
  return (declared && findPainted(borders, declared)) ?? borders[0]?.[0] ?? null
}

const brandCandidates = ({
  areas,
  total,
  controls,
  links,
  variables,
  background = DEFAULT_CANVAS
}) => {
  const candidates = new Map()
  const candidate = hex => {
    const key = opaque(hex)
    if (!candidates.has(key)) {
      candidates.set(key, {
        hex: key,
        chroma: 0,
        saturation: 0,
        controls: 0,
        links: 0,
        areaShare: 0,
        declared: false
      })
    }
    const entry = candidates.get(key)
    const seen = composite(hex, background)
    entry.chroma = Math.max(entry.chroma, chroma(seen))
    entry.saturation = Math.max(entry.saturation, saturation(seen))
    return entry
  }
  for (const { background, count } of controls) {
    if (background) candidate(background).controls += count
  }
  for (const [hex, count] of links) candidate(hex).links += count
  for (const [hex, area] of areas) candidate(hex).areaShare += area / total
  for (const [name, hex] of variables) {
    const used = candidates.get(opaque(hex))
    if (used && DECLARED_PRIMARY.test(name)) used.declared = true
  }
  return [...candidates.values()]
}

const isAreaOnly = ({ declared, controls, links }) => !declared && controls === 0 && links === 0

const isLoudEnoughForArea = (hex, seenChroma) =>
  luminance(hex) < AREA_ONLY_MAX_LUMINANCE || seenChroma >= AREA_ONLY_MIN_CHROMA

const isVouched = ({
  hex,
  chroma: seenChroma,
  saturation: seenSaturation,
  declared,
  controls,
  links,
  areaShare
}) =>
  !USER_AGENT_LINKS.has(hex) &&
  seenChroma >= GREY_CHROMA &&
  seenSaturation >= MUTED_SATURATION &&
  (declared ||
    controls > 0 ||
    links > 0 ||
    (areaShare >= VOUCHED_AREA_SHARE && isLoudEnoughForArea(hex, seenChroma)))

const brandScore = ({ chroma: seenChroma, controls, links, areaShare, declared }) =>
  (seenChroma / 255) *
    (40 * Math.log2(1 + controls) + 10 * Math.log2(1 + links) + 60 * Math.sqrt(areaShare)) +
  (declared ? DECLARED_BOOST : 0)

const rankBrandColors = context =>
  brandCandidates(context)
    .filter(
      candidate =>
        isVouched(candidate) && candidate.hex !== opaque(context.background ?? DEFAULT_CANVAS)
    )
    .map(candidate => ({
      hex: candidate.hex,
      score: brandScore(candidate),
      isAreaOnly: isAreaOnly(candidate)
    }))
    .sort((a, b) => b.score - a.score || (a.hex < b.hex ? -1 : 1))

const monochromePrimary = (controls, pageBackground) => {
  const fills = new Map()
  for (const { background, count } of controls) {
    if (
      !background ||
      alphaOf(background) < BACKGROUND_MIN_ALPHA ||
      isLight(opaque(background)) === isLight(pageBackground)
    ) {
      continue
    }
    fills.set(opaque(background), (fills.get(opaque(background)) || 0) + count)
  }
  const [top] = [...fills.entries()].sort((a, b) => b[1] - a[1])
  return top && top[1] >= MONOCHROME_MIN_CONTROLS ? top[0] : null
}

const HEX = /^#[0-9A-F]{6}(?:[0-9A-F]{2})?$/

const logoPrimary = logoColors =>
  logoColors
    .map(({ hex, share }) => ({ hex: String(hex).toUpperCase(), share }))
    .filter(({ hex }) => HEX.test(hex))
    .map(({ hex, share }) => ({ hex: opaque(hex), share }))
    .find(({ hex, share }) => share >= LOGO_MIN_SHARE && !isGrey(hex))?.hex ?? null

const variableKind = (value, color) => {
  if (color) return color
  if (LENGTH.test(value) || FONT_STACK.test(value)) return value
  return null
}

const toVariables = variables =>
  Object.fromEntries(
    Object.keys(variables)
      .filter(name => !FRAMEWORK_VARIABLE.test(name))
      .sort()
      .map(name => [name, variableKind(variables[name].value, variableColor(variables[name]))])
      .filter(([, value]) => value !== null)
      .slice(0, MAX_VARIABLES)
  )

const mergeTallies = (...tallies) => {
  const merged = new Map()
  for (const [hex, weight] of tallies.flat()) merged.set(hex, (merged.get(hex) ?? 0) + weight)
  return [...merged].sort(([, a], [, b]) => b - a)
}

const bodyTexts = raw =>
  mergeTallies(
    raw.texts,
    (raw.linkTexts ?? []).filter(([hex]) => isGrey(hex))
  )

module.exports = (raw, { logoColors = [] } = {}) => {
  const controls = callsToAction(raw.controls)
  const areas = raw.paint
  const total = sumBy(areas) || 1
  const variables = colorVariables(raw.variables)
  const background = pickBackground(areas, raw.canvas)
  const texts = bodyTexts(raw)
  const text = pickText(
    { paragraphs: paragraphColors(raw), texts, links: raw.links },
    background,
    findPaintedVariable(variables, TEXT_VARIABLE, texts)
  )
  const ranked = rankBrandColors({
    areas,
    total,
    controls,
    links: raw.links,
    variables,
    background
  })
  const primary =
    ranked.find(candidate => !candidate.isAreaOnly)?.hex ??
    logoPrimary(logoColors) ??
    monochromePrimary(controls, background) ??
    ranked[0]?.hex ??
    null
  const accent =
    (primary &&
      ranked.find(
        ({ hex }) =>
          hex !== primary &&
          chroma(hex) >= ACCENT_MIN_CHROMA &&
          hueDistance(hex, primary) >= ACCENT_MIN_HUE_DISTANCE
      )?.hex) ??
    null

  return {
    primary,
    accent,
    background,
    surface: pickSurface(areas, background, findVariable(variables, SURFACE_VARIABLE)),
    inverse: pickInverse(areas, background),
    text,
    textMuted:
      text &&
      pickMutedText(
        texts,
        text,
        background,
        findPaintedVariable(variables, MUTED_TEXT_VARIABLE, texts)
      ),
    border: pickBorder(raw.borders, findVariable(variables, BORDER_VARIABLE)),
    palette: toPalette(areas, total),
    variables: toVariables(raw.variables)
  }
}

module.exports.hslToHex = hslToHex
module.exports.rankBrandColors = rankBrandColors
