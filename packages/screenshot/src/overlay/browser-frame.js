'use strict'

const sharp = require('sharp')

const THEMES = {
  dark: {
    barTop: '#3a3a3d',
    barBottom: '#2e2e31',
    border: '#161618',
    control: '#626263',
    controlEdge: '#737375',
    icon: '#a8a8aa',
    newTab: '#232326',
    text: '#dcdcde',
    window: '#2c2d30'
  },
  light: {
    barTop: '#e6e5e5',
    barBottom: '#cecece',
    border: '#b1b1b3',
    control: '#f6f6f6',
    controlEdge: '#d5d4d4',
    icon: '#666666',
    newTab: '#bdbdbd',
    text: '#3d3d3d',
    window: '#ffffff'
  }
}

const BAR_HEIGHT = 38
const CORNER_RADIUS = 6
const CONTROL = { top: 7, height: 23, radius: 4 }
const BUTTON_WIDTH = 37
const NAV_WIDTH = 25
const NEW_TAB_WIDTH = 24
const GAP = 12
const BUTTON_GAP = 8
const NEW_TAB_GAP = 9
const LIGHTS = [
  { x: 19, fill: '#ff5f57' },
  { x: 39, fill: '#febc2e' },
  { x: 59, fill: '#28c840' }
]
const LIGHT_RADIUS = 6
const LIGHTS_END = 72
const TOOLBAR_LEFT = { back: 78, forward: 104, sidebar: 140, end: 177 }
const MIN_TOOLBAR_WIDTH = 560
const ADDRESS_BAR_SHARE = 0.4
const ADDRESS_TEXT = {
  fontSize: 12,
  padding: 8,
  baseline: 4.2,
  fontFamily: "-apple-system, 'SF Pro Text', 'Helvetica Neue', Helvetica, Arial, sans-serif"
}
const ELLIPSIS = '\u2026'
const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const MAX_LABEL_LENGTH = 2048
const LAYOUT_END = { text: ' \u2588', fill: '#ff0000' }
const C1_CONTROLS = { first: '\u007F', last: '\u009F' }
const XML_ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;' }
const XML_NONCHARACTERS = new Set(['\uFFFE', '\uFFFF'])
const SHADOW = { blur: 20, offsetY: 16, opacity: 0.35, stops: 9 }

const control = (x, width, colors) =>
  `<rect x="${x}" y="${CONTROL.top}" width="${width}" height="${CONTROL.height}" rx="${CONTROL.radius}" fill="${colors.control}" stroke="${colors.controlEdge}" stroke-width="0.5"/>`

const icon = (d, colors) =>
  `<path d="${d}" fill="none" stroke="${colors.icon}" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>`

const leftToolbar = colors => {
  const { back, forward, sidebar } = TOOLBAR_LEFT
  const middle = CONTROL.top + CONTROL.height / 2
  return [
    control(back, NAV_WIDTH, colors),
    icon(`M${back + 14} ${middle - 5}l-5 5l5 5`, colors),
    control(forward, NAV_WIDTH, colors),
    icon(`M${forward + 11} ${middle - 5}l5 5l-5 5`, colors),
    control(sidebar, BUTTON_WIDTH, colors),
    icon(`M${sidebar + 11} ${middle - 6}h15v12h-15z M${sidebar + 16} ${middle - 6}v12`, colors)
  ].join('')
}

const rightToolbar = (width, colors) => {
  const newTab = width - NEW_TAB_WIDTH
  const tabs = newTab - NEW_TAB_GAP - BUTTON_WIDTH
  const share = tabs - BUTTON_GAP - BUTTON_WIDTH
  const middle = CONTROL.top + CONTROL.height / 2
  const center = newTab + NEW_TAB_WIDTH / 2
  return [
    control(share, BUTTON_WIDTH, colors),
    icon(
      `M${share + 14} ${middle - 2}h-2v9h13v-9h-2 M${share + 18.5} ${middle + 3}v-11 M${
        share + 15.5
      } ${middle - 5}l3-3l3 3`,
      colors
    ),
    control(tabs, BUTTON_WIDTH, colors),
    icon(`M${tabs + 13} ${middle - 2}h9v9h-9z M${tabs + 16} ${middle - 2}v-3h9v9h-3`, colors),
    `<rect x="${newTab}" y="${CONTROL.top + 5}" width="${NEW_TAB_WIDTH}" height="${
      BAR_HEIGHT - CONTROL.top - 6
    }" fill="${colors.newTab}"/>`,
    icon(`M${center} ${middle - 3}v12 M${center - 6} ${middle + 3}h12`, colors)
  ].join('')
}

const addressBarBox = (width, hasToolbar) => {
  if (!hasToolbar) {
    const x = LIGHTS_END + GAP / 2
    return { x, width: Math.max(width - GAP - x, 0) }
  }
  const barWidth = width * ADDRESS_BAR_SHARE
  return { x: Math.max((width - barWidth) / 2, TOOLBAR_LEFT.end + GAP), width: barWidth }
}

