'use strict'

const { MAX_FAMILY_LENGTH, MAX_FONT_FACES, MAX_STYLESHEET_FACES } = require('../limits')

const MIN_STYLE_CHARACTERS = 200
const MIN_BODY_SIZE = 12
const MIN_PROSE_CHARACTERS = 40
const MAX_PARAGRAPH_SIZE = 24
const MIN_FAMILY_SHARE = 0.02
const DISPLAY_MIN_CHARACTERS = 20
const WEIGHT_KEYWORDS = { normal: 400, bold: 700 }
const LATIN_RANGE = /U\+0{0,4}(?:0|20)\b|U\+0{0,4}(?:0|1|2)[0-9A-F]?\?/i
const MAX_FILES = 12
const SYSTEM_FAMILIES = new Set([
  '-apple-system',
  'blinkmacsystemfont',
  'system-ui',
  'ui-sans-serif',
  'segoe ui'
])
const SYSTEM_FAMILIES_CHROME_SKIPS = new Set([
  '-apple-system',
  'blinkmacsystemfont',
  'ui-sans-serif'
])
const GENERIC_FAMILIES_CHROME_PAINTS = new Set([
  'serif',
  'sans-serif',
  'monospace',
  'cursive',
  'fantasy',
  'math',
  'system-ui',
  '"system-ui"'
])
const BUILDER_HASH_MIN_LENGTH = 5
const HEX_DIGITS = /^[0-9a-f]+$/i
const FALLBACK_ALIAS = /(?:^__.+_Fallback_[0-9a-f]+$|\sFallback$)/i
const BUILDER_PREFIX = /^(?:wfont_[0-9a-f]+_|orig_)/i
const FONT_HOSTS = [
  [/(^|\.)fonts\.(gstatic|googleapis)\.com$/, 'google'],
  [/(^|\.)(use|p)\.typekit\.net$/, 'adobe']
]

