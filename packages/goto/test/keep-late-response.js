'use strict'

const { runServer, getBrowserContext } = require('@browserless/test')
const { default: test } = require('ava')

const TIMEOUT = 9000
const STOP_LOADING_HEAD_START = 2000

const blockEventLoop = milliseconds =>
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds)

const lateLoadPage = title =>
  `<html><body><h1>${title}</h1><img src="/never-loads.png"></body></html>`

const reNavigatingPage = target =>
  `<html><body><h1>first</h1><script>
    addEventListener('DOMContentLoaded', () => location.assign('${target}'))
  </script><img src="/never-loads.png"></body></html>`

const lateLoadServer = (t, routes) => {
  const pending = []
  t.teardown(() => pending.forEach(res => res.destroy()))
  return runServer(t, ({ req, res }) => {
    const route = routes[req.url]
    if (!route) {
      pending.push(res)
      return
    }
    route(res, pending)
  })
}

const html = body => res => {
  res.setHeader('content-type', 'text/html')
  res.end(body)
}

const neverEndingHtml = head => (res, pending) => {
  pending.push(res)
  res.setHeader('content-type', 'text/html')
  res.write(head)
}

const redirect = location => res => {
  res.statusCode = 302
  res.setHeader('location', location)
  res.end()
}

const gotoOptions = (url, opts) => ({
  url,
  timeout: TIMEOUT,
  adblock: false,
  waitUntil: 'load',
  ...opts
})

const navigate = (t, url, opts) =>
  getBrowserContext(t).then(browserless =>
    browserless.withPage((page, goto) => async () => {
      const { response } = await goto(page, gotoOptions(url, opts))
      return {
        status: response?.status(),
        url: response?.url(),
        redirects: response
          ?.request()
          .redirectChain()
          .map(req => req.response().status()),
        heading: await page.evaluate(() => document.querySelector('h1')?.textContent)
      }
    })()
  )

test('a late `load` returns no response by default', async t => {
  const url = await lateLoadServer(t, { '/': html(lateLoadPage('parsed')) })

  const result = await navigate(t, url)

  t.is(result.status, undefined)
  t.is(result.heading, 'parsed')
})

test('`keepLateResponse` returns the response of a parsed document whose `load` is late', async t => {
  const url = await lateLoadServer(t, { '/': html(lateLoadPage('parsed')) })

  const result = await navigate(t, url, { keepLateResponse: true })

  t.is(result.status, 200)
  t.is(result.url, url)
  t.deepEqual(result.redirects, [])
  t.is(result.heading, 'parsed')
})

test('`keepLateResponse` also applies with `waitUntil: auto`', async t => {
  const url = await lateLoadServer(t, { '/': html(lateLoadPage('parsed')) })

  const result = await navigate(t, url, { keepLateResponse: true, waitUntil: 'auto' })

  t.is(result.status, 200)
  t.is(result.heading, 'parsed')
})

const waitUntilAutoArgs = async (t, body) => {
  const url = await lateLoadServer(t, { '/': html(body) })
  let args

  await navigate(t, url, {
    keepLateResponse: true,
    waitUntil: 'auto',
    waitUntilAuto: (page, { response, isLateResponse }) => {
      args = { status: response?.status(), isLateResponse }
    }
  })

  return args
}

test('`keepLateResponse` still runs the `waitUntilAuto` of the caller', async t => {
  t.deepEqual(await waitUntilAutoArgs(t, lateLoadPage('parsed')), {
    status: 200,
    isLateResponse: true
  })
})

test('`waitUntilAuto` is told a response in time is not late', async t => {
  t.deepEqual(await waitUntilAutoArgs(t, '<html><body><h1>fast</h1></body></html>'), {
    status: 200,
    isLateResponse: false
  })
})

test('`keepLateResponse` still takes the screenshot of a page whose `load` is late', async t => {
  const url = await lateLoadServer(t, { '/': html(lateLoadPage('parsed')) })
  const browserless = await getBrowserContext(t)

  const screenshot = await browserless.screenshot(url, {
    timeout: TIMEOUT,
    adblock: false,
    keepLateResponse: true
  })

  t.true(screenshot?.length > 0)
})

const navigateInAutoMode = async (t, url) => {
  const browserless = await getBrowserContext(t)
  return browserless.withPage((page, goto) => async () => {
    const waitForNetworkIdle = page.waitForNetworkIdle.bind(page)
    let waitedForNetworkIdle = false
    page.waitForNetworkIdle = opts => {
      waitedForNetworkIdle = true
      return waitForNetworkIdle(opts)
    }
    const { response } = await goto(
      page,
      gotoOptions(url, { keepLateResponse: true, waitUntil: 'auto' })
    )
    return { status: response?.status(), waitedForNetworkIdle }
  })()
}

test('`keepLateResponse` keeps the network idle wait of a `load` in time', async t => {
  const url = await lateLoadServer(t, {
    '/': html('<html><body><h1>fast</h1></body></html>')
  })

  t.deepEqual(await navigateInAutoMode(t, url), { status: 200, waitedForNetworkIdle: true })
})

