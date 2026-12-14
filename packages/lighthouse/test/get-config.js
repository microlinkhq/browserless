'use strict'

const { readdirSync, readFileSync } = require('fs')
const path = require('path')
const { default: test } = require('ava')

const getConfig = require('../src/get-config')

const configDir = path.join(path.dirname(require.resolve('lighthouse/core/index.cjs')), 'config')
const files = readdirSync(configDir)

const configs = files
  .filter(n => n.endsWith('-config.js'))
  .map(n => n.replace('.js', '').replace('-config', ''))

test('load default by default', async t => {
  const config = await getConfig()
  t.snapshot(config)
})

test('an unknown preset throws, naming the shipped presets', async t => {
  await t.throwsAsync(getConfig({ preset: 'desktp' }), {
    instanceOf: TypeError,
    message: `Unknown Lighthouse preset \`desktp\`. Use one of: ${configs.join(', ')}`
  })
})

test('an empty preset throws instead of falling back to the default', async t => {
  await t.throwsAsync(getConfig({ preset: '' }), {
    instanceOf: TypeError,
    message: /^Unknown Lighthouse preset ``/
  })
})

test('the README lists every shipped preset', t => {
  const readme = readFileSync(path.join(__dirname, '../README.md'), 'utf8')
  const [, sentence] = readme.match(/The preset must be one Lighthouse ships: (.+?)\. /)
  const listed = sentence.match(/`[^`]+`/g).map(name => name.slice(1, -1))
  t.deepEqual(listed.sort(), [...configs].sort())
})

test('a preset cannot walk out of the Lighthouse config folder', async t => {
  await t.throwsAsync(getConfig({ preset: '../../../lighthouse/core/config/desktop' }), {
    instanceOf: TypeError,
    message: /^Unknown Lighthouse preset/
  })
})

for (const preset of configs) {
  test(`preset \`${preset}\``, async t => {
    const configPath = path.resolve(configDir, `${preset}-config.js`)
    const config = await import(configPath).then(mod => mod.default)
    t.deepEqual(await getConfig({ preset }), config)
  })
}

test('preset with settings', async t => {
  const config = await getConfig({ preset: 'lr-desktop', skipAudits: ['uses-http2'] })
  t.deepEqual(config.settings.skipAudits, ['uses-http2'])
})
