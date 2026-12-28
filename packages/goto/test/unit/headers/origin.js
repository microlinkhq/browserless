'use strict'

const { default: test } = require('ava')

const { runServer, getPage, getBrowserContext } = require('@browserless/test')
const createTest = require('@browserless/test/create')
const { driver } = require('browserless')

const setOriginHeaders = require('../../../src/origin-headers')

const SECRETS = {
  authorization: 'Bearer secret',
  'x-session-token': 'secret'
}

const PUBLIC = { 'accept-language': 'es' }

const ALL_SECRETS = Object.keys(SECRETS)

const secretsOf = headers => ALL_SECRETS.filter(name => headers[name] !== undefined)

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
    <img src="/moved.png">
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
    '/leave': { location: `${other.origin}/landed` },
    '/moved.png': { location: '/moved-here.png' }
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
  for (const path of ['/page', '/own.png', '/redirect.png', '/moved-here.png', '/api']) {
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

const WINDOWS_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36'

const PHONE_AGENT =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Mobile Safari/537.36'

const readIdentity = frame => frame.evaluate(() => [navigator.userAgent, navigator.platform])

const readHostPlatform = async (t, browserless) => {
  const page = await browserless.page()
  t.teardown(() => page.close())
  return page.evaluate(() => navigator.platform)
}

test('a page asked for with credentials keeps the platform of its user agent', async t => {
  const { origin, requests } = await runRecorder(t)
  const { browserless, page } = await visit(t, {
    url: `${origin}/first`,
    headers: { ...SECRETS, 'user-agent': WINDOWS_AGENT }
  })
  t.deepEqual(await readIdentity(page), [WINDOWS_AGENT, 'Win32'])
  t.is(requests[0].headers['user-agent'], WINDOWS_AGENT)
  t.is(requests[0].headers['sec-ch-ua-platform'], '"Windows"')

  for (const [path, headers] of [
    ['/another-agent', { ...SECRETS, 'user-agent': PHONE_AGENT }],
    ['/without-credentials', { 'user-agent': PHONE_AGENT }]
  ]) {
    await browserless.goto(page, { url: `${origin}${path}`, adblock: false, headers })
    t.deepEqual(await readIdentity(page), [PHONE_AGENT, 'Linux armv8l'], path)
  }

  await browserless.goto(page, {
    url: `${origin}/back`,
    adblock: false,
    headers: { 'user-agent': WINDOWS_AGENT }
  })
  t.deepEqual(await readIdentity(page), [WINDOWS_AGENT, 'Win32'], '/back')
})

test('an agent set on the page after a load with credentials wins', async t => {
  const { origin } = await runRecorder(t)
  const { browserless, page } = await visit(t, {
    url: `${origin}/page`,
    headers: { ...SECRETS, 'user-agent': WINDOWS_AGENT }
  })
  const host = await readHostPlatform(t, browserless)

  await page.setUserAgent({ userAgent: 'custom', platform: 'Custom' })
  await page.goto(`${origin}/next`)
  t.deepEqual(await readIdentity(page), ['custom', 'Custom'])

  await page.setUserAgent('plain')
  await page.goto(`${origin}/last`)
  t.deepEqual(await readIdentity(page), ['plain', host])
})

test('an agent without a platform of its own drops the previous one', async t => {
  const { origin } = await runRecorder(t)
  const { browserless, page } = await visit(t, {
    url: `${origin}/first`,
    headers: { ...SECRETS, 'user-agent': WINDOWS_AGENT }
  })
  const host = await readHostPlatform(t, browserless)

  for (const [path, headers] of [
    ['/with-credentials', { ...SECRETS, 'user-agent': 'custom' }],
    ['/without-credentials', { 'user-agent': 'custom' }]
  ]) {
    await browserless.goto(page, { url: `${origin}${path}`, adblock: false, headers })
    t.deepEqual(await readIdentity(page), ['custom', host], path)
  }
})

test('an agent set on a page with no device agent wins', async t => {
  const { origin } = await runRecorder(t)
  const { page } = await visit(t, { url: `${origin}/page`, device: 'none', headers: SECRETS })

  await page.setUserAgent({ userAgent: 'custom', platform: 'Custom' })
  await page.goto(`${origin}/next`)

  t.deepEqual(await readIdentity(page), ['custom', 'Custom'])
})

test('a page watches its user agent once', async t => {
  const { origin } = await runRecorder(t)
  const headers = { ...SECRETS, 'user-agent': WINDOWS_AGENT }
  const { browserless, page } = await visit(t, { url: `${origin}/first`, headers })
  const { setUserAgent } = page

  await browserless.goto(page, { url: `${origin}/second`, adblock: false, headers })
  t.is(page.setUserAgent, setUserAgent)
})

test('a navigation without headers withdraws the credentials', async t => {
  const { site } = await createSite(t)
  const { browserless, page } = await visit(t, { url: `${site.origin}/first`, headers: SECRETS })

  await browserless.goto(page, {
    adblock: false,
    url: site.origin,
    html: `<img src="${site.origin}/own.png">`
  })
  await browserless.goto(page, { adblock: false, url: `${site.origin}/second` })

  t.deepEqual(site.secretsAt('/own.png'), [[]])
  t.deepEqual(site.secretsAt('/second'), [[]])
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

test('a header Chrome refuses does not hold the request', async t => {
  const { site } = await createSite(t)
  const headers = { authorization: 'Bearer secret', 'x-session-token': 'line\nbreak' }
  const { response, error } = await visit(t, { url: `${site.origin}/first`, headers })
  t.is(error, undefined)
  t.is(response.status(), 200)
  t.deepEqual(site.secretsAt('/first'), [[]])
})

test('a header without a value is not sent', async t => {
  const { site } = await createSite(t)
  const headers = { authorization: 'Bearer secret', 'x-session-token': undefined, 'x-retry': 3 }
  await visit(t, { url: `${site.origin}/first`, headers })
  t.deepEqual(site.secretsAt('/first'), [['authorization']])
  t.is(site.requests.find(({ path }) => path === '/first').headers['x-retry'], '3')
})

test('a service worker does not take the credentials away', async t => {
  const site = await runRecorder(t, {
    '/sw.js': {
      type: 'text/javascript',
      body: `addEventListener('activate', event => event.waitUntil(clients.claim()))
        addEventListener('fetch', event => event.respondWith(new Response('from worker')))`
    }
  })
  const url = `${site.origin}/first`
  const { browserless, page } = await visit(t, { url, headers: SECRETS })
  const whoAnswers = () => page.evaluate(() => fetch('/api').then(res => res.text()))
  await page.evaluate(async () => {
    const claimed = new Promise(resolve => {
      navigator.serviceWorker.addEventListener('controllerchange', resolve)
    })
    await navigator.serviceWorker.register('/sw.js')
    await claimed
  })

  t.is(await whoAnswers(), 'ok')
  t.deepEqual(site.secretsAt('/api'), [ALL_SECRETS])

  await browserless.goto(page, { adblock: false, url: 'about:blank', headers: PUBLIC })
  await browserless.goto(page, { adblock: false, url, headers: PUBLIC })
  t.is(await whoAnswers(), 'from worker')
})

const isolated = createTest({
  timeout: 120000,
  args: driver.defaultArgs
    .filter(arg => !arg.startsWith('--disable-features') && !arg.includes('site-isolation'))
    .concat('--site-per-process')
})

test('a cross-site iframe in its own process gets the credentials on the origin alone', async t => {
  const routes = {}
  const other = await runRecorder(t, routes)
  const site = await runRecorder(t, {
    '/page': {
      body: `<iframe src="${other.origin.replace('127.0.0.1', 'localhost')}/frame"></iframe>`
    }
  })
  routes['/frame'] = {
    body: `<img src="${site.origin}/from-frame"><img src="/own-in-frame">
      <iframe src="${other.origin.replace('127.0.0.1', 'deep.localhost')}/nested"></iframe>`
  }
  routes['/nested'] = { body: `<img src="${site.origin}/from-nested-frame">` }
  const browserless = await isolated.getBrowserContext(t)
  const page = await browserless.page()
  t.teardown(() => page.close())

  await browserless.goto(page, {
    adblock: false,
    url: `${site.origin}/page`,
    headers: SECRETS,
    waitUntil: 'load'
  })

  t.deepEqual(site.secretsAt('/from-frame'), [ALL_SECRETS])
  t.deepEqual(site.secretsAt('/from-nested-frame'), [ALL_SECRETS])
  t.deepEqual(other.secretsAt('/frame'), [[]])
  t.deepEqual(other.secretsAt('/own-in-frame'), [[]])

  for (const headers of [PUBLIC, SECRETS]) {
    site.requests.length = 0
    await browserless.goto(page, {
      adblock: false,
      url: `${site.origin}/page`,
      headers,
      waitUntil: 'load'
    })
    const expected = headers === SECRETS ? ALL_SECRETS : []
    t.deepEqual(site.secretsAt('/from-frame'), [expected])
  }
})

test('a frame in its own process keeps the platform when it navigates again', async t => {
  const other = await runRecorder(t)
  const frameOrigin = other.origin.replace('127.0.0.1', 'localhost')
  const site = await runRecorder(t, {
    '/page': { body: `<iframe src="${frameOrigin}/frame"></iframe>` }
  })
  const browserless = await isolated.getBrowserContext(t)
  const page = await browserless.page()
  t.teardown(() => page.close())
  await browserless.goto(page, {
    adblock: false,
    url: `${site.origin}/page`,
    headers: { ...SECRETS, 'user-agent': WINDOWS_AGENT },
    waitUntil: 'load'
  })

  const frame = await page.waitForFrame(`${frameOrigin}/frame`)
  await Promise.all([
    frame.waitForNavigation(),
    frame.evaluate(() => window.location.assign('/again'))
  ])

  t.deepEqual(await readIdentity(frame), [WINDOWS_AGENT, 'Win32'])
})

const createFakeSession = ({ name, sent, failing = [] }) => {
  const listeners = {}
  return {
    listeners,
    emit: (event, value) => listeners[event](value),
    on: (event, listener) => (listeners[event] = listener),
    send: async (method, params) => {
      sent.push([name, method, params])
      if (failing.includes(method)) throw new Error(`${method} failed`)
    }
  }
}

const createFakePage = ({ failures = 0 } = {}) => {
  const fake = { attempts: 0, sent: [], bypassed: false }
  fake.failing = []
  const session = createFakeSession({ name: 'page', sent: fake.sent, failing: fake.failing })
  fake.session = session
  fake.pause = (...args) => session.emit('Fetch.requestPaused', ...args)
  fake.page = {
    createCDPSession: async () => {
      fake.attempts += 1
      if (fake.attempts <= failures) throw new Error('target closed')
      return session
    },
    isServiceWorkerBypassed: () => fake.bypassed,
    setBypassServiceWorker: async bypass => (fake.bypassed = bypass)
  }
  return fake
}

const trackFakePage = async ({ failing = [] } = {}) => {
  const fake = createFakePage()
  fake.page.setUserAgent = async ({ userAgent }) => {
    if (userAgent === 'refused') throw new Error('Invalid override')
  }
  setOriginHeaders.watchPlatform(fake.page)
  await setOriginHeaders(fake.page, 'http://localhost', SECRETS)
  fake.failing.push(...failing)
  return fake
}

const platformsOf = sent =>
  sent
    .filter(([, method]) => method === 'Emulation.setUserAgentOverride')
    .map(([, , { platform }]) => platform)

test('a page given no user agent shares no platform', async t => {
  const fake = await trackFakePage()
  t.deepEqual(platformsOf(fake.sent), [])
})

test('a refused user agent keeps the platform of the previous one', async t => {
  const fake = await trackFakePage()
  await fake.page.setUserAgent({ userAgent: 'windows', platform: 'Win32' })
  await t.throwsAsync(fake.page.setUserAgent({ userAgent: 'refused', platform: 'Refused' }))
  await setOriginHeaders(fake.page, 'http://localhost', SECRETS)
  t.deepEqual(platformsOf(fake.sent), ['Win32', 'Win32'])
})

test('a platform changed while the agent is being set is not shared', async t => {
  const fake = await trackFakePage()
  const override = { userAgent: 'windows', platform: 'Win32' }
  const pending = fake.page.setUserAgent(override)
  override.platform = 'Changed'
  await pending
  t.deepEqual(platformsOf(fake.sent), ['Win32'])
})

test('a session that cannot take the platform still gives the service worker back', async t => {
  const fake = await trackFakePage()
  await fake.page.setUserAgent({ userAgent: 'windows', platform: 'Win32' })
  fake.failing.push('Emulation.setUserAgentOverride')
  await setOriginHeaders(fake.page, 'http://localhost', {})
  fake.bypassed = true
  await setOriginHeaders(fake.page, 'http://localhost', {})
  t.true(fake.bypassed)
})

test('a session that cannot take the platform does not fail the user agent', async t => {
  const fake = await trackFakePage({ failing: ['Emulation.setUserAgentOverride'] })
  await t.notThrowsAsync(fake.page.setUserAgent({ userAgent: 'windows', platform: 'Win32' }))
  t.deepEqual(platformsOf(fake.sent), ['Win32'])
})

const withoutAttach = sent =>
  sent
    .filter(([, method]) => method !== 'Target.setAutoAttach')
    .map(([, method, params]) => (params ? [method, params] : [method]))

test('an https url gets the credentials on its own origin alone', async t => {
  const fake = createFakePage()

  await setOriginHeaders(fake.page, 'https://example.com/path', { authorization: 'secret' })
  const headers = { Authorization: 'own', 'X-Own': 'kept' }
  fake.pause({ requestId: 'own', request: { url: 'https://example.com/a', headers } })
  fake.pause({ requestId: 'plain', request: { url: 'http://example.com/a', headers } })

  t.deepEqual(withoutAttach(fake.sent), [
    [
      'Fetch.enable',
      {
        patterns: [
          { urlPattern: 'https://example.com/*' },
          { urlPattern: 'https://*@example.com/*' }
        ]
      }
    ],
    [
      'Fetch.continueRequest',
      {
        requestId: 'own',
        headers: [
          { name: 'X-Own', value: 'kept' },
          { name: 'authorization', value: 'secret' }
        ]
      }
    ],
    ['Fetch.continueRequest', { requestId: 'plain' }]
  ])
})

test('requests stop being paused when there is nothing to send', async t => {
  const fake = createFakePage()

  await setOriginHeaders(fake.page, undefined, SECRETS)
  t.is(fake.attempts, 0)

  await setOriginHeaders(fake.page, 'https://example.com', SECRETS)
  await setOriginHeaders(fake.page, undefined, SECRETS)
  await setOriginHeaders(fake.page, 'https://example.com', {})

  t.deepEqual(
    withoutAttach(fake.sent).map(([method]) => method),
    ['Fetch.enable', 'Fetch.disable']
  )
})

test('the service worker bypass goes back to what the caller had', async t => {
  for (const callerBypass of [true, false]) {
    const fake = createFakePage()
    fake.bypassed = callerBypass

    await setOriginHeaders(fake.page, 'https://example.com', SECRETS)
    await setOriginHeaders(fake.page, 'https://example.org', SECRETS)
    t.true(fake.bypassed)
    await setOriginHeaders(fake.page, 'https://example.com', {})

    t.is(fake.bypassed, callerBypass)
  }
})

test('a session that failed to open is opened again', async t => {
  const fake = createFakePage({ failures: 1 })

  await t.throwsAsync(setOriginHeaders(fake.page, 'https://example.com', SECRETS))
  await setOriginHeaders(fake.page, 'https://example.com', SECRETS)

  t.is(fake.attempts, 2)
})

test('a frame that fails or goes away does not affect the others', async t => {
  const fake = createFakePage()
  await setOriginHeaders(fake.page, 'https://example.com', SECRETS)

  const broken = createFakeSession({ name: 'broken', sent: fake.sent, failing: ['Fetch.enable'] })
  const gone = createFakeSession({ name: 'gone', sent: fake.sent })
  fake.session.emit('sessionattached', broken)
  fake.session.emit('sessionattached', gone)
  fake.session.emit('sessiondetached', gone)
  fake.sent.length = 0

  await t.throwsAsync(setOriginHeaders(fake.page, 'https://example.com', SECRETS), {
    message: 'Fetch.enable failed'
  })

  t.deepEqual(
    fake.sent
      .filter(([, method]) => method.startsWith('Fetch.'))
      .map(([name, method]) => `${name} ${method}`),
    ['page Fetch.enable', 'broken Fetch.enable']
  )
})

test('a bypass that could not be restored is restored by the next navigation', async t => {
  const fake = createFakePage()
  const restore = fake.page.setBypassServiceWorker
  await setOriginHeaders(fake.page, 'https://example.com', SECRETS)

  fake.page.setBypassServiceWorker = async () => {
    throw new Error('target closed')
  }
  await t.throwsAsync(setOriginHeaders(fake.page, 'https://example.com', {}))
  fake.page.setBypassServiceWorker = restore
  await setOriginHeaders(fake.page, 'https://example.com', {})

  t.false(fake.bypassed)
})

test('a navigation that sets credentials while others are withdrawn keeps the caller value', async t => {
  const fake = createFakePage()
  await setOriginHeaders(fake.page, 'https://example.com', SECRETS)

  await Promise.all([
    setOriginHeaders(fake.page, 'https://example.com', {}),
    setOriginHeaders(fake.page, 'https://example.org', SECRETS)
  ])
  await setOriginHeaders(fake.page, 'https://example.com', {})

  t.false(fake.bypassed)
})

test('an earlier update that finishes late does not lose the caller value', async t => {
  const fake = createFakePage()
  const restore = fake.page.setBypassServiceWorker
  await setOriginHeaders(fake.page, 'https://example.com', SECRETS)

  let finish
  fake.page.setBypassServiceWorker = () => new Promise(resolve => (finish = resolve))
  const earlier = setOriginHeaders(fake.page, 'https://example.com', SECRETS)
  await new Promise(setImmediate)
  fake.page.setBypassServiceWorker = async () => {
    throw new Error('target closed')
  }
  await t.throwsAsync(setOriginHeaders(fake.page, 'https://example.com', {}))
  finish()
  await earlier
  fake.page.setBypassServiceWorker = restore
  await setOriginHeaders(fake.page, 'https://example.com', {})

  t.false(fake.bypassed)
})

test('requests that could not stop being paused are retried by the next navigation', async t => {
  const fake = createFakePage()
  await setOriginHeaders(fake.page, 'https://example.com', SECRETS)

  fake.failing.push('Fetch.disable')
  await t.throwsAsync(setOriginHeaders(fake.page, 'https://example.com', {}))
  fake.failing.length = 0
  fake.sent.length = 0
  await setOriginHeaders(fake.page, 'https://example.com', {})

  t.deepEqual(
    withoutAttach(fake.sent).map(([method]) => method),
    ['Fetch.disable']
  )
})

test('withdrawing stops attaching to frames and asks the page alone', async t => {
  const fake = createFakePage()
  await setOriginHeaders(fake.page, 'https://example.com', SECRETS)
  fake.session.emit('sessionattached', createFakeSession({ name: 'frame', sent: fake.sent }))
  fake.sent.length = 0

  await setOriginHeaders(fake.page, 'https://example.com', {})

  t.deepEqual(
    fake.sent.map(([name, method, params]) => [name, method, params?.autoAttach]),
    [
      ['page', 'Target.setAutoAttach', false],
      ['page', 'Fetch.disable', undefined]
    ]
  )
})

test('a value with no string form does not hold the request', async t => {
  const throwsNothing = {
    toString: () => {
      throw null // eslint-disable-line no-throw-literal
    }
  }
  for (const value of [Object.create(null), throwsNothing]) {
    const fake = createFakePage()
    await setOriginHeaders(fake.page, 'https://example.com', { 'x-token': value })
    fake.sent.length = 0

    fake.pause({ requestId: '1', request: { url: 'https://example.com/', headers: {} } })
    await new Promise(setImmediate)

    t.deepEqual(withoutAttach(fake.sent), [['Fetch.continueRequest', { requestId: '1' }]])
  }
})

test('the call does not end while a command is still in flight', async t => {
  const fake = createFakePage()
  let finish
  fake.page.setBypassServiceWorker = () => new Promise(resolve => (finish = resolve))
  fake.failing.push('Fetch.enable')
  let ended = false

  const call = setOriginHeaders(fake.page, 'https://example.com', SECRETS)
  const outcome = t.throwsAsync(call).then(() => (ended = true))
  await new Promise(setImmediate)
  t.false(ended)
  finish()
  await outcome
})
