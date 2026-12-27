'use strict'

const { default: test } = require('ava')

const { scripts, files } = require('../../../package.json')

const INSTALL_HOOKS = ['preinstall', 'install', 'postinstall']

test('installing the package downloads nothing', t => {
  t.deepEqual(
    INSTALL_HOOKS.filter(hook => scripts[hook]),
    []
  )
})

test('the engine is built when the package is packed and ships with it', t => {
  t.is(scripts.prepack, 'node scripts/build-engine')
  t.true(files.includes('src'))
})
