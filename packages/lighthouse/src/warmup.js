'use strict'

const getConfig = require('./get-config')

module.exports = async () => {
  const [{ initializeConfig }] = await Promise.all([
    import('lighthouse/core/config/config.js'),
    import('lighthouse/core/index.js')
  ])
  await initializeConfig('navigation', await getConfig())
}
