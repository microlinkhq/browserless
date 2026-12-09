'use strict'

const { spawnSync } = require('node:child_process')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')

const CLI = path.join(__dirname, '../src/index.js')
const FIREFOX_REMOVED = /`--firefox` was removed/

const TARGET_URL = 'https://example.com'

const runCli = args =>
  spawnSync(process.execPath, [CLI, ...args, '--strategy', 'unknown'], { encoding: 'utf8' })

for (const args of [
  [TARGET_URL, '--method', 'html', '--firefox'],
  [TARGET_URL, '--method', 'html', '--firefox=true'],
  [TARGET_URL, '--method', 'html', '--firefox=false'],
  [TARGET_URL, '--method', 'html', '--firefox', 'false'],
  [TARGET_URL, '--method', 'html', '--firefox=0'],
  [TARGET_URL, '--method', 'html', '--no-firefox'],
  ['--firefox', TARGET_URL, '--method', 'html'],
  [TARGET_URL, '--firefox']
]) {
  test(`${args.join(' ')} fails as a removed flag`, () => {
    const { status, stderr } = runCli(args)
    assert.equal(status, 1)
    assert.match(stderr, FIREFOX_REMOVED)
  })
}

test('without --firefox the run goes past the flag check', () => {
  const { status, stderr } = runCli([TARGET_URL, '--method', 'html'])
  assert.equal(status, 1)
  assert.doesNotMatch(stderr, FIREFOX_REMOVED)
  assert.match(stderr, /strategy/)
})
