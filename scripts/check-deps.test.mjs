/* eslint-disable no-template-curly-in-string */
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'

import { checkPackage, listPackageDirectories } from './check-deps.mjs'

const fixtures = mkdtempSync(join(tmpdir(), 'check-deps-'))
after(() => rmSync(fixtures, { recursive: true, force: true }))

let count = 0

const createPackage = (files, manifest = {}) => {
  const directory = join(fixtures, `package-${++count}`)
  const write = (path, content) => {
    mkdirSync(dirname(join(directory, path)), { recursive: true })
    writeFileSync(join(directory, path), content)
  }
  write('package.json', JSON.stringify({ name: 'fixture', ...manifest }))
  for (const [path, content] of Object.entries(files)) write(path, content)
  return directory
}

const undeclared = (directory, allowed) =>
  checkPackage(directory, allowed).map(violation => violation.match(/"([^"]+)"/)[1])

test('a package required from src must be declared', () => {
  assert.deepEqual(undeclared(createPackage({ 'src/index.js': "require('left-pad')" })), [
    'left-pad'
  ])
})

for (const field of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
  test(`a package declared in ${field} passes`, () => {
    const directory = createPackage(
      { 'src/index.js': "require('left-pad')" },
      { [field]: { 'left-pad': '1' } }
    )
    assert.deepEqual(undeclared(directory), [])
  })
}

test('every require form names the package it loads', () => {
  const directory = createPackage({
    'src/index.js': [
      "require.resolve('resolved/package.json')",
      "import imported from 'imported'",
      "export { exported } from '@scope/exported/deep'",
      "import 'side-effect'",
      "await import('dynamic')",
      'require(`template`)',
      'require(`@scope/template/${name}`)',
      "requireOneOf(['first', 'second'])"
    ].join('\n')
  })
  assert.deepEqual(undeclared(directory).sort(), [
    '@scope/exported',
    '@scope/template',
    'dynamic',
    'first',
    'imported',
    'resolved',
    'second',
    'side-effect',
    'template'
  ])
})

test('a template whose package name is interpolated is skipped', () => {
  const directory = createPackage({ 'src/index.js': 'require(`${name}/index`)\nrequire(`pre-${name}`)' })
  assert.deepEqual(undeclared(directory), [])
})

test('builtins, absolute paths and the package itself need no declaration', () => {
  const directory = createPackage({
    'src/index.js': [
      "require('fs')",
      "require('fs/promises')",
      "require('node:path')",
      "require('/absolute/file.js')",
      "require('fixture/sub')"
    ].join('\n')
  })
  assert.deepEqual(undeclared(directory), [])
})

test('an allowed package is not reported', () => {
  const directory = createPackage({ 'src/index.js': "require('legacy')" })
  assert.deepEqual(undeclared(directory, { legacy: 'reason' }), [])
  assert.deepEqual(undeclared(directory, {}), ['legacy'])
})

test('a relative require may not leave the package', () => {
  const directory = createPackage({
    'src/index.js': [
      "require('./inside')",
      "require('..')",
      "require('../package.json')",
      "require('../../outside')"
    ].join('\n'),
    'src/dynamic.js': 'require(`./commands/${name}`)\nrequire(`../../${name}`)'
  })
  assert.deepEqual(undeclared(directory).sort(), ['../../', '../../outside'])
})

test('typescript sources and root entry files are scanned', () => {
  const directory = createPackage({
    'index.d.ts': "import type { Page } from 'typed-root'",
    'test/types.mts': "import typed from 'typed-test'",
    'src/module.cts': "import typed from 'typed-cts'",
    'src/module.mjs': "import typed from 'typed-mjs'",
    'src/module.cjs': "require('typed-cjs')"
  })
  assert.deepEqual(undeclared(directory).sort(), [
    'typed-cjs',
    'typed-cts',
    'typed-mjs',
    'typed-root',
    'typed-test'
  ])
})

test('every scanned directory is read, and nothing else', () => {
  const directory = createPackage({
    'src/a.js': "require('from-src')",
    'test/a.js': "require('from-test')",
    'scripts/a.js': "require('from-scripts')",
    'examples/a.js': "require('from-examples')",
    'benchmarks/a.js': "require('from-benchmarks')",
    'extension/a.js': "require('from-extension')",
    'media/a.js': "require('from-media')",
    'src/node_modules/dep/a.js': "require('from-node-modules')",
    'test/snapshots/a.js': "require('from-snapshots')",
    'src/dist/a.js': "require('from-dist')",
    'src/build/a.js': "require('from-build')",
    'src/vendor/a.js': "require('from-vendor')",
    'src/notes.md': "require('from-markdown')",
    'folder.js/a.txt': ''
  })
  assert.deepEqual(undeclared(directory).sort(), [
    'from-benchmarks',
    'from-examples',
    'from-extension',
    'from-scripts',
    'from-src',
    'from-test'
  ])
})

test('a package is a directory holding a package.json', () => {
  const packagesDirectory = join(fixtures, 'packages')
  mkdirSync(join(packagesDirectory, 'with-manifest'), { recursive: true })
  mkdirSync(join(packagesDirectory, 'without-manifest'))
  writeFileSync(join(packagesDirectory, 'with-manifest', 'package.json'), '{}')
  writeFileSync(join(packagesDirectory, '.DS_Store'), '')
  assert.deepEqual(listPackageDirectories(packagesDirectory), [
    join(packagesDirectory, 'with-manifest')
  ])
})

const SCRIPT = fileURLToPath(new URL('./check-deps.mjs', import.meta.url))

const runScript = (name, manifest) => {
  const packagesDirectory = join(fixtures, name)
  mkdirSync(join(packagesDirectory, 'demo', 'src'), { recursive: true })
  writeFileSync(join(packagesDirectory, 'demo', 'package.json'), JSON.stringify(manifest))
  writeFileSync(join(packagesDirectory, 'demo', 'src', 'index.js'), "require('left-pad')")
  return spawnSync(process.execPath, [SCRIPT, packagesDirectory], { encoding: 'utf8' })
}

test('running the script passes when every package declares what it requires', () => {
  const { status, stdout } = runScript('passing', {
    name: 'demo',
    dependencies: { 'left-pad': '1' }
  })
  assert.equal(status, 0)
  assert.equal(stdout, 'dependency declarations ok (1 packages)\n')
})

test('running the script fails on an undeclared package', () => {
  const { status, stderr } = runScript('failing', { name: 'demo' })
  assert.equal(status, 1)
  assert.match(stderr, /"left-pad" is not declared in demo\/package\.json/)
  assert.match(stderr, /1 dependency declaration problem\(s\)/)
})
