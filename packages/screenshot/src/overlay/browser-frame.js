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
  fontSlack: 1.04,
  padding: 8,
  baseline: 4.2,
  fontFamily: "-apple-system, 'SF Pro Text', 'Helvetica Neue', Helvetica, Arial, sans-serif"
}
const ELLIPSIS = '\u2026'
const FIRST_MEASURED_CHAR = 32
const HELVETICA_ADVANCES = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556,
  556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667,
  611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667,
  667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500,
  222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584
]
const DEFAULT_ADVANCE = 600
const WIDE_ADVANCE = 1000
const FIRST_WIDE_CODE_POINT = 0x2e80
const EM_UNITS = 1000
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

const isDrawnChar = char => char >= ' ' && !XML_NONCHARACTERS.has(char)

const drawnText = url => Array.from(url.replaceAll('\t', ' ')).filter(isDrawnChar).join('').trim()

const tableAdvance = char => {
  const codePoint = char.codePointAt(0)
  const measured = HELVETICA_ADVANCES[codePoint - FIRST_MEASURED_CHAR]
  const units = measured ?? (codePoint >= FIRST_WIDE_CODE_POINT ? WIDE_ADVANCE : DEFAULT_ADVANCE)
  return (units * ADDRESS_TEXT.fontSize) / EM_UNITS
}

const tableWidth = text => Array.from(text).reduce((sum, char) => sum + tableAdvance(char), 0)

const textElement = (attributes, text, colors) =>
  `<text ${attributes} font-family="${ADDRESS_TEXT.fontFamily}" font-size="${
    ADDRESS_TEXT.fontSize
  }" fill="${colors.text}">${escapeXml(text)}</text>`

const measureFontScale = async text => {
  const estimate = tableWidth(text)
  const height = ADDRESS_TEXT.fontSize * 2
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(
    estimate * 2 + ADDRESS_TEXT.fontSize
  )}" height="${height}">${textElement(
    `x="0" y="${ADDRESS_TEXT.fontSize * 1.5}"`,
    text,
    THEMES.light
  )}</svg>`
  const { info } = await sharp(Buffer.from(svg)).trim().toBuffer({ resolveWithObject: true })
  return info.width / estimate
}

const addressLabel = async url => {
  const text = typeof url === 'string' ? drawnText(url) : ''
  return text ? { text, fontScale: await measureFontScale(text) } : undefined
}

const fitText = (text, width, fontScale) => {
  const advance = char => tableAdvance(char) * fontScale * ADDRESS_TEXT.fontSlack
  const room = width - ADDRESS_TEXT.padding * 2
  const chars = Array.from(text)
  const widths = chars.map(advance)
  if (widths.reduce((sum, value) => sum + value, 0) <= room) return text
  let used = advance(ELLIPSIS)
  let kept = 0
  while (kept < chars.length && used + widths[kept] <= room) used += widths[kept++]
  return kept === 0 ? '' : chars.slice(0, kept).join('') + ELLIPSIS
}

const addressText = (box, label, colors) => {
  if (!label) return ''
  const fitted = fitText(label.text, box.width, label.fontScale)
  if (!fitted) return ''
  return `<svg x="${box.x}" y="${CONTROL.top}" width="${box.width}" height="${
    CONTROL.height
  }">${textElement(
    `x="50%" y="${CONTROL.height / 2 + ADDRESS_TEXT.baseline}" text-anchor="middle"`,
    fitted,
    colors
  )}</svg>`
}

const addressBar = (width, colors, hasToolbar, label) => {
  const box = addressBarBox(width, hasToolbar)
  return control(box.x, box.width, colors) + addressText(box, label, colors)
}

const titleBar = (width, colors, label) => {
  const r = CORNER_RADIUS
  const hasToolbar = width >= MIN_TOOLBAR_WIDTH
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

const browserFrame = async (theme, { width, height, scale, url }) => {
  const colors = THEMES[theme]
  if (!colors) return
  const label = await addressLabel(url)
  const barHeight = Math.max(Math.round(BAR_HEIGHT * scale), 1)
  const unit = barHeight / BAR_HEIGHT
  const windowWidth = width / unit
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
