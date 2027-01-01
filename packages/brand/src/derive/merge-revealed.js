'use strict'

const { MAX_TALLY_ENTRIES } = require('../limits')

const TALLIES = [
  'texts',
  'linkTexts',
  'paragraphTexts',
  'paragraphStyles',
  'exposedParagraphTexts',
  'exposedParagraphStyles',
  'links',
  'borders',
  'radius',
  'shadows',
  'spacing',
  'maxWidths',
  'families',
  'textStyles'
]
const FIRST_FOUND = ['code', 'link', 'input', 'nav']

const keyOf = value => (typeof value === 'object' && value !== null ? JSON.stringify(value) : value)

const byWeightThenKey = ([keyA, weightA], [keyB, weightB]) => {
  if (weightB !== weightA) return weightB - weightA
  const a = String(keyOf(keyA))
  const b = String(keyOf(keyB))
  return a < b ? -1 : 1
}

const mergeTally = (page, revealed) => {
  const merged = new Map()
  for (const [key, ...weights] of [...page, ...revealed]) {
    const id = keyOf(key)
    const entry = merged.get(id)
    if (!entry) merged.set(id, [key, ...weights])
    else for (const [index, weight] of weights.entries()) entry[index + 1] += weight
  }
  return [...merged.values()].sort(byWeightThenKey).slice(0, MAX_TALLY_ENTRIES)
}

const mergeCounted = (page, revealed, order) => {
  const merged = new Map()
  for (const item of [...page, ...revealed]) {
    const { count, top, candidate, ...style } = item
    const id = JSON.stringify(style)
    const entry = merged.get(id)
    if (entry) entry.count += count
    else merged.set(id, { ...item })
  }
  return [...merged.values()].sort(order).slice(0, MAX_TALLY_ENTRIES)
}

const larger = (a, b) => ((b?.size ?? 0) > (a?.size ?? 0) ? b : a)
const byCountThenTop = (a, b) => b.count - a.count || a.top - b.top
const byCount = (a, b) => b.count - a.count
const byAsideThenCountThenTop = (a, b) => a.aside - b.aside || byCountThenTop(a, b)

const mergeRevealed = (raw, revealed) => {
  if (!revealed) return raw
  const merged = { ...raw }
  for (const name of TALLIES) merged[name] = mergeTally(raw[name] ?? [], revealed[name] ?? [])
  for (const name of FIRST_FOUND) merged[name] = raw[name] ?? revealed[name] ?? null
  merged.headings = { ...revealed.headings, ...raw.headings }
  for (const [tag, style] of Object.entries(raw.headings ?? {})) {
    merged.headings[tag] = larger(style, revealed.headings?.[tag])
  }
  merged.headline = larger(raw.headline, revealed.headline)
  merged.controls = mergeCounted(
    raw.controls ?? [],
    revealed.controls ?? [],
    byAsideThenCountThenTop
  )
  merged.cards = mergeCounted(raw.cards ?? [], revealed.cards ?? [], byCount)
  return merged
}

module.exports = { mergeRevealed }
