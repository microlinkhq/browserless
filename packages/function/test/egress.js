'use strict'

const { getBrowser } = require('@browserless/test')
const { default: test } = require('ava')

const createRunFunction = require('../src/function')
const browserlessFunction = require('..')()

const run = opts => {
  let seen
  const fake = (program, options) => {
    seen = options
    return async () => ({ isFulfilled: true, value: null, profiling: { phases: {} } })
  }
  return createRunFunction(fake)({
    url: 'https://example.com',
    code: '() => 1',
    needsNetwork: false,
    vmOpts: { ssrf: () => false },
    ...opts
  }).then(() => seen)
}

test('the browser socket is allowed and every other dial follows the policy', async t => {
  const { ssrf } = await run({ browserWSEndpoint: 'ws://127.0.0.1:43123/token' })
  t.true(ssrf('127.0.0.1', 43123))
  t.false(ssrf('127.0.0.1', 1))
  t.false(ssrf('10.0.0.1', 80))
})

test('an IPv6 browser socket is allowed on that port only', async t => {
  const { ssrf } = await run({ browserWSEndpoint: 'ws://[::1]:9/token' })
  t.true(ssrf('::1', 9))
  t.false(ssrf('::1', 1))
})

test('an explicit default websocket port is still allowed', async t => {
  const { ssrf } = await run({ browserWSEndpoint: 'ws://127.0.0.1:80/token' })
  t.true(ssrf('127.0.0.1', 80))
  t.false(ssrf('127.0.0.1', 1))
})

test('a leading-zero default port is the port that is dialed', async t => {
  const { ssrf } = await run({ browserWSEndpoint: 'ws://127.0.0.1:080/token' })
  t.true(ssrf('127.0.0.1', 80))
  t.false(ssrf('127.0.0.1', 8))
})

test('an explicit default secure websocket port is still allowed', async t => {
  const { ssrf } = await run({ browserWSEndpoint: 'wss://127.0.0.1:443/token' })
  t.true(ssrf('127.0.0.1', 443))
})

test('an explicit default IPv6 port is still allowed', async t => {
  const { ssrf } = await run({ browserWSEndpoint: 'wss://[::1]:443/token' })
  t.true(ssrf('::1', 443))
  t.false(ssrf('::1', 9))
})

test('an address with no port is not allowed', async t => {
  const { ssrf } = await run({ browserWSEndpoint: 'ws://127.0.0.1/token' })
  t.false(ssrf('127.0.0.1', 80))
})

test('an IPv6 address with no port is not allowed', async t => {
  const { ssrf } = await run({ browserWSEndpoint: 'ws://[::1]/token' })
  t.false(ssrf('::1', 80))
})

test('a run with no browser socket grants nothing on its own', async t => {
  const { ssrf } = await run({})
  t.false(ssrf('127.0.0.1', 43123))
})

test('a hostname endpoint is not granted', async t => {
  const { ssrf } = await run({ browserWSEndpoint: 'ws://browser.internal:9/token' })
  t.false(ssrf('127.0.0.1', 9))
  t.false(ssrf('browser.internal', 9))
})

test('the caller policy is kept and the browser socket is added', async t => {
  const { ssrf } = await run({
    browserWSEndpoint: 'ws://127.0.0.1:43123/token',
    vmOpts: { ssrf: address => address === '1.1.1.1' }
  })
  t.true(ssrf('1.1.1.1', 443))
  t.true(ssrf('127.0.0.1', 43123))
  t.false(ssrf('10.0.0.1', 80))
})

test('a hosts list gains the browser socket', async t => {
  const { hosts } = await run({
    browserWSEndpoint: 'ws://127.0.0.1:43123/token',
    vmOpts: { ssrf: () => false, hosts: [{ host: 'example.com', port: '443' }] }
  })
  t.deepEqual(hosts, [
    { host: 'example.com', port: '443' },
    { host: '127.0.0.1', port: '43123' }
  ])
})

test('an IPv6 browser socket is added to a hosts list', async t => {
  const { hosts } = await run({
    browserWSEndpoint: 'ws://[::1]:9/token',
    vmOpts: { ssrf: () => false, hosts: [{ host: 'example.com', port: '443' }] }
  })
  t.deepEqual(hosts, [
    { host: 'example.com', port: '443' },
    { host: '::1', port: '9' }
  ])
})

test('a hosts value that is not a list is forwarded', async t => {
  const { hosts } = await run({
    browserWSEndpoint: 'ws://127.0.0.1:43123/token',
    vmOpts: { ssrf: () => false, hosts: '127.0.0.1' }
  })
  t.is(hosts, '127.0.0.1')
})

test('without a hosts list the browser socket is not added', async t => {
  const options = await run({
    browserWSEndpoint: 'ws://127.0.0.1:43123/token',
    vmOpts: { ssrf: () => false }
  })
  t.is(options.hosts, undefined)
})

test('without a policy the isolate dials stay unrestricted', async t => {
  const options = await run({
    browserWSEndpoint: 'ws://127.0.0.1:43123/token',
    vmOpts: {}
  })
  t.is(options.ssrf, undefined)
})

const reachOutside = async ({ page }) => {
  const dgram = require('dgram')
  const dns = require('dns')
  const net = require('net')
  const attempt = run =>
    new Promise(resolve => {
      try {
        run(error => resolve(error ? error.code : 'reached'))
      } catch (error) {
        resolve(error.code)
      }
    })
  const connection = await attempt(done => {
    net.connect(9, '127.0.0.1').on('connect', done).on('error', done)
  })
  const socket = dgram.createSocket('udp4')
  const datagram = await attempt(done => socket.send('x', 9, '127.0.0.1', done))
  const multicast = await attempt(done => {
    socket.addMembership('224.0.0.114')
    done()
  })
  socket.close()
  const dnsServer = await attempt(done => {
    const resolver = new dns.Resolver({ timeout: 500, tries: 1 })
    resolver.setServers(['127.0.0.2'])
    resolver.resolve4('example.test', done)
  })
  return { title: await page.title(), connection, datagram, multicast, dnsServer }
}

const reachOutsideWith = async vmOpts => {
  const fn = browserlessFunction(reachOutside, {
    getBrowserless: getBrowser,
    vmOpts,
    retry: 0,
    timeout: 120000
  })
  const { value } = await fn('data:text/html,<title>sandboxed</title>')
  return value
}

test('a refusing policy covers connections, datagrams and DNS servers, not the browser socket', async t => {
  t.deepEqual(await reachOutsideWith({ ssrf: () => false }), {
    title: 'sandboxed',
    connection: 'ERESERVEDADDRESSRANGE',
    datagram: 'ERESERVEDADDRESSRANGE',
    multicast: 'EACCES',
    dnsServer: 'ERESERVEDADDRESSRANGE'
  })
})

test('a hosts list covers connections, datagrams and DNS servers, not the browser socket', async t => {
  t.deepEqual(await reachOutsideWith({ ssrf: () => true, hosts: [] }), {
    title: 'sandboxed',
    connection: 'EOUTGOINGREQUEST',
    datagram: 'EOUTGOINGREQUEST',
    multicast: 'EACCES',
    dnsServer: 'EOUTGOINGREQUEST'
  })
})
