'use strict'

const { MAX_STYLESHEET_FACES } = require('../limits')
const { scanCss, skipString, splitDeclarations, splitTopLevel } = require('./css')

const ROOT_FONT_SIZE = 16
const MAX_MOTION = 3
const WIDTH_FEATURE = /(min|max)-width\s*:\s*([\d.]+)(px|em|rem)/gi
const RANGE_AFTER = /width\s*(>=|<=|>|<)\s*([\d.]+)(px|em|rem)/gi
const RANGE_BEFORE = /(?<![\d.])([\d.]+)(px|em|rem)\s*(>=|<=|>|<)\s*width/gi
const SOURCE_FORMAT = /format\(\s*["']?([\w-]+)/i
const ESCAPE = /\\(.)/g
const TIME = /(?<![\w.-])([\d.]+)(ms|s)\b/i
const EASING =
  /cubic-bezier\([^()]{0,64}\)|steps\([^()]{0,32}\)|\b(?:ease-in-out|ease-in|ease-out|ease|linear)\b/i
const TRANSITION_PROPERTIES = new Set([
  'transition',
  'transition-duration',
  'transition-timing-function'
])
const WEBKIT = '-webkit-'
const TRANSITION = /transition/i

const MIN = 'min'
const MAX = 'max'
const RANGE_KIND = { '>=': MIN, '>': MIN, '<=': MAX, '<': MAX }
const FLIPPED = { '>=': '<=', '>': '<', '<=': '>=', '<': '>' }

const toPx = (value, unit) =>
  Math.round(Number(value) * (unit.toLowerCase() === 'px' ? 1 : ROOT_FONT_SIZE))

const mediaWidths = prelude => [
  ...[...prelude.matchAll(WIDTH_FEATURE)].map(([, kind, value, unit]) => ({
    kind: kind.toLowerCase(),
    px: toPx(value, unit)
  })),
  ...[...prelude.matchAll(RANGE_AFTER)].map(([, operator, value, unit]) => ({
    kind: RANGE_KIND[operator],
    px: toPx(value, unit)
  })),
  ...[...prelude.matchAll(RANGE_BEFORE)].map(([, value, unit, operator]) => ({
    kind: RANGE_KIND[FLIPPED[operator]],
    px: toPx(value, unit)
  }))
]

const MAX_BREAKPOINTS = 40
const MAX_FACE_SOURCES = 8

const countInto = (counts, key) => counts.set(key, (counts.get(key) || 0) + 1)

const MAX_BREAKPOINT_PX = 4000

const toBreakpoints = preludes => {
  const widths = [...preludes]
    .flatMap(screenQueries)
    .flatMap(mediaWidths)
    .filter(width => width.px > 0 && width.px <= MAX_BREAKPOINT_PX)
  const mins = new Set(widths.filter(({ kind }) => kind === MIN).map(width => width.px))
  const counts = new Map()
  for (const { kind, px } of widths) if (!(kind === MAX && mins.has(px + 1))) countInto(counts, px)
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, MAX_BREAKPOINTS)
    .map(([px]) => px)
    .sort((a, b) => a - b)
}

const MEDIA_RULE = /^@media\b/i
const PRINT_QUERY = /^(?:only\s+)?print\b/i

const screenQueries = prelude =>
  splitTopLevel(prelude.replace(MEDIA_RULE, '')).filter(query => !PRINT_QUERY.test(query.trim()))

const isMediaPrelude = prelude => MEDIA_RULE.test(prelude) && screenQueries(prelude).length > 0

const isPrintOnlyMedia = media => {
  const queries = splitTopLevel(media.replace(MEDIA_RULE, ''))
    .map(query => query.trim())
    .filter(Boolean)
  return queries.length > 0 && queries.every(query => PRINT_QUERY.test(query))
}

const isPrintOnlyRule = prelude => MEDIA_RULE.test(prelude) && isPrintOnlyMedia(prelude)

const IMPORT_RULE = /^@import\s*/i
const IMPORT_TARGET = /^(?:url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"'\s]*))\s*\)|"([^"]*)"|'([^']*)')/i
const LAYER_CONDITION = /^\s*layer\b/i
const SUPPORTS_CONDITION = /^\s*supports\b/i

const closingParen = text => {
  let depth = 0
  for (let index = 0; index < text.length; index++) {
    const char = text[index]
    if (char === '\\') index++
    else if (char === '"' || char === "'") index = skipString(text, index) - 1
    else if (char === '(') depth++
    else if (char === ')' && --depth === 0) return index
  }
  return text.length
}

const skipCondition = (text, condition) => {
  const match = text.match(condition)
  if (!match) return text
  const rest = text.slice(match[0].length)
  return rest.startsWith('(') ? rest.slice(closingParen(rest) + 1) : rest
}

const resolveUrl = (url, base) => {
  try {
    return new URL(url, base).href
  } catch {
    return null
  }
}

const importOf = (statement, base) => {
  if (!IMPORT_RULE.test(statement)) return null
  const rest = statement.replace(IMPORT_RULE, '')
  const target = rest.match(IMPORT_TARGET)
  if (!target) return null
  const media = skipCondition(
    skipCondition(rest.slice(target[0].length), LAYER_CONDITION),
    SUPPORTS_CONDITION
  )
  return {
    url: resolveUrl(
      target.slice(1).find(part => part !== undefined),
      base
    ),
    isPrintOnly: isPrintOnlyMedia(media)
  }
}

const FILE_EXTENSION = /\.([\w-]+)$/

const formatOf = (url, declared) =>
  (declared ?? new URL(url).pathname.match(FILE_EXTENSION)?.[1])?.toLowerCase() ?? null

const URL_OPENER = 'url('

const isSpace = char =>
  char === ' ' || char === '\t' || char === '\n' || char === '\r' || char === '\f'

const skipSpaces = (text, index) => {
  while (index < text.length && isSpace(text[index])) index++
  return index
}

const readUrl = part => {
  const opener = part.toLowerCase().indexOf(URL_OPENER)
  if (opener === -1) return null
  const start = skipSpaces(part, opener + URL_OPENER.length)
  const quote = part[start]
  if (quote === '"' || quote === "'") {
    const end = part.indexOf(quote, start + 1)
    return end === -1 ? null : part.slice(start + 1, end)
  }
  const end = part.indexOf(')', start)
  return end === -1 ? null : part.slice(start, end).trim()
}

const toSource = part => {
  const source = readUrl(part)
  return source ? { source, format: part.match(SOURCE_FORMAT)?.[1] } : null
}

const unquoteFamily = value =>
  value
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(ESCAPE, '$1')

const toFontFaces = (declarations, base) => {
  const descriptor = Object.fromEntries(declarations)
  const family = descriptor['font-family'] && unquoteFamily(descriptor['font-family'])
  if (!family || !descriptor.src) return []
  return splitTopLevel(descriptor.src)
    .slice(0, MAX_FACE_SOURCES)
    .map(toSource)
    .filter(source => source && source.source && !source.source.startsWith('data:'))
    .map(({ source, format }) => [resolveUrl(source, base), format])
    .filter(([url]) => url)
    .map(([url, format]) => ({
      family,
      url,
      format: formatOf(url, format),
      weight: descriptor['font-weight'] ?? '400',
      style: descriptor['font-style'] ?? 'normal',
      unicodeRange: descriptor['unicode-range'] ?? null
    }))
}

const transitionValues = declarations => {
  const unprefixed = declarations.filter(([name]) => TRANSITION_PROPERTIES.has(name))
  const chosen = unprefixed.length
    ? unprefixed
    : declarations.filter(
      ([name]) => name.startsWith(WEBKIT) && TRANSITION_PROPERTIES.has(name.slice(WEBKIT.length))
    )
  return chosen.map(([, value]) => value)
}

const topKeys = counts =>
  [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, MAX_MOTION)
    .map(([key]) => key)

const countMotion = (declarations, durations, easings) => {
  for (const value of transitionValues(declarations)) {
    for (const layer of splitTopLevel(value)) {
      const time = layer.match(TIME)
      if (time) {
        const ms = Math.round(Number(time[1]) * (time[2].toLowerCase() === 's' ? 1000 : 1))
        if (ms > 0) countInto(durations, ms)
      }
      const easing = layer.match(EASING)
      if (easing) countInto(easings, easing[0].toLowerCase().replace(/\s+/g, ' '))
    }
  }
}

const analyzeSheet = ({ text, url, media = '', imported = false }) => {
  const sheet = {
    url,
    imported,
    isPrintOnly: isPrintOnlyMedia(media),
    imports: [],
    preludes: [],
    fontFaces: [],
    durations: new Map(),
    easings: new Map()
  }
  scanCss(text, {
    skipBlock: isPrintOnlyRule,
    onStatement: statement => {
      const rule = importOf(statement, url)
      if (rule?.url) sheet.imports.push(rule)
    },
    onPrelude: prelude => {
      if (isMediaPrelude(prelude)) sheet.preludes.push(prelude)
    },
    onRule: ({ preludes: stack, block }) => {
      if (stack.at(-1)?.toLowerCase() === '@font-face') {
        const room = MAX_STYLESHEET_FACES - sheet.fontFaces.length
        if (room > 0) {
          sheet.fontFaces.push(...toFontFaces(splitDeclarations(block), url).slice(0, room))
        }
      } else if (TRANSITION.test(block)) {
        countMotion(splitDeclarations(block), sheet.durations, sheet.easings)
      }
    }
  })
  return sheet
}

const printedIn = sheets => {
  const printed = new Set()
  const shown = new Set()
  const importedAt = new Map()
  for (const sheet of sheets.filter(sheet => sheet.imported)) {
    if (!importedAt.has(sheet.url)) importedAt.set(sheet.url, [])
    importedAt.get(sheet.url).push(sheet)
  }
  const reachFrom = (sheet, inPrint) => {
    const pending = [[sheet, inPrint]]
    while (pending.length) {
      const [importer, importerInPrint] = pending.pop()
      for (const { url, isPrintOnly } of importer.imports) {
        const reached = importerInPrint || isPrintOnly ? printed : shown
        if (reached.has(url)) continue
        reached.add(url)
        for (const child of importedAt.get(url) ?? []) pending.push([child, reached === printed])
      }
    }
  }
  for (const sheet of sheets.filter(sheet => !sheet.imported)) reachFrom(sheet, sheet.isPrintOnly)
  const isReached = ({ url }) => printed.has(url) || shown.has(url)
  for (const sheet of sheets) {
    if (sheet.imported && !isReached(sheet)) reachFrom(sheet, false)
  }
  return sheet =>
    sheet.isPrintOnly || (sheet.imported && printed.has(sheet.url) && !shown.has(sheet.url))
}

const mergeCounts = (target, counts) => {
  for (const [key, count] of counts) target.set(key, (target.get(key) || 0) + count)
}

const analyzeStylesheets = sheets => {
  const analyzed = sheets.map(analyzeSheet)
  const isPrinted = printedIn(analyzed)
  const preludes = new Set()
  const fontFaces = []
  const durations = new Map()
  const easings = new Map()
  for (const sheet of analyzed.filter(sheet => !isPrinted(sheet))) {
    for (const prelude of sheet.preludes) preludes.add(prelude)
    fontFaces.push(...sheet.fontFaces.slice(0, MAX_STYLESHEET_FACES - fontFaces.length))
    mergeCounts(durations, sheet.durations)
    mergeCounts(easings, sheet.easings)
  }
  return {
    breakpoints: toBreakpoints(preludes),
    fontFaces,
    motion: durations.size
      ? { durations: topKeys(durations).sort((a, b) => a - b), easings: topKeys(easings) }
      : null
  }
}

const asSheets = texts => texts.map(text => ({ text, url: null }))

const parseBreakpoints = texts => analyzeStylesheets(asSheets(texts)).breakpoints
const parseFontFaces = sheets => analyzeStylesheets(sheets).fontFaces
const parseMotion = texts => analyzeStylesheets(asSheets(texts)).motion

module.exports = {
  analyzeStylesheets,
  isPrintOnlyMedia,
  parseBreakpoints,
  parseFontFaces,
  parseMotion
}
