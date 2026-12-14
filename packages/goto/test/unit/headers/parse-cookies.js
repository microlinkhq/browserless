'use strict'

const { spawnSync } = require('child_process')
const { default: test } = require('ava')

const { parseCookies } = require('../../../src')

test('parse cookies from string with `; ` delimiter', t => {
  const url = 'https://example.com'
  const cookiesStr = 'foo=bar; hello=world'

  const cookies = parseCookies(url, cookiesStr)

  t.true(cookies.every(cookie => !!cookie.value))
  t.true(cookies.every(cookie => !!cookie.domain))
  t.true(cookies.every(cookie => !!cookie.path))
  t.true(cookies.every(cookie => !!cookie.name))
})

test('parse cookies from string with `;` delimiter', t => {
  const url = 'https://example.com'
  const cookiesStr = 'foo=bar;hello=world'

  const cookies = parseCookies(url, cookiesStr)

  t.true(cookies.every(cookie => !!cookie.value))
  t.true(cookies.every(cookie => !!cookie.domain))
  t.true(cookies.every(cookie => !!cookie.path))
  t.true(cookies.every(cookie => !!cookie.name))
})

test('works fine with subdomains', t => {
  const url = 'https://this.is.an.example.com'
  const cookiesStr = 'foo=bar;hello=world'

  const cookies = parseCookies(url, cookiesStr)

  t.true(cookies.every(cookie => cookie.domain === 'this.is.an.example.com'))
})

test('accepts a trailing `;` in the cookie header', t => {
  const cookies = parseCookies('https://example.com', 'foo=bar;')

  t.is(cookies.length, 1)
  t.is(cookies[0].name, 'foo')
  t.is(cookies[0].value, 'bar')
})

test('accepts doubled `;` delimiters', t => {
  const cookies = parseCookies('https://example.com', 'foo=bar;;hello=world;')

  t.deepEqual(
    cookies.map(cookie => cookie.name),
    ['foo', 'hello']
  )
})

test('ignores whitespace-only segments', t => {
  const cookies = parseCookies('https://example.com', 'foo=bar; ;hello=world')

  t.deepEqual(
    cookies.map(cookie => cookie.name),
    ['foo', 'hello']
  )
})

test('a header with only delimiters yields no cookies', t => {
  t.deepEqual(parseCookies('https://example.com', ';'), [])
  t.deepEqual(parseCookies('https://example.com', ' ; '), [])
})

test('accepts a trailing `;` when falling back to tough-cookie', t => {
  const cookies = parseCookies('file:///tmp/index.html', 'foo=bar;')

  t.deepEqual(
    cookies.map(cookie => cookie.name),
    ['foo']
  )
})

test('rejects a cookie string that tough-cookie cannot parse', t => {
  t.throws(() => parseCookies('https://example.com', 'foo=bar;baz'), {
    message: 'Cookie failed to parse'
  })
})

test('preserves default cookie path resolution', t => {
  const cookies = parseCookies('https://example.com/foo/bar', 'foo=bar;hello=world')

  t.true(cookies.every(cookie => cookie.path === '/foo'))
})

const countCookieJars = cookieHeaders => {
  const script = `
    const Module = require('module')
    const originalLoad = Module._load
    let cookieJars = 0

    Module._load = function (request, parent, isMain) {
      const mod = originalLoad(request, parent, isMain)
      if (request !== 'tough-cookie') return mod
      class CookieJar extends mod.CookieJar {
        constructor (...args) {
          super(...args)
          cookieJars += 1
        }
      }
      return { ...mod, CookieJar }
    }

    const { parseCookies } = require(${JSON.stringify(require.resolve('../../../src'))})
    const counts = ${JSON.stringify(cookieHeaders)}.map(cookieHeader => {
      const before = cookieJars
      try {
        parseCookies('https://example.com', cookieHeader)
      } catch {}
      return cookieJars - before
    })
    process.stdout.write(JSON.stringify(counts))
  `
  const { status, stdout, stderr } = spawnSync(process.execPath, ['-e', script], {
    encoding: 'utf8'
  })
  if (status !== 0) throw new Error(stderr)
  return JSON.parse(stdout)
}

test('a well formed cookie header is parsed without a cookie jar, a malformed one uses tough-cookie', t => {
  t.deepEqual(
    countCookieJars(['foo=bar;hello=world;one=more', 'foo=bar;', 'foo=bar;baz']),
    [0, 0, 1]
  )
})
