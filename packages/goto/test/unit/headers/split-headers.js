'use strict'

const { default: test } = require('ava')

const { splitHeaders, hasExtraHeaders } = require('../../../src/headers')

const DEVICE_USER_AGENT = 'device-agent'

test('the device user agent fills in when the caller sent none', t => {
  const { userAgent, extra } = splitHeaders({ 'x-foo': 'bar' }, DEVICE_USER_AGENT)

  t.is(userAgent, DEVICE_USER_AGENT)
  t.deepEqual(extra, { 'x-foo': 'bar', 'user-agent': DEVICE_USER_AGENT })
})

test('a user agent the caller sent wins over the device one', t => {
  const { userAgent, extra } = splitHeaders({ 'user-agent': 'googlebot' }, DEVICE_USER_AGENT)

  t.is(userAgent, 'googlebot')
  t.deepEqual(extra, { 'user-agent': 'googlebot' })
})

test('without any user agent nothing is invented', t => {
  t.deepEqual(splitHeaders({ 'x-foo': 'bar' }), {
    cookie: undefined,
    userAgent: undefined,
    extra: { 'x-foo': 'bar' }
  })
})

test('the cookie is split out of the extra headers', t => {
  const { cookie, extra } = splitHeaders({ cookie: 'a=b', 'x-foo': 'bar' })

  t.is(cookie, 'a=b')
  t.deepEqual(extra, { 'x-foo': 'bar' })
})

test('sec-fetch-* headers never reach the extra headers', t => {
  const { extra } = splitHeaders({
    'sec-fetch-site': 'same-origin',
    'sec-fetch-mode': 'navigate',
    'x-foo': 'bar'
  })

  t.deepEqual(extra, { 'x-foo': 'bar' })
})

test('the headers passed in are not modified', t => {
  const headers = Object.freeze({ 'x-foo': 'bar' })

  splitHeaders(headers, DEVICE_USER_AGENT)

  t.deepEqual(headers, { 'x-foo': 'bar' })
})

test('a user agent alone is applied by the override, with no extra headers call', t => {
  t.false(hasExtraHeaders(splitHeaders({}, DEVICE_USER_AGENT)))
  t.false(hasExtraHeaders(splitHeaders({ 'user-agent': 'googlebot' })))
})

test('a user agent next to other headers is sent with them', t => {
  t.true(hasExtraHeaders(splitHeaders({ 'x-foo': 'bar' }, DEVICE_USER_AGENT)))
})

test('a single header that is not a user agent is still sent', t => {
  t.true(hasExtraHeaders(splitHeaders({ 'x-foo': 'bar' })))
})

test('an empty cookie stays among the extra headers', t => {
  const { cookie, extra } = splitHeaders({ cookie: '' })

  t.is(cookie, '')
  t.deepEqual(extra, { cookie: '' })
})

test('a cookie alone sends no extra headers', t => {
  t.false(hasExtraHeaders(splitHeaders({ cookie: 'a=b' })))
})

test('a cookie next to a user agent still sends the user agent as an extra header', t => {
  t.true(hasExtraHeaders(splitHeaders({ cookie: 'a=b' }, DEVICE_USER_AGENT)))
})

test('no headers send nothing', t => {
  t.false(hasExtraHeaders(splitHeaders({})))
})
