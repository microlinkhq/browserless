'use strict'

const {
  DEFAULT,
  DEFAULT_CODEC_BY_TYPE,
  EXTENSION_ID,
  EXTENSION_PATH,
  TYPES,
  normalizeType
} = require('./constants')
const { ENCODERS } = require('./recorder/encoders')

module.exports = require('./extension')

module.exports.extensionPath = EXTENSION_PATH
module.exports.extensionId = EXTENSION_ID
module.exports.TYPES = TYPES
module.exports.normalizeType = normalizeType
module.exports.MODES = ['extension', 'screencast', 'screenshot', 'record', 'frames']
module.exports.ENCODERS = ENCODERS
module.exports.DEFAULT = DEFAULT
module.exports.DEFAULT_CODEC_BY_TYPE = DEFAULT_CODEC_BY_TYPE
