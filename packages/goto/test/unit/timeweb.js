'use strict'

const { default: test } = require('ava')

const { TIMEWEB, patchTimeweb } = require('../../src/timeweb')

test('a timeweb patch that no longer matches exactly once throws', t => {
  t.throws(() => patchTimeweb(''), { message: /`helpers` matches 0 times/ })
  t.throws(() => patchTimeweb(TIMEWEB), { message: /matches [0-9]+ times instead of once/ })
})

test('requiring goto reads timeweb only once something asks for it', t => {
  const isLoaded = () => Object.keys(require.cache).some(file => file.endsWith('/src/timeweb.js'))
  for (const file of Object.keys(require.cache)) delete require.cache[file]
  const goto = require('../../src')
  t.false(isLoaded())
  t.is(goto.timeweb.TIMEWEB, require('../../src/timeweb').TIMEWEB)
  t.true(isLoaded())
})
