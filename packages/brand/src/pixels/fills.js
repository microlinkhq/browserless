'use strict'

const { alphaOf, isNear, rgbAt, toHex, toRgb } = require('./image')

const FILL_TOLERANCE = 2
const OPAQUE_ALPHA = 1
const WINDOW_TOP_MARGIN = 0.25
const WINDOW_BOTTOM_MARGIN = 0.15
const VEILS = [
  [255, 255, 255],
  [0, 0, 0]
]
const MAX_VEIL_ALPHA = 0.5

const planWindows = (boxes, viewportHeight, maxWindows) => {
  const reach = viewportHeight * (1 - WINDOW_BOTTOM_MARGIN)
  const ordered = boxes
    .map((box, candidate) => box && { ...box, candidate })
    .filter(Boolean)
    .sort((a, b) => a.top - b.top || a.candidate - b.candidate)
  const windows = []
  for (const box of ordered) {
    const last = windows.at(-1)
    if (last && box.bottom <= last.top + reach) {
      last.candidates.push(box.candidate)
      continue
    }
    if (windows.length === maxWindows) break
    windows.push({
      top: Math.max(0, box.top - viewportHeight * WINDOW_TOP_MARGIN),
      candidates: [box.candidate]
    })
  }
  return windows
}

const readFills = (image, scale, points, candidates) => {
  const fills = {}
  const pixelAt = ([x, y]) => rgbAt(image, x * scale, y * scale)
  for (const candidate of candidates) {
    const probe = points[candidate]
    if (!probe) continue
    const [first, second] = probe.inside.map(pixelAt)
    if (!isNear(first, second, FILL_TOLERANCE)) continue
    fills[candidate] = { fill: toHex(first), around: probe.around && toHex(pixelAt(probe.around)) }
  }
  return fills
}

const isOpaque = hex => alphaOf(hex) >= OPAQUE_ALPHA

const differs = (a, b) => !isNear(toRgb(a), toRgb(b), FILL_TOLERANCE)

const veilAlpha = (declared, shown, veil) => {
  const distances = declared.map((channel, index) => veil[index] - channel)
  const widest = distances.reduce(
    (best, distance, index) => (Math.abs(distance) > Math.abs(distances[best]) ? index : best),
    0
  )
  return distances[widest] ? (shown[widest] - declared[widest]) / distances[widest] : 0
}

const isVeiled = (declared, shown) => {
  const from = toRgb(declared)
  const to = toRgb(shown)
  return VEILS.some(veil => {
    const alpha = veilAlpha(from, to, veil)
    if (alpha <= 0 || alpha > MAX_VEIL_ALPHA) return false
    const blended = from.map((channel, index) => channel + (veil[index] - channel) * alpha)
    return isNear(blended, to, FILL_TOLERANCE)
  })
}

const explains = (declared, shown) => !differs(declared, shown) || isVeiled(declared, shown)

const candidateOf = entry =>
  entry?.candidate === null || entry?.candidate === undefined ? null : entry.candidate

const restVerdict = (entry, shownByCandidate) => {
  const candidate = candidateOf(entry)
  const shown = candidate === null ? null : shownByCandidate[candidate]
  if (
    !shown ||
    !entry.background ||
    !isOpaque(entry.background) ||
    explains(entry.background, shown.fill)
  ) { return entry }
  if (shown.around && !differs(shown.fill, shown.around)) return null
  return { ...entry, background: shown.fill }
}

const withoutBackground = ({ background, ...rest }) => (Object.keys(rest).length ? rest : null)

const shownState = (declared, shown, rest) => {
  if (!differs(shown, rest)) { return declared && 'background' in declared ? withoutBackground(declared) : declared }
  if (
    declared?.background &&
    (!isOpaque(declared.background) || explains(declared.background, shown))
  ) { return declared }
  return { ...declared, background: shown }
}

const mergeStates = (states, fills, forcedStates) => {
  const merged = {}
  for (const [candidate, byState] of Object.entries(states)) merged[candidate] = { ...byState }
  for (const [candidate, rest] of Object.entries(fills.base ?? {})) {
    for (const state of forcedStates) {
      const shown = fills[state]?.[candidate]
      if (!shown) continue
      const next = shownState(merged[candidate]?.[state], shown.fill, rest.fill)
      if (next) (merged[candidate] ??= {})[state] = next
      else if (merged[candidate]) delete merged[candidate][state]
    }
    if (merged[candidate] && !Object.keys(merged[candidate]).length) delete merged[candidate]
  }
  return merged
}

const applyFills = (raw, states, fills, forcedStates) => {
  const base = fills.base ?? {}
  return {
    raw: {
      ...raw,
      controls: raw.controls.map(control => restVerdict(control, base)).filter(Boolean),
      input: raw.input && restVerdict(raw.input, base)
    },
    states: mergeStates(states, fills, forcedStates)
  }
}

module.exports = { planWindows, readFills, applyFills }
