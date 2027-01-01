'use strict'

const { channelDistance, composite, isGrey, opaque } = require('./color')
const { normalizeShadow } = require('./layout')
const { callsToAction } = require('./calls-to-action')

const PILL_RADIUS = 9999
const BLENDED_CHANNEL_DISTANCE = 16

const radius = value => (value === 'full' ? PILL_RADIUS : value ?? 0)

const normalizeState = state =>
  state &&
  ('shadow' in state ? { ...state, shadow: state.shadow && normalizeShadow(state.shadow) } : state)

const withState = (component, states, candidate) => {
  const found = (candidate !== null && candidate !== undefined && states[candidate]) || {}
  const hover = normalizeState(found.hover)
  const focus = normalizeState(found.focus)
  return {
    ...component,
    ...(hover && { hover }),
    ...(focus && { focus })
  }
}

const toButton = ({ count, top, candidate, ...button }, states) =>
  withState({ ...button, radius: radius(button.radius) }, states, candidate)

const isTwin = (a, b) => a.background === b.background && a.color === b.color

const byUsage = (a, b) => b.count - a.count || a.top - b.top

const prefer = predicate => (a, b) => Number(predicate(b)) - Number(predicate(a))

const isGradient = control => control.background === null

const standsOut = (control, background) =>
  isGradient(control) ||
  !background ||
  channelDistance(composite(control.background, background), background) > BLENDED_CHANNEL_DISTANCE

const rankPrimary = (controls, primary, background) =>
  [...controls].sort(
    (a, b) =>
      prefer(control => !isGradient(control) && opaque(control.background) === primary)(a, b) ||
      prefer(control => standsOut(control, background))(a, b) ||
      prefer(control => isGradient(control) || !isGrey(control.background))(a, b) ||
      byUsage(a, b)
  )

const rankSecondary = (controls, primary) =>
  [...controls].sort(
    (a, b) =>
      prefer(control => Boolean(control.color) && opaque(control.color) === primary)(a, b) ||
      byUsage(a, b)
  )

const toButtons = (controls, primary, background, states) => {
  if (!controls.length) return null
  const [first] = rankPrimary(controls, primary, background)
  const second = rankSecondary(controls, primary).find(
    control => control !== first && !isTwin(control, first)
  )
  return {
    primary: toButton(first, states),
    secondary: second ? toButton(second, states) : null
  }
}

const toLink = (link, states) =>
  link && withState({ color: link.color, decoration: link.decoration }, states, link.candidate)

const toInput = (input, states) => {
  if (!input) return null
  const { candidate, ...rest } = input
  return withState({ ...rest, radius: radius(rest.radius) }, states, candidate)
}

const toCard = ([card]) => {
  if (!card) return null
  const { count, ...rest } = card
  return {
    ...rest,
    radius: radius(rest.radius),
    shadow: rest.shadow && normalizeShadow(rest.shadow)
  }
}

module.exports = (raw, { primary, background = null, states = {} } = {}) => ({
  button: toButtons(callsToAction(raw.controls), primary, background, states),
  link: toLink(raw.link, states),
  input: toInput(raw.input, states),
  card: toCard(raw.cards),
  nav: raw.nav
})
