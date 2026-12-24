'use strict'

const { default: test } = require('ava')

const { runServer, getPage, getBrowserContext } = require('@browserless/test')

const SECRETS = {
  authorization: 'Bearer secret',
  'x-session-token': 'secret'
}

const PUBLIC = { 'accept-language': 'es' }

const secretsOf = headers => Object.keys(SECRETS).filter(name => headers[name] !== undefined)

const ALL_SECRETS = Object.keys(SECRETS)

const runRecorder = async (t, routes = {}) => {
  const requests = []
  const url = await runServer(t, ({ req, res }) => {
    requests.push({ path: req.url, method: req.method, headers: req.headers })
    res.setHeader('access-control-allow-origin', '*')
    const route = routes[req.url]
    if (route?.location) return res.writeHead(302, { location: route.location }).end()
    res.setHeader('content-type', route?.type ?? 'text/html')
    res.end(route?.body ?? 'ok')
  })
  const { origin } = new URL(url)
  return {
    origin,
    requests,
    secretsAt: path => {
      const found = requests.filter(request => request.path === path)
      return found.map(({ headers }) => secretsOf(headers))
    }
  }
}

const pageWithAssets = other => ({
  type: 'text/html',
  body: `<img src="/own.png"><img src="/redirect.png"><img src="${other}/image.png">
    <script src="${other}/script.js"></script>
    <script>window.done = Promise.allSettled([
      fetch('/api', { method: 'POST', body: '1' }), fetch('${other}/api')
    ])</script>`
})

const createSite = async t => {
  const other = await runRecorder(t)
  const site = await runRecorder(t, {
    '/page': pageWithAssets(other.origin),
    '/redirect.png': { location: `${other.origin}/redirected.png` },
    '/leave': { location: `${other.origin}/landed` }
  })
  return { site, other }
}

const visit = async (t, opts) => {
  const browserless = await getBrowserContext(t)
  const page = await browserless.page()
  t.teardown(() => page.close())
  const result = await browserless.goto(page, { adblock: false, ...opts })
  await page.evaluate(() => window.done)
  return { browserless, page, ...result }
}

const assertOnlyOnOrigin = (t, { site, other }) => {
  for (const path of ['/page', '/own.png', '/redirect.png', '/api']) {
    t.deepEqual(site.secretsAt(path), [ALL_SECRETS], path)
  }
  for (const path of ['/image.png', '/script.js', '/api', '/redirected.png']) {
    t.deepEqual(other.secretsAt(path), [[]], path)
  }
  for (const { path, headers } of [...site.requests, ...other.requests]) {
    t.is(headers['accept-language'], 'es', path)
  }
}

test('credentials are sent only to the origin of the url', async t => {
  const { site, other } = await createSite(t)
  await visit(t, { url: `${site.origin}/page`, headers: { ...SECRETS, ...PUBLIC } })
  assertOnlyOnOrigin(t, { site, other })
})

test('credentials are sent only to the origin of the url when requests are intercepted', async t => {
  const { site, other } = await createSite(t)
  const intercepted = []
  await visit(t, {
    url: `${site.origin}/page`,
    headers: { ...SECRETS, ...PUBLIC },
    abortTypes: ['font'],
    authenticate: { username: 'user', password: 'password' },
    onPageRequest: req => {
      intercepted.push(req.url())
      return req.continue(req.continueRequestOverrides(), 0)
    }
  })
  t.true(intercepted.includes(`${other.origin}/image.png`))
  assertOnlyOnOrigin(t, { site, other })
})

test('credentials do not follow a url that redirects to another origin', async t => {
  const { site, other } = await createSite(t)
  const { response } = await visit(t, { url: `${site.origin}/leave`, headers: SECRETS })
  t.is(response.url(), `${other.origin}/landed`)
  t.deepEqual(site.secretsAt('/leave'), [ALL_SECRETS])
  t.deepEqual(other.secretsAt('/landed'), [[]])
})

test('credentials are not sent to another host of the same site', async t => {
  const { site } = await createSite(t)
  const { port } = new URL(site.origin)
  const html = `<img src="http://app.localhost:${port}/own.png">
    <img src="http://api.localhost:${port}/image.png">`
  await visit(t, { url: `http://app.localhost:${port}/`, html, headers: SECRETS })
  t.deepEqual(site.secretsAt('/own.png'), [ALL_SECRETS])
  t.deepEqual(site.secretsAt('/image.png'), [[]])
})

test('html without a url sends no credentials', async t => {
  const { site } = await createSite(t)
  await visit(t, { html: `<img src="${site.origin}/own.png">`, headers: SECRETS })
  t.deepEqual(site.secretsAt('/own.png'), [[]])
})

test('a url with a login still gets the credentials', async t => {
  const { site } = await createSite(t)
  const url = `${site.origin.replace('://', '://user:password@')}/page`
  await visit(t, { url, headers: { 'x-session-token': 'secret' } })
  t.deepEqual(site.secretsAt('/page'), [['x-session-token']])
})

test('the credentials of the last navigation replace the previous ones', async t => {
  const { site, other } = await createSite(t)
  const { browserless, page } = await visit(t, { url: `${site.origin}/first`, headers: SECRETS })
  const html = `<img src="${site.origin}/own.png">`

  await browserless.goto(page, {
    adblock: false,
    url: `${other.origin}/second`,
    headers: { 'X-Session-Token': 'other' }
  })
  await browserless.goto(page, { adblock: false, url: other.origin, html, headers: PUBLIC })

  t.deepEqual(site.secretsAt('/first'), [ALL_SECRETS])
  t.deepEqual(other.secretsAt('/second'), [['x-session-token']])
  t.deepEqual(site.secretsAt('/own.png'), [[]])

  await browserless.goto(page, { adblock: false, url: `${other.origin}/third`, headers: PUBLIC })
  t.deepEqual(other.secretsAt('/third'), [[]])
})

test('the credentials win over the ones the page sets, whatever their case', async t => {
  const { site } = await createSite(t)
  const { page } = await visit(t, { url: `${site.origin}/first`, headers: SECRETS })
  await page.evaluate(() => fetch('/api', { headers: { Authorization: 'own', 'X-Own': 'kept' } }))
  const { headers } = site.requests.find(({ path }) => path === '/api')
  t.is(headers.authorization, SECRETS.authorization)
  t.is(headers['x-own'], 'kept')
})

test('no session is opened for a page with no credentials', async t => {
  const { site } = await createSite(t)
  const page = await getPage(t)
  const { createCDPSession } = page
  let sessions = 0
  page.createCDPSession = (...args) => {
    sessions += 1
    return createCDPSession.apply(page, args)
  }
  const browserless = await getBrowserContext(t)
  await browserless.goto(page, { url: `${site.origin}/first`, adblock: false, headers: PUBLIC })
  t.is(sessions, 0)
  await browserless.goto(page, { url: `${site.origin}/first`, adblock: false, headers: SECRETS })
  t.is(sessions, 1)
})