const escapeXml = text => text.replace(/[&<>]/g, char => XML_ENTITIES[char])

const isC1Control = char => char >= C1_CONTROLS.first && char <= C1_CONTROLS.last

const isDrawnChar = char => char >= ' ' && !isC1Control(char) && !XML_NONCHARACTERS.has(char)

const drawnText = url => Array.from(url.replaceAll('\t', ' ')).filter(isDrawnChar).join('').trim()

const textMarkup = (attributes, fill, content) =>
  `<text ${attributes} font-family="${ADDRESS_TEXT.fontFamily}" font-size="${ADDRESS_TEXT.fontSize}" fill="${fill}">${content}</text>`

const textElement = (attributes, text, colors) =>
  textMarkup(attributes, colors.text, escapeXml(text))

const NO_INK = { width: 0, left: 0 }

const measureMargin = unit => Math.ceil(ADDRESS_TEXT.fontSize * unit)

const measureInk = async (text, room, unit) => {
  const margin = measureMargin(unit)
  const width = Math.ceil(room * unit) + margin * 3
  const height = Math.ceil(ADDRESS_TEXT.fontSize * 2 * unit)
  const layoutEnd = `<tspan fill="${LAYOUT_END.fill}">${LAYOUT_END.text}</tspan>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><g transform="translate(${margin} 0) scale(${unit})">${textMarkup(
    `x="0" y="${ADDRESS_TEXT.fontSize * 1.5}"`,
    '#000000',
    escapeXml(text) + layoutEnd
  )}</g></svg>`
  const { data, info } = await sharp(Buffer.from(svg)).raw().toBuffer({ resolveWithObject: true })
  let first = width
  let last = -1
  let endsInside = false
  for (let index = 0; index < data.length; index += info.channels) {
    if (data[index + 3] === 0) continue
    if (data[index] > 0) {
      endsInside = true
      continue
    }
    const x = (index / info.channels) % width
    if (x < first) first = x
    if (x > last) last = x
  }
  if (!endsInside) return
  if (last < 0) return NO_INK
  return { width: (last - first + 1) / unit, left: (first - margin) / unit }
}

const fitText = async ({ graphemes, complete }, room, unit) => {
  const fitting = async candidate => {
    const ink = await measureInk(candidate, room, unit)
    return ink && ink.width <= room ? { text: candidate, ink } : undefined
  }
  const whole = complete && (await fitting(graphemes.join('')))
  if (whole) return whole
  let best
  let kept = 0
  let tooMany = complete ? graphemes.length : graphemes.length + 1
  while (tooMany - kept > 1) {
    const count = Math.min(Math.max(kept * 2, 1), Math.floor((kept + tooMany) / 2))
    const fitted = await fitting(graphemes.slice(0, count).join('') + ELLIPSIS)
    if (fitted) [kept, best] = [count, fitted]
    else tooMany = count
  }
  return best ?? fitting(ELLIPSIS)
}

const labelGraphemes = url => {
  const text = drawnText(url.slice(0, MAX_LABEL_LENGTH))
  const graphemes = Array.from(GRAPHEMES.segment(text), ({ segment }) => segment)
  const complete = url.length <= MAX_LABEL_LENGTH
  if (!complete) graphemes.pop()
  return { graphemes, complete }
}

const centeredOrigin = (box, ink, unit) =>
  Math.round((box.x + (box.width - ink.width) / 2 - ink.left) * unit) / unit - box.x

const addressLabel = async (url, box, unit) => {
  if (typeof url !== 'string') return
  const label = labelGraphemes(url)
  const room = box.width - ADDRESS_TEXT.padding * 2
  if ((label.complete && label.graphemes.length === 0) || room <= 0) return
  const fitted = await fitText(label, room, unit)
  return fitted && { text: fitted.text, x: centeredOrigin(box, fitted.ink, unit) }
}

const addressText = (box, label, colors) => {
  if (!label) return ''
  return `<svg x="${box.x}" y="${CONTROL.top}" width="${box.width}" height="${
    CONTROL.height
  }">${textElement(
    `x="${label.x}" y="${CONTROL.height / 2 + ADDRESS_TEXT.baseline}"`,
    label.text,
    colors
  )}</svg>`
}

const addressBar = (width, colors, hasToolbar, label) => {
  const box = addressBarBox(width, hasToolbar)
  return control(box.x, box.width, colors) + addressText(box, label, colors)
}

const hasToolbarAt = width => width >= MIN_TOOLBAR_WIDTH

const titleBar = (width, colors, label) => {
  const r = CORNER_RADIUS
  const hasToolbar = hasToolbarAt(width)
  return [
    `<path d="M0 ${BAR_HEIGHT}V${r}a${r} ${r} 0 0 1 ${r}-${r}H${
      width - r
    }a${r} ${r} 0 0 1 ${r} ${r}V${BAR_HEIGHT}z" fill="url(#frame-bar)"/>`,
    `<rect y="${BAR_HEIGHT - 1}" width="${width}" height="1" fill="${colors.border}"/>`,
    ...LIGHTS.map(
      ({ x, fill }) =>
        `<circle cx="${x}" cy="${
          BAR_HEIGHT / 2
        }" r="${LIGHT_RADIUS}" fill="${fill}" stroke="#000" stroke-opacity="0.12" stroke-width="0.5"/>`
    ),
    hasToolbar ? leftToolbar(colors) + rightToolbar(width, colors) : '',
    addressBar(width, colors, hasToolbar, label)
  ].join('')
}

