'use strict'

const preset = name =>
  name
    ? import(`lighthouse/core/config/${name}-config.js`)
      .then(mod => mod.default)
      .catch(error => {
        // a preset Lighthouse doesn't ship: running the default config instead would give a report of the wrong kind
        if (error.code === 'ERR_MODULE_NOT_FOUND' || error.code === 'ERR_PACKAGE_PATH_NOT_EXPORTED') {
          throw new TypeError(`Unknown Lighthouse preset \`${name}\``, { cause: error })
        }
        throw error
      })
    : undefined

module.exports = async ({ preset: presetName, ...settings } = {}) => {
  const presetConfig = (await preset(presetName)) || { extends: 'lighthouse:default' }
  const config = { ...presetConfig }
  if (Object.keys(settings).length > 0) config.settings = { ...presetConfig.settings, ...settings }
  return config
}
