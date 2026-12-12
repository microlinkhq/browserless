'use strict'

const { default: test } = require('ava')

const derive = require('../../src/derive')
const { raw } = require('./_fixture')

test('a disabled group is never derived', t => {
  const untouchable = raw({})
  Object.defineProperty(untouchable, 'textStyles', {
    get: () => {
      throw new Error('typography was derived')
    }
  })
  const result = derive(untouchable, { groups: { typography: false } })
  t.deepEqual(Object.keys(result), ['colors', 'layout', 'components'])
})
