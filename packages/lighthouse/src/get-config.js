'use strict'

const { readdirSync } = require('fs')
const path = require('path')

const CONFIG_SUFFIX = '-config.js'
const DEFAULT_CONFIG = { extends: 'lighthouse:default' }

const CONFIG_DIR = path.join(path.dirname(require.resolve('lighthouse/core/index.cjs')), 'config')

const PRESETS = readdirSync(CONFIG_DIR)
  .filter(file => file.endsWith(CONFIG_SUFFIX))
  .map(file => file.slice(0, -CONFIG_SUFFIX.length))

const loadPreset = async name => {
  if (!PRESETS.includes(name)) {
    throw new TypeError(`Unknown Lighthouse preset \`${name}\`. Use one of: ${PRESETS.join(', ')}`)
  }
  const { default: config } = await import(`lighthouse/core/config/${name}${CONFIG_SUFFIX}`)
  return config
}

module.exports = async ({ preset, ...settings } = {}) => {
  const presetConfig = preset === undefined ? DEFAULT_CONFIG : await loadPreset(preset)
  const config = { ...presetConfig }
  if (Object.keys(settings).length > 0) config.settings = { ...presetConfig.settings, ...settings }
  return config
}
