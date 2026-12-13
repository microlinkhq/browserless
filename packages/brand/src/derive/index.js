'use strict'

const deriveColors = require('./colors')
const deriveTypography = require('./typography')
const deriveLayout = require('./layout')
const deriveComponents = require('./components')
const { analyzeStylesheets } = require('./stylesheets')

const GROUPS = ['colors', 'typography', 'layout', 'components']

module.exports = (raw, { stylesheets = [], states = {}, logoColors, groups = {} } = {}) => {
  const enabled = name => groups[name] !== false
  const colors = deriveColors(raw, { logoColors })
  const { breakpoints, fontFaces, motion } = analyzeStylesheets(stylesheets)
  const derivers = {
    colors: () => colors,
    typography: () => deriveTypography(raw, { fontFaces }),
    layout: () => deriveLayout(raw, { breakpoints, motion }),
    components: () =>
      deriveComponents(raw, { primary: colors.primary, background: colors.background, states })
  }
  return Object.fromEntries(GROUPS.filter(enabled).map(name => [name, derivers[name]()]))
}

module.exports.GROUPS = GROUPS
