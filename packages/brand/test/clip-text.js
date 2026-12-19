'use strict'

const { default: test } = require('ava')

const createClipText = require('../src/page/clip-text')

const { urlsIn } = createClipText()

test('every url of a background image is read, in order', t => {
  t.deepEqual(urlsIn('url("a.png"), linear-gradient(red, blue), url("b.png")'), ['a.png', 'b.png'])
})

test('an escaped quote and backslash stay in the url', t => {
  t.deepEqual(urlsIn(String.raw`url("data:image/svg+xml,<a b=\"c\\d\"/>")`), [
    String.raw`data:image/svg+xml,<a b="c\d"/>`
  ])
})

test('a hex escape becomes its character', t => {
  t.deepEqual(urlsIn(String.raw`url("a\a b\62 c")`), ['a\nbbc'])
})

test('an empty url is kept so that it can be judged', t => {
  t.deepEqual(urlsIn('url("")'), [''])
})

test('a url of many megabytes is read', t => {
  const url = `data:image/png;base64,${'A'.repeat(8 * 1024 * 1024)}`
  t.deepEqual(urlsIn(`url("${url}")`), [url])
})
