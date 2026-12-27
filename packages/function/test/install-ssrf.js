'use strict'

const { default: test } = require('ava')
const { createServer } = require('http')
const { once } = require('events')
const { mkdtempSync, readdirSync, rmSync } = require('fs')
const { tmpdir } = require('os')
const path = require('path')

const createFactory = require('..')

const LOOPBACK = '127.0.0.1'

test('a package installs into tmpdir only from the addresses installSsrf allows', async t => {
  const requests = []
  const server = createServer((req, res) => {
    requests.push(req.url)
    res.writeHead(404).end()
  }).listen(0, LOOPBACK)
  await once(server, 'listening')
  t.teardown(() => server.close())
  const { port } = server.address()
  const specifier = `local-pkg@http://${LOOPBACK}:${port}/pkg.tgz`

  const install = async installSsrf => {
    const dir = mkdtempSync(path.join(tmpdir(), 'install-ssrf-'))
    const createFunction = createFactory({ tmpdir: dir, installSsrf })
    t.teardown(async () => {
      await createFunction.teardown()
      rmSync(dir, { recursive: true, force: true })
    })
    const code = `() => require(${JSON.stringify(specifier)})`
    await t.throwsAsync(createFunction(code, { retry: 0 })('https://example.com'), {
      message: /^Tarball /
    })
    t.notDeepEqual(readdirSync(dir), [])
  }

  const asked = []
  await install((address, port) => {
    asked.push([address, port])
    return false
  })
  t.deepEqual(asked[0], [LOOPBACK, port])
  t.deepEqual(requests, [])

  await install(() => true)
  t.deepEqual(requests, ['/pkg.tgz'])
})
