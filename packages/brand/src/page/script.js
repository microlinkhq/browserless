'use strict'

const createPaint = require('./paint')
const createClip = require('./clip')
const createClipText = require('./clip-text')
const { settleScroll } = require('./screen')

const helpers = `{ createPaint: ${createPaint}, createClip: ${createClip}, createClipText: ${createClipText}, settleScroll: ${settleScroll} }`

const pageScript = (fn, options) => `(${fn})(${JSON.stringify(options)}, ${helpers})`

module.exports = { pageScript }
