'use strict'

const { spawnSync } = require('node:child_process')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')

const CLI = path.join(__dirname, '../src/index.js')
const FIREFOX_REMOVED = '`--firefox` was removed'

const runCli = flags =>
  spawnSync(
    process.execPath,
    [CLI, 'https://example.com', '--method', 'html', '--strategy', 'unknown', ...flags],
    { encoding: 'utf8' }
  )

for (const flags of [
  ['--firefox'],
  ['--firefox=true'],
  ['--firefox=false'],
  ['--firefox', 'false'],
  ['--firefox=0'],
  ['--no-firefox']
]) {
  test(`${flags.join(' ')} fails as a removed flag`, () => {
    const { status, stderr } = runCli(flags)
    assert.equal(status, 1)
    assert.match(stderr, new RegExp(FIREFOX_REMOVED))
  })
}

test('without --firefox the run goes past the flag check', () => {
  const { status, stderr } = runCli([])
  assert.equal(status, 1)
  assert.doesNotMatch(stderr, new RegExp(FIREFOX_REMOVED))
  assert.match(stderr, /strategy/)
})
