'use strict'

const { styleText } = require('node:util')

const gray = str => styleText('gray', str)

module.exports = { gray }
