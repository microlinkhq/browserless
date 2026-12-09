'use strict'

const { spawnSync } = require('child_process')
const { createHash } = require('crypto')
const path = require('path')
const { default: test } = require('ava')

const capture = require('..')
const manifest = require('../extension/manifest.json')
const pkg = require('../package.json')
const getLaunchOptions = require('../src/launch-options')

test('every mode is a published entry point', t => {
  for (const mode of capture.MODES) {
    t.truthy(pkg.exports[`./${mode}`], mode)
    t.is(typeof require(`@browserless/capture/${mode}`), 'function', mode)
  }
})

test('every published entry point is a mode', t => {
  const entryPoints = Object.keys(pkg.exports)
    .filter(subpath => !['.', './package.json'].includes(subpath))
    .map(subpath => subpath.slice(2))
  t.deepEqual(entryPoints.sort(), [...capture.MODES].sort())
})

test('every type has a default codec and the default type is one of them', t => {
  t.true(capture.TYPES.includes(capture.DEFAULT.type))
  for (const type of capture.TYPES) t.is(typeof capture.DEFAULT_CODEC_BY_TYPE[type], 'string', type)
})

test('the extension id is the one Chrome derives from the manifest key', t => {
  const digest = createHash('sha256').update(Buffer.from(manifest.key, 'base64')).digest('hex')
  const expected = [...digest.slice(0, 32)]
    .map(hexDigit => String.fromCharCode('a'.charCodeAt(0) + parseInt(hexDigit, 16)))
    .join('')
  t.is(capture.extensionId, expected)
  t.regex(capture.extensionId, /^[a-p]{32}$/)
})

test('the launch flags load the extension under its id', t => {
  const { args, ignoreDefaultArgs } = getLaunchOptions(['--default'])
  t.deepEqual(args, [
    '--default',
    `--allowlisted-extension-id=${capture.extensionId}`,
    `--disable-extensions-except=${capture.extensionPath}`,
    `--load-extension=${capture.extensionPath}`
  ])
  t.deepEqual(ignoreDefaultArgs, ['--disable-extensions'])
})

test('the default entry point does not load ffmpeg', t => {
  const entry = path.resolve(__dirname, '..')
  const { stdout } = spawnSync(
    process.execPath,
    [
      '-e',
      `require(${JSON.stringify(entry)}); console.log(Object.keys(require.cache).join('\\n'))`
    ],
    { encoding: 'utf8' }
  )
  t.true(stdout.includes(path.join('extension', 'index.js')))
  t.false(stdout.includes(path.join('recorder', 'ffmpeg.js')))
})
