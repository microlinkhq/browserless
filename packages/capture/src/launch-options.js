'use strict'

const { EXTENSION_ID, EXTENSION_PATH } = require('./constants')

module.exports = defaultArgs => ({
  args: [
    ...defaultArgs,
    `--allowlisted-extension-id=${EXTENSION_ID}`,
    `--disable-extensions-except=${EXTENSION_PATH}`,
    `--load-extension=${EXTENSION_PATH}`
  ],
  ignoreDefaultArgs: ['--disable-extensions']
})