const unquote = name => name.trim().replace(/^["']|["']$/g, '')

const unhash = family => {
  if (!family.startsWith('__')) return family
  const separator = family.lastIndexOf('_')
  const hash = family.slice(separator + 1)
  if (separator <= 2 || hash.length < BUILDER_HASH_MIN_LENGTH || !HEX_DIGITS.test(hash)) {
    return family
  }
  return family.slice(2, separator).replace(/_/g, ' ')
}

const cleanFamily = name => unhash(unquote(name).replace(BUILDER_PREFIX, ''))

const MAX_STACK_NAMES = 16
const STACK_NAME = /(?:"(?:\\.?|[^"\\])*"?|'(?:\\.?|[^'\\])*'?|[^,"'])+/gs

const squash = family => family.toLowerCase().replace(/[\s_-]/g, '')

const lowerCased = families => new Set(families.map(family => family.toLowerCase()))

const isSameFace = (a, b, declared) => {
  const [lowerA, lowerB] = [a.toLowerCase(), b.toLowerCase()]
  return (
    lowerA === lowerB ||
    (squash(a) === squash(b) &&
      !SYSTEM_FAMILIES.has(lowerA) &&
      !SYSTEM_FAMILIES.has(lowerB) &&
      !(declared.has(lowerA) && declared.has(lowerB)))
  )
}

const namesOf = stack => {
  const names = []
  for (const [name] of stack.matchAll(STACK_NAME)) {
    names.push(name.trim())
    if (names.length === MAX_STACK_NAMES) break
  }
  return names
}

const toFamilies = names =>
  names
    .map(unquote)
    .filter(name => name && !FALLBACK_ALIAS.test(name))
    .map(cleanFamily)

const splitStack = stack => toFamilies(namesOf(stack))

const isPaintedGeneric = name => GENERIC_FAMILIES_CHROME_PAINTS.has(name.toLowerCase())

const beforeGeneric = names => {
  const end = names.findIndex(isPaintedGeneric)
  return end === -1 ? names : names.slice(0, end)
}

const loadedMatch = (stack, { loaded, declared }) => {
  const names = namesOf(stack)
  const face = toFamilies(beforeGeneric(names)).find(family => loaded.has(family.toLowerCase()))
  return (
    face && {
      face: face.toLowerCase(),
      spelling: toFamilies(names).find(family => isSameFace(family, face, declared))
    }
  )
}

const endsInSystemFont = stack => {
  const generic = namesOf(stack).find(isPaintedGeneric)
  return !generic || ['sans-serif', 'system-ui'].includes(unquote(generic).toLowerCase())
}

const isSystemStack = (stack, fontSet) => {
  const first = (splitStack(stack)[0] || '').toLowerCase()
  if (!SYSTEM_FAMILIES_CHROME_SKIPS.has(first)) return SYSTEM_FAMILIES.has(first)
  return !loadedMatch(stack, fontSet) && endsInSystemFont(stack)
}

const paintedFace = (stack, fontSet) => {
  if (isSystemStack(stack, fontSet)) return 'system-ui'
  const match = loadedMatch(stack, fontSet)
  return match ? `loaded:${match.face}` : stack
}

const headingStacks = ({ headings, headline }) =>
  [headline, ...Object.values(headings ?? {})].filter(Boolean).map(({ family }) => family)

const spellingsByFace = (stacks, fontSet) => {
  const spellings = new Map()
  for (const stack of stacks) {
    const match = !isSystemStack(stack, fontSet) && loadedMatch(stack, fontSet)
    if (match && !spellings.has(match.face)) spellings.set(match.face, match.spelling)
  }
  return spellings
}

const unloadedName = (stack, { declared }) => {
  const isAvailable = family =>
    !declared.has(family.toLowerCase()) && !SYSTEM_FAMILIES_CHROME_SKIPS.has(family.toLowerCase())
  return namesOf(stack).find(name => isPaintedGeneric(name) || toFamilies([name]).some(isAvailable))
}

const renderedFamily = (stack, fontSet) => {
  if (isSystemStack(stack, fontSet)) return 'system-ui'
  const match = loadedMatch(stack, fontSet)
  if (match) return fontSet.spellings.get(match.face) ?? match.spelling
  const name = unloadedName(stack, fontSet)
  return name ? toFamilies([name])[0] : null
}

const paintsNamedFont = (stack, fontSet) =>
  !isSystemStack(stack, fontSet) &&
  (Boolean(loadedMatch(stack, fontSet)) || !isPaintedGeneric(unloadedName(stack, fontSet)))

const toScaleEntry = (style, fontSet) =>
  style && {
    font: renderedFamily(style.family, fontSet),
    size: style.size,
    weight: style.weight,
    lineHeight: style.lineHeight,
    letterSpacing: style.letterSpacing
  }

const mostUsed = (textStyles, predicate) =>
  textStyles.find(
    ([style, characters]) => characters >= MIN_STYLE_CHARACTERS && predicate(style)
  )?.[0] ?? null

const addUp = (paragraphs, keyOf) => {
  const sums = new Map()
  for (const paragraph of paragraphs) {
    const key = keyOf(paragraph)
    const sum = sums.get(key) ?? { ...paragraph, characters: 0 }
    sum.characters += paragraph.characters
    sums.set(key, sum)
  }
  return [...sums.values()].sort((a, b) => b.characters - a.characters)
}

const paragraphStyle = (paragraphStyles, fontSet) => {
  const paragraphs = paragraphStyles
    .filter(([{ size }]) => size <= MAX_PARAGRAPH_SIZE)
    .map(([style, characters]) => ({
      style,
      characters,
      face: `${style.size} ${paintedFace(style.family, fontSet)}`
    }))
  const styles = addUp(paragraphs, ({ face, style: { weight, lineHeight, letterSpacing } }) =>
    [weight, lineHeight, letterSpacing, face].join(' ')
  )
  const [top] = addUp(styles, ({ face }) => face)
  return top && top.characters >= MIN_STYLE_CHARACTERS ? top.style : null
}

const pickBody = ({ textStyles, paragraphStyles, exposedParagraphStyles }, fontSet) => {
  const paragraph =
    paragraphStyle(exposedParagraphStyles, fontSet) ?? paragraphStyle(paragraphStyles, fontSet)
  if (paragraph) return paragraph
  const dominant = textStyles[0]?.[0] ?? null
  const [prose] = textStyles
    .filter(
      ([{ size }]) => size >= Math.min(MIN_BODY_SIZE, dominant.size) && size <= MAX_PARAGRAPH_SIZE
    )
    .map(([style, characters, linked = 0]) => [style, characters - linked])
    .sort(([, a], [, b]) => b - a)
  return prose?.[1] >= MIN_PROSE_CHARACTERS ? prose[0] : dominant
}

const toScale = (raw, fontSet) => {
  const { textStyles, headings, headline, code } = raw
  const body = pickBody(raw, fontSet)
  const { H2: h2, H3: h3, H4: h4 } = headings
  const h1 = headings.H1 ?? (body && headline?.size > body.size ? headline : null)
  const leadCeiling = (h3 ?? h2 ?? h1)?.size ?? Infinity
  const pick = predicate => (body ? mostUsed(textStyles, predicate) : null)
  const display = h1
    ? textStyles.find(
      ([style, characters]) => style.size > h1.size && characters >= DISPLAY_MIN_CHARACTERS
    )?.[0] ?? null
    : null

  return Object.fromEntries(
    Object.entries({
      display,
      h1,
      h2,
      h3,
      h4,
      lead: pick(style => style.size > body.size && style.size < leadCeiling),
      body,
      small: pick(style => style.size < body.size),
      code
    }).map(([name, style]) => [name, toScaleEntry(style, fontSet) ?? null])
  )
}

const fontRole = (stack, isCode, isBodyFamily) => {
  const generic = namesOf(stack)
    .map(name => name.toLowerCase())
    .find(name => isPaintedGeneric(name) || name === 'ui-monospace')
  if ((isCode && !isBodyFamily) || generic === 'monospace' || generic === 'ui-monospace') {
    return 'mono'
  }
  if (generic === 'serif') return 'serif'
  return isBodyFamily ? 'sans' : 'display'
}

const fontSource = (files, faces) => {
  for (const { url } of files) {
    const host = new URL(url).hostname
    const match = FONT_HOSTS.find(([pattern]) => pattern.test(host))
    if (match) return match[1]
  }
  return files.length || faces.length ? 'self-hosted' : 'system'
}

const toWeight = value => WEIGHT_KEYWORDS[value] ?? Number(value)

const fontWeights = (faces, usedWeights) => {
  const ranges = faces
    .map(({ weight }) => String(weight).split(/\s+/).map(toWeight).filter(Number.isFinite))
    .filter(range => range.length)
  if (ranges.some(range => range.length > 1)) {
    const bounds = ranges.flat()
    return { variable: true, weights: [Math.min(...bounds), Math.max(...bounds)] }
  }
  const weights = ranges.length ? ranges.flat() : usedWeights
  return { variable: false, weights: [...new Set(weights)].sort((a, b) => a - b) }
}

const isLatin = ({ unicodeRange }) => !unicodeRange || LATIN_RANGE.test(unicodeRange)

const pickFiles = faces => {
  const byVariant = new Map()
  for (const face of faces) {
    const variant = `${face.weight}|${face.style}`
    const current = byVariant.get(variant)
    if (!current || (!isLatin(current) && isLatin(face))) byVariant.set(variant, face)
  }
  return [...byVariant.values()]
    .slice(0, MAX_FILES)
    .map(({ url, format, weight, style }) => ({ url, format, weight, style }))
}

const allParagraphStyles = ({ paragraphStyles, exposedParagraphStyles }) => [
  ...paragraphStyles,
  ...exposedParagraphStyles
]

const familyUsage = (raw, fontSet) => {
  const usage = new Map()
  const record = (stack, characters) => {
    const family = renderedFamily(stack, fontSet)
    if (!family) return
    const entry = usage.get(family) ?? { stack, characters: 0, isNamed: false }
    entry.characters += characters
    entry.isNamed ||= paintsNamedFont(stack, fontSet)
    usage.set(family, entry)
  }
  for (const [stack, characters] of raw.families) record(stack, characters)
  for (const stack of headingStacks(raw)) record(stack, 0)
  for (const [{ family }] of allParagraphStyles(raw)) record(family, 0)
  return usage
}

const facesByFamily = fontFaces => {
  const grouped = new Map()
  for (const face of fontFaces.slice(0, MAX_STYLESHEET_FACES)) {
    if (face.family.length > MAX_FAMILY_LENGTH) continue
    const key = cleanFamily(face.family).toLowerCase()
    if (!grouped.has(key)) grouped.set(key, [])
    grouped.get(key).push(face)
  }
  return grouped
}

const toFonts = (raw, scale, fontSet, fontFaces) => {
  const usage = familyUsage(raw, fontSet)
  const stylesheetFaces = facesByFamily(fontFaces)
  const total = [...usage.values()].reduce((sum, { characters }) => sum + characters, 0)
  const bodyFamilies = new Set(
    [...raw.textStyles, ...allParagraphStyles(raw)].map(([style]) =>
      renderedFamily(style.family, fontSet)
    )
  )
  const usedWeights = family =>
    Object.values(scale)
      .filter(entry => entry?.font === family)
      .map(({ weight }) => weight)

  return [...usage.entries()]
    .filter(
      ([family, { characters }]) =>
        characters / total >= MIN_FAMILY_SHARE ||
        family === scale.h1?.font ||
        family === scale.body?.font ||
        family === scale.code?.font ||
        (characters === 0 && usedWeights(family).length > 0)
    )
    .sort((a, b) => b[1].characters - a[1].characters)
    .map(([family, { stack, isNamed }]) => {
      const isFamily = name => isSameFace(name, family, fontSet.declared)
      const isOwnFace = name => isNamed && isFamily(name)
      const faces = raw.fonts.filter(face => face.loaded && isOwnFace(cleanFamily(face.family)))
      const files = pickFiles(
        [...stylesheetFaces].filter(([name]) => isOwnFace(name)).flatMap(([, grouped]) => grouped)
      )
      return {
        family,
        role: fontRole(stack, family === scale.code?.font, bodyFamilies.has(family)),
        fallbacks: splitStack(stack).filter(fallback => !isFamily(fallback)),
        ...fontWeights(faces, usedWeights(family)),
        source: family === 'system-ui' ? 'system' : fontSource(files, faces),
        files
      }
    })
}

const capFamily = family => {
  if (typeof family !== 'string' || family.length <= MAX_FAMILY_LENGTH) return family
  const lastSeparator = family.lastIndexOf(',', MAX_FAMILY_LENGTH)
  return family.slice(0, lastSeparator > 0 ? lastSeparator : MAX_FAMILY_LENGTH)
}

const capStyle = style => style && { ...style, family: capFamily(style.family) }

const capStyles = styles => styles.map(([style, characters]) => [capStyle(style), characters])

const mergeCapped = pairs => {
  const merged = new Map()
  for (const [key, weight] of pairs) merged.set(key, (merged.get(key) || 0) + weight)
  return [...merged]
}

const withCappedFamilies = raw => ({
  ...raw,
  families: mergeCapped(raw.families.map(([family, weight]) => [capFamily(family), weight])),
  textStyles: raw.textStyles.map(([style, ...weights]) => [capStyle(style), ...weights]),
  paragraphStyles: capStyles(raw.paragraphStyles),
  exposedParagraphStyles: capStyles(raw.exposedParagraphStyles),
  headline: capStyle(raw.headline),
  headings: Object.fromEntries(
    Object.entries(raw.headings).map(([tag, style]) => [tag, capStyle(style)])
  ),
  code: capStyle(raw.code),
  fonts: raw.fonts.filter(face => face.family.length <= MAX_FAMILY_LENGTH).slice(0, MAX_FONT_FACES)
})

const PATCH_FACE_MAX_CODE_POINTS = 32
const HEX_RADIX = 16
const WILDCARD = /\?/g

const rangeSize = part => {
  const [start, end] = part.trim().replace(/^U\+/i, '').split('-')
  const wildcards = start.match(WILDCARD)?.length ?? 0
  if (wildcards) return HEX_RADIX ** wildcards
  const first = parseInt(start, HEX_RADIX)
  const last = end === undefined ? first : parseInt(end, HEX_RADIX)
  return last - first + 1
}

const coveredCodePoints = unicodeRange =>
  unicodeRange
    ? unicodeRange.split(',').reduce((total, part) => total + rangeSize(part), 0)
    : Infinity

const isPatchFace = face => coveredCodePoints(face.unicodeRange) <= PATCH_FACE_MAX_CODE_POINTS

const patchFamilies = fonts => {
  const families = new Map()
  for (const face of fonts) {
    const family = cleanFamily(face.family)
    families.set(family, (families.get(family) ?? true) && isPatchFace(face))
  }
  return new Set([...families].filter(([, patch]) => patch).map(([family]) => family))
}

module.exports = (untrusted, { fontFaces = [] } = {}) => {
  const raw = withCappedFamilies(untrusted)
  const patches = patchFamilies(raw.fonts)
  const typefaces = raw.fonts.filter(face => !patches.has(cleanFamily(face.family)))
  const fontSet = {
    loaded: lowerCased(typefaces.filter(face => face.loaded).map(face => cleanFamily(face.family))),
    declared: lowerCased(raw.fonts.map(face => cleanFamily(face.family)))
  }
  const talliedStacks = raw.families.map(([stack]) => stack)
  fontSet.spellings = spellingsByFace([...talliedStacks, ...headingStacks(raw)], fontSet)
  const scale = toScale(raw, fontSet)
  return { fonts: toFonts(raw, scale, fontSet, fontFaces), scale }
}

module.exports.cleanFamily = cleanFamily
module.exports.splitStack = splitStack