const erf = x => {
  const t = 1 / (1 + 0.3275911 * Math.abs(x))
  const poly =
    t *
    (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))))
  return Math.sign(x) * (1 - poly * Math.exp(-x * x))
}

const SHADOW_STOPS = Array.from({ length: SHADOW.stops }, (_, index) => {
  const inward = index / (SHADOW.stops - 1)
  const opacity = (SHADOW.opacity * (1 + erf((inward - 0.5) * 2 * Math.SQRT2))) / 2
  return { inward, opacity: opacity.toFixed(4) }
})

const stops = toOffset =>
  SHADOW_STOPS.map(({ inward, opacity }) => ({ offset: toOffset(inward), opacity }))
    .sort((a, b) => a.offset - b.offset)
    .map(
      ({ offset, opacity }) =>
        `<stop offset="${offset}" stop-color="#000" stop-opacity="${opacity}"/>`
    )
    .join('')

const linearShadow = (id, [x1, y1, x2, y2]) =>
  `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stops(
    inward => inward
  )}</linearGradient>`

const radialShadow = (id, cx, cy, r) =>
  `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${cx}" cy="${cy}" r="${r}">${stops(
    inward => 1 - inward
  )}</radialGradient>`

const rect = (x, y, width, height, fill) =>
  `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="url(#${fill})"/>`

const shadow = (width, height) => {
  const band = Math.min(SHADOW.blur * 2, width / 2, height / 2)
  const left = 0
  const right = width
  const top = SHADOW.offsetY
  const bottom = SHADOW.offsetY + height
  const corners = [
    { id: 'frame-stl', x: left - band, y: top - band, cx: left + band, cy: top + band },
    { id: 'frame-str', x: right - band, y: top - band, cx: right - band, cy: top + band },
    { id: 'frame-sbl', x: left - band, y: bottom - band, cx: left + band, cy: bottom - band },
    { id: 'frame-sbr', x: right - band, y: bottom - band, cx: right - band, cy: bottom - band }
  ]
  const defs = [
    linearShadow('frame-st', [0, top - band, 0, top + band]),
    linearShadow('frame-sb', [0, bottom + band, 0, bottom - band]),
    linearShadow('frame-sl', [left - band, 0, left + band, 0]),
    linearShadow('frame-sr', [right + band, 0, right - band, 0]),
    ...corners.map(({ id, cx, cy }) => radialShadow(id, cx, cy, band * 2))
  ]
  const body = [
    rect(left + band, top - band, width - band * 2, band * 2, 'frame-st'),
    rect(left + band, bottom - band, width - band * 2, band * 2, 'frame-sb'),
    rect(left - band, top + band, band * 2, height - band * 2, 'frame-sl'),
    rect(right - band, top + band, band * 2, height - band * 2, 'frame-sr'),
    ...corners.map(({ id, x, y }) => rect(x, y, band * 2, band * 2, id))
  ]
  return { defs: defs.join(''), body: body.join('') }
}

const frameBarHeight = (theme, scale = 1) =>
  THEMES[theme] ? Math.max(Math.round(BAR_HEIGHT * scale), 1) : 0

const browserFrame = async (theme, { width, height, scale, url }) => {
  const colors = THEMES[theme]
  if (!colors) return
  const barHeight = frameBarHeight(theme, scale)
  const unit = barHeight / BAR_HEIGHT
  const windowWidth = width / unit
  const label = await addressLabel(url, addressBarBox(windowWidth, hasToolbarAt(windowWidth)), unit)
  const windowHeight = (height + barHeight) / unit
  const windowShadow = shadow(windowWidth, windowHeight)
  const markup = ({ left, top }) => ({
    defs:
      windowShadow.defs +
      `<linearGradient id="frame-bar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${colors.barTop}"/><stop offset="1" stop-color="${colors.barBottom}"/></linearGradient>` +
      `<clipPath id="frame-window"><rect width="${windowWidth}" height="${BAR_HEIGHT}"/></clipPath>`,
    body:
      `<g transform="translate(${left} ${top}) scale(${unit})">` +
      windowShadow.body +
      `<rect width="${windowWidth}" height="${windowHeight}" rx="${CORNER_RADIUS}" fill="${colors.window}"/>` +
      `<g clip-path="url(#frame-window)">${titleBar(windowWidth, colors, label)}</g>` +
      '</g>'
  })
  return { barHeight, markup }
}

module.exports = browserFrame
module.exports.addressLabel = addressLabel
module.exports.barHeight = frameBarHeight
