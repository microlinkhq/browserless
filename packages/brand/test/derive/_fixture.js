'use strict'

const EMPTY_RAW = require('../../src/derive/empty-raw')

const raw = overrides => ({
  ...EMPTY_RAW,
  viewport: { width: 1280, height: 800 },
  paint: [['#FFFFFF', 1]],
  ...overrides
})

const control = overrides => ({
  background: '#533AFD',
  color: '#FFFFFF',
  radius: 4,
  padding: [8, 16, 8, 16],
  size: 16,
  weight: 400,
  border: null,
  count: 1,
  top: 0,
  candidate: 0,
  ...overrides
})

const style = overrides => ({
  family: 'Inter, sans-serif',
  size: 16,
  weight: 400,
  lineHeight: 24,
  letterSpacing: 0,
  ...overrides
})

module.exports = { raw, control, style }