test('`keepLateResponse` skips the network idle wait of a late response', async t => {
  const url = await lateLoadServer(t, { '/': html(lateLoadPage('parsed')) })

  t.deepEqual(await navigateInAutoMode(t, url), { status: 200, waitedForNetworkIdle: false })
})

test('`keepLateResponse` ignores the documents of subframes', async t => {
  const url = await lateLoadServer(t, {
    '/': html(
      '<html><body><h1>main</h1><iframe src="/frame"></iframe><img src="/never-loads.png">'
    ),
    '/frame': html('<html><body>frame</body></html>')
  })

  const result = await navigate(t, url, { keepLateResponse: true })

  t.is(result.status, 200)
  t.is(result.url, url)
})

test('`keepLateResponse` returns no response for `html`', async t => {
  const url = await lateLoadServer(t, {
    '/': html('<html><body><h1>served</h1></body></html>')
  })

  const result = await navigate(t, url, {
    keepLateResponse: true,
    html: `<script>location.replace('${url}')</script>`
  })

  t.is(result.status, undefined)
})

test('`keepLateResponse` detaches its listeners after the navigation', async t => {
  const url = await lateLoadServer(t, { '/': html(lateLoadPage('parsed')) })
  const browserless = await getBrowserContext(t)

  const counts = await browserless.withPage((page, goto) => async () => {
    const count = () => [
      page.listenerCount('response'),
      page._client().listenerCount('Page.lifecycleEvent'),
      page._client().listenerCount('Page.frameNavigated')
    ]
    const before = count()
    await goto(page, gotoOptions(url, { keepLateResponse: true }))
    return { before, after: count() }
  })()

  t.deepEqual(counts.after, counts.before)
})

test('`keepLateResponse` returns the final response of a redirect chain', async t => {
  const url = await lateLoadServer(t, {
    '/': redirect('/landing'),
    '/landing': html(lateLoadPage('landed'))
  })

  const result = await navigate(t, url, { keepLateResponse: true })

  t.is(result.status, 200)
  t.is(result.url, new URL('/landing', url).href)
  t.deepEqual(result.redirects, [302])
  t.is(result.heading, 'landed')
})

test('`keepLateResponse` returns the document the page navigated to by itself', async t => {
  const url = await lateLoadServer(t, {
    '/': html(reNavigatingPage('/?delivery_country=dk')),
    '/?delivery_country=dk': html(lateLoadPage('second'))
  })

  const result = await navigate(t, url, { keepLateResponse: true })

  t.is(result.status, 200)
  t.is(result.url, new URL('/?delivery_country=dk', url).href)
  t.is(result.heading, 'second')
})

test('`keepLateResponse` returns no response for a document still being parsed', async t => {
  const url = await lateLoadServer(t, {
    '/': neverEndingHtml('<html><body><h1>partial</h1>')
  })

  const result = await navigate(t, url, { keepLateResponse: true })

  t.is(result.status, undefined)
})

test('`keepLateResponse` returns no response when stopping the load answers before the timeout', async t => {
  const url = await lateLoadServer(t, {
    '/': neverEndingHtml('<html><body><h1>partial</h1>')
  })
  const browserless = await getBrowserContext(t)

  const result = await browserless.withPage((page, goto) => async () => {
    const pageGoto = page.goto.bind(page)
    page.goto = (...args) => {
      const navigation = pageGoto(...args)
      blockEventLoop(STOP_LOADING_HEAD_START)
      return navigation
    }
    const { response, error } = await goto(page, gotoOptions(url, { keepLateResponse: true }))
    return { status: response?.status(), error }
  })()

  t.deepEqual(result, { status: undefined, error: undefined })
})

test('`keepLateResponse` drops the first document once the page committed another one still being parsed', async t => {
  const url = await lateLoadServer(t, {
    '/': html(reNavigatingPage('/next')),
    '/next': neverEndingHtml('<html><body><h1>partial</h1>')
  })

  const result = await navigate(t, url, { keepLateResponse: true })

  t.is(result.status, undefined)
})

test('`keepLateResponse` keeps the response of a `load` in time', async t => {
  const url = await lateLoadServer(t, {
    '/': html('<html><body><h1>fast</h1></body></html>')
  })

  const result = await navigate(t, url, { keepLateResponse: true })

  t.is(result.status, 200)
  t.is(result.heading, 'fast')
})

test('`keepLateResponse` returns no response for a document being rewritten', async t => {
  const url = await lateLoadServer(t, {
    '/': html(`<html><body><h1>first</h1><script>
      addEventListener('DOMContentLoaded', () => setTimeout(() => {
        document.open()
        document.write('<h1>rewritten</h1>')
      }))
    </script><img src="/never-loads.png"></body></html>`)
  })

  const result = await navigate(t, url, { keepLateResponse: true })

  t.is(result.heading, 'rewritten')
  t.is(result.status, undefined)
})
