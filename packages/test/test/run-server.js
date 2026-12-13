'use strict'

const { default: test } = require('ava')
const { createServer } = require('http')
const { once } = require('events')

const { runServer } = require('../src/create')({ timeout: 1000 })

test('another listener cannot take the address a test server answers on', async t => {
  const url = new URL(await runServer(t, ({ res }) => res.end('test server')))
  t.is(url.hostname, '127.0.0.1')
  const squatter = createServer((req, res) => res.end('squatter'))
  t.teardown(() => squatter.listening && squatter.close())
  squatter.listen(Number(url.port), url.hostname)
  const bound = await once(squatter, 'listening').then(
    () => 'listening',
    error => error.code
  )
  t.is(bound, 'EADDRINUSE')
  t.is(await fetch(url).then(response => response.text()), 'test server')
})
