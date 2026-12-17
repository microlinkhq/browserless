'use strict'

const THEMES = {
  dark: {
    barTop: '#3a3a3d',
    barBottom: '#2e2e31',
    border: '#161618',
    control: '#626263',
    controlEdge: '#737375',
    icon: '#a8a8aa',
    newTab: '#232326',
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
const TOOLBAR_RIGHT_WIDTH = NEW_TAB_WIDTH + NEW_TAB_GAP + BUTTON_WIDTH + BUTTON_GAP + BUTTON_WIDTH
const MIN_TOOLBAR_WIDTH = 560
const ADDRESS_BAR_SHARE = 0.4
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

const addressBar = (width, colors, hasToolbar) => {
  const left = hasToolbar ? TOOLBAR_LEFT.end + GAP : LIGHTS_END + GAP / 2
  const right = width - (hasToolbar ? TOOLBAR_RIGHT_WIDTH + GAP : GAP)
  const available = Math.max(right - left, 0)
  const barWidth = hasToolbar ? Math.min(width * ADDRESS_BAR_SHARE, available) : available
  const x = Math.min(Math.max(width / 2 - barWidth / 2, left), right - barWidth)
  return control(x, barWidth, colors)
}

const titleBar = (width, colors) => {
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
    addressBar(width, colors, hasToolbar)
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

const browserFrame = (theme, { width, height, scale }) => {
  const colors = THEMES[theme]
  if (!colors) return
  const barHeight = Math.round(BAR_HEIGHT * scale)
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
      `<g clip-path="url(#frame-window)">${titleBar(windowWidth, colors)}</g>` +
      '</g>'
  })
  return { barHeight, markup }
}

module.exports = browserFrame
