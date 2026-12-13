'use strict'

const createPaint = require('./paint')
const createClip = require('./clip')
const { settleScroll } = require('./screen')

const helpers = `{ createPaint: ${createPaint}, createClip: ${createClip}, settleScroll: ${settleScroll} }`

const pageScript = (fn, options) => `(${fn})(${JSON.stringify(options)}, ${helpers})`

module.exports = { pageScript }
