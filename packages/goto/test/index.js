'use strict'

const { runServer, getBrowserContext, getBrowserWSEndpoint } = require('@browserless/test')
const puppeteer = require('puppeteer')
const { default: test } = require('ava')

const HOST_PLATFORM = require('./fixtures/host-platform')

const assetsServer = t =>
  runServer(t, ({ req, res }) => {
    if (req.url === '/jquery.js') {
      res.setHeader('content-type', 'application/javascript')
      return res.end("window.jQuery = { fn: { jquery: '3.5.0' } }")
    }
    if (req.url === '/style.css') {
      res.setHeader('content-type', 'text/css')
      return res.end('body { font-family: "Helvetica Neue", Helvetica, Arial, sans-serif }')
    }
    res.setHeader('content-type', 'text/html')
    res.end('<html><body><h1>assets</h1></body></html>')
  })

test('setup `scripts`', async t => {
  const browserless = await getBrowserContext(t)
  const url = await assetsServer(t)

  const getVersion = browserless.evaluate(async page => page.evaluate('jQuery.fn.jquery'))

  const version = await getVersion(url, {
    scripts: [new URL('/jquery.js', url).href]
  })

  t.is(version, '3.5.0')
})

test('setup `modules`', async t => {
  const browserless = await getBrowserContext(t)
  const url = await assetsServer(t)

  const getVersion = browserless.evaluate(async page => page.evaluate('jQuery.fn.jquery'))

  const version = await getVersion(url, {
    modules: [new URL('/jquery.js', url).href]
  })

  t.is(version, '3.5.0')
})

test('setup `styles`', async t => {
  const browserless = await getBrowserContext(t)
  const url = await assetsServer(t)

  const getStyle = browserless.evaluate(async page =>
    page.evaluate('window.getComputedStyle(document.body).fontFamily')
  )

  const style = await getStyle(url, {
    styles: [new URL('/style.css', url).href]
  })

  t.is(style, '"Helvetica Neue", Helvetica, Arial, sans-serif')
})

const readHints = page =>
  page.evaluate(async () => ({
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    brands: navigator.userAgentData.brands,
    hints: await navigator.userAgentData.getHighEntropyValues([
      'platform',
      'platformVersion',
      'fullVersionList'
    ])
  }))

const hintsServer = (t, requests = []) =>
  runServer(t, ({ req, res }) => {
    requests.push(req.headers)
    res.setHeader('content-type', 'text/html')
    res.end('<html><body><h1>ok</h1></body></html>')
  })

test('Chrome user agent sends matching client hints', async t => {
  const browserless = await getBrowserContext(t)
  const requests = []
  const url = await hintsServer(t, requests)

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, { url, waitUntil: 'load', adblock: false })
    return readHints(page)
  })

  const state = await run()
  const major = state.userAgent.match(/Chrome\/(\d+)/)[1]

  t.true(requests[0]['sec-ch-ua'].includes(`"Google Chrome";v="${major}"`))
  t.true(state.brands.some(({ brand, version }) => brand === 'Google Chrome' && version === major))
  t.is(state.hints.platform, HOST_PLATFORM.clientHint)
  t.is(state.platform, HOST_PLATFORM.navigator)
})

test('Windows and Linux user agents send matching client hints', async t => {
  const browserless = await getBrowserContext(t)
  const requests = []
  const url = await hintsServer(t, requests)
  const userAgents = {
    Windows:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36',
    Linux:
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36'
  }

  const run = browserless.withPage((page, goto) => async () => {
    const states = {}
    for (const [name, userAgent] of Object.entries(userAgents)) {
      requests.length = 0
      await goto(page, {
        url,
        headers: { 'user-agent': userAgent },
        waitUntil: 'load',
        adblock: false
      })
      const headers = requests.find(request => request['sec-fetch-dest'] === 'document')
      states[name] = { headers, ...(await readHints(page)) }
    }
    return states
  })

  const { Windows, Linux } = await run()
  t.is(Windows.headers['sec-ch-ua-platform'], '"Windows"')
  t.is(Windows.platform, 'Win32')
  t.is(Windows.hints.platform, 'Windows')
  t.is(Linux.headers['sec-ch-ua-platform'], '"Linux"')
  t.is(Linux.platform, 'Linux x86_64')
  t.is(Linux.hints.platform, 'Linux')
  t.is(Linux.hints.platformVersion, '')
})

test('an iPhone device reports the platform of an iPhone and no client hints', async t => {
  const browserless = await getBrowserContext(t)
  const requests = []
  const url = await hintsServer(t, requests)
  const read = browserless.withPage((page, goto) => async () => {
    await goto(page, { url, device: 'iPhone 13', waitUntil: 'load', adblock: false })
    return page.evaluate(() => [navigator.platform, navigator.userAgentData?.platform])
  })

  const [platform, hint] = await read()
  t.is(platform, 'iPhone')
  t.falsy(hint)
  t.is(requests[0]['sec-ch-ua'], undefined)
})

test('Android Chrome device reports mobile client hints', async t => {
  const browserless = await getBrowserContext(t)
  const url = await hintsServer(t)

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, { url, device: 'Galaxy S8', waitUntil: 'load', adblock: false })
    return readHints(page)
  })

  const state = await run()
  t.true(state.brands.some(({ brand }) => brand === 'Google Chrome'))
  t.is(state.hints.platform, 'Android')
  t.is(state.platform, 'Linux armv8l')
})

test('non Chrome user agents get no fabricated client hints', async t => {
  const browserless = await getBrowserContext(t)
  const requests = []
  const url = await hintsServer(t, requests)

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, { url, device: 'iPhone 15', waitUntil: 'load', adblock: false })
    const iphone = await readHints(page)
    await goto(page, {
      url,
      headers: { 'user-agent': 'googlebot' },
      waitUntil: 'load',
      adblock: false
    })
    const googlebot = await readHints(page)
    return [iphone, googlebot]
  })

  for (const state of await run()) t.deepEqual(state.brands, [])
  t.false(requests.some(headers => (headers['sec-ch-ua'] || '').includes('Google Chrome')))
})

test('handle page disconnections', async t => {
  t.plan(2)
  const browserless = await getBrowserContext(t, { retry: 0 })
  const onPageRequest = () => {}
  const intercept = browserless.withPage((page, goto) => async url => {
    await page.close()

    const result = await goto(page, {
      url,
      onPageRequest,
      abortTypes: ['image', 'stylesheet', 'font']
    })

    t.deepEqual(Object.keys(result), ['response', 'device', 'error'])
    t.truthy(result.error)
  })

  await intercept('chrome://version')
})

test('waitUntil auto waits for delayed content', async t => {
  const browserless = await getBrowserContext(t)
  const url = await runServer(t, ({ req, res }) => {
    if (req.url === '/data.json') {
      return setTimeout(() => {
        res.setHeader('content-type', 'application/json')
        res.end(JSON.stringify({ loaded: true }))
      }, 300)
    }
    res.setHeader('content-type', 'text/html')
    res.end(`<html><body>
      <div id="result">waiting</div>
      <script>
        fetch('/data.json').then(r => r.json()).then(d => {
          document.getElementById('result').textContent = d.loaded ? 'done' : 'fail'
        })
      </script>
    </body></html>`)
  })

  const getText = browserless.evaluate(async (page, response) =>
    page.evaluate(() => document.getElementById('result').textContent)
  )

  const text = await getText(url, { waitUntil: 'auto' })
  t.is(text, 'done')
})

test('waitUntil auto does not pollute browser history', async t => {
  const browserless = await getBrowserContext(t)
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end('<html><body><h1>ok</h1></body></html>')
  })

  const getHistoryLengths = browserless.withPage((page, goto) => async () => {
    await goto(page, { url, waitUntil: 'load', adblock: false })
    const withoutAuto = await page.evaluate(() => window.history.length)

    await goto(page, { url, waitUntil: 'auto', adblock: false })
    const withAuto = await page.evaluate(() => window.history.length)

    return { withoutAuto, withAuto }
  })

  const { withoutAuto, withAuto } = await getHistoryLengths()
  t.is(withAuto, withoutAuto)
})

test('`click` reaches a control inside a shadow root with a slotted label', async t => {
  const browserless = await getBrowserContext(t)
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(`<x-button>Sign in</x-button><script>
      customElements.define('x-button', class extends HTMLElement {
        constructor () {
          super()
          this.attachShadow({ mode: 'open' }).innerHTML =
            '<button onclick="window.__clicked = true"><slot></slot></button>'
        }
      })
    </script>`)
  })

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, { url, click: 'x-button >>> button', adblock: false })
    return page.evaluate(() => window.__clicked === true)
  })

  t.true(await run())
})

test('handle page.goto hanging', async t => {
  const browserless = await getBrowserContext(t)

  const url = await runServer(t, () => new Promise(() => {}))
  const html = await browserless.html(url, {
    timeout: 5000,
    animations: true
  })

  t.true(html.includes('<body></body>'))
})

test('goto timeout resolves response as undefined (not a settlement object)', async t => {
  const browserless = await getBrowserContext(t)
  const url = await runServer(t, () => {
    return new Promise(() => {})
  })

  const run = browserless.withPage((page, goto) => async () => {
    const { response } = await goto(page, { url, timeout: 1500, adblock: false })
    return response
  })

  const response = await run()
  t.falsy(response)
})

test('abortTypes keeps behavior with duplicated resource types', async t => {
  const browserless = await getBrowserContext(t)
  let imageRequests = 0
  const url = await runServer(t, ({ req, res }) => {
    if (req.url === '/asset.png') imageRequests += 1
    res.setHeader('content-type', 'text/html')
    res.end('<html><body><img src="/asset.png"><h1>ok</h1></body></html>')
  })

  await browserless.withPage((page, goto) => async () => {
    await goto(page, { url, abortTypes: ['image', 'image', 'font'] })
  })()

  t.is(imageRequests, 0)
})

test('abortTypes is scoped per goto call on the same page', async t => {
  const browserless = await getBrowserContext(t)
  const imageData =
    'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEUlEQVR4AWP8DwQMQMDEAAUAPfgEADYYS7QAAAAASUVORK5CYII='
  let imageRequests = 0

  const url = await runServer(t, ({ req, res }) => {
    if (req.url === '/asset.png') imageRequests += 1

    if (req.url === '/') {
      res.setHeader('content-type', 'text/html')
      return res.end('<html><body><img src="/asset.png"/><h1>ok</h1></body></html>')
    }

    if (req.url === '/asset.png') {
      res.setHeader('content-type', 'image/png')
      return res.end(Buffer.from(imageData, 'base64'))
    }

    res.statusCode = 204
    return res.end()
  })

  const run = browserless.withPage((page, goto) => async () => {
    const listenersBefore = page.listenerCount('request')

    await goto(page, {
      url,
      waitUntil: 'load',
      abortTypes: ['image'],
      adblock: false,
      timeout: 2000
    })

    const listenersAfterFirst = page.listenerCount('request')
    const afterFirst = imageRequests

    await goto(page, { url, waitUntil: 'load', adblock: false, timeout: 2000 })
    const afterSecond = imageRequests

    await goto(page, {
      url,
      waitUntil: 'load',
      abortTypes: ['image'],
      adblock: false,
      timeout: 2000
    })

    const listenersAfterThird = page.listenerCount('request')
    const afterThird = imageRequests

    return {
      listenersBefore,
      listenersAfterFirst,
      listenersAfterThird,
      afterFirst,
      afterSecond,
      afterThird
    }
  })

  const {
    listenersBefore,
    listenersAfterFirst,
    listenersAfterThird,
    afterFirst,
    afterSecond,
    afterThird
  } = await run()

  t.is(afterFirst, 0)
  t.true(afterSecond > afterFirst)
  t.is(afterThird, afterSecond)
  t.is(listenersAfterFirst, listenersBefore)
  t.is(listenersAfterThird, listenersBefore)
})

const PIXEL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEUlEQVR4AWP8DwQMQMDEAAUAPfgEADYYS7QAAAAASUVORK5CYII=',
  'base64'
)

const pagesServer = (t, onImage = () => {}) =>
  runServer(t, ({ req, res }) => {
    if (req.url === '/pixel.png') {
      onImage()
      res.setHeader('content-type', 'image/png')
      return res.end(PIXEL_PNG)
    }
    res.setHeader('content-type', 'text/html')
    res.end('<html><body><img src="/pixel.png"/><h1>ok</h1></body></html>')
  })

const abortTypesAfterSetupThrows = test.macro(async (t, rejectedGoto) => {
  const browserless = await getBrowserContext(t)
  let imageRequests = 0
  const url = await pagesServer(t, () => (imageRequests += 1))

  const run = browserless.withPage((page, goto) => async () => {
    const setupError = await goto(page, {
      ...rejectedGoto(url),
      abortTypes: ['image'],
      adblock: false
    }).then(
      () => undefined,
      error => error
    )
    const interception = new Map()
    page.on('request', req => interception.set(req.url(), req.interceptResolutionState().action))
    imageRequests = 0
    await goto(page, { url, waitUntil: 'load', adblock: false })
    return {
      setupError: setupError?.message,
      imagesLoaded: imageRequests,
      documentInterception: interception.get(url)
    }
  })

  const { setupError, imagesLoaded, documentInterception } = await run()
  t.truthy(setupError)
  t.is(imagesLoaded, 1)
  t.is(documentInterception, 'disabled')
})

test(
  'a goto with null headers stops aborting and intercepting after it rejects',
  abortTypesAfterSetupThrows,
  url => ({ url, headers: null })
)

test(
  'a goto whose cookie header has no url to parse against stops aborting and intercepting after it rejects',
  abortTypesAfterSetupThrows,
  () => ({ html: '<p>no url</p>', headers: { cookie: 'session=1' } })
)

test(
  'a goto with an unparseable cookie header stops aborting and intercepting after it rejects',
  abortTypesAfterSetupThrows,
  url => ({ url, headers: { cookie: '=;;' } })
)

test('abortTypes turns off request interception the caller enabled', async t => {
  const browserless = await getBrowserContext(t)
  const url = await pagesServer(t)
  const nextUrl = new URL('/next', url).href

  const run = browserless.withPage((page, goto) => async () => {
    await page.setRequestInterception(true)
    const outcomes = new Map()
    page.on('request', req =>
      req.continue().then(
        () => outcomes.set(req.url(), 'continued'),
        error => outcomes.set(req.url(), error.message)
      )
    )

    await goto(page, { url, waitUntil: 'load', abortTypes: ['image'], adblock: false })
    await page.goto(nextUrl, { waitUntil: 'load' })
    return outcomes.get(nextUrl)
  })

  t.is(await run(), 'Request Interception is not enabled!')
})

const continueUnlessHandled = req => {
  if (req.isInterceptResolutionHandled()) return
  return req.continue(
    req.continueRequestOverrides(),
    puppeteer.DEFAULT_INTERCEPT_RESOLUTION_PRIORITY
  )
}

const gotoWithAbortTypes = async (t, onPageRequest) => {
  const browserless = await getBrowserContext(t)
  let imageRequests = 0
  const url = await pagesServer(t, () => (imageRequests += 1))
  const nextUrl = new URL('/next', url).href

  const run = browserless.withPage((page, goto) => async () => {
    const routed = []
    const routeRequest = req => {
      routed.push(req.url())
      return onPageRequest(req)
    }

    await goto(page, {
      url,
      waitUntil: 'load',
      abortTypes: ['image'],
      adblock: false,
      onPageRequest: routeRequest
    })
    const imagesFromServer = imageRequests
    const documentType = await page.evaluate(() => document.contentType)
    const imageWidth = await page.$eval('img', img => img.naturalWidth)
    const response = await page.goto(nextUrl, { waitUntil: 'load' })
    return {
      documentType,
      imagesFromServer,
      imageWidth,
      routedNext: routed.includes(nextUrl),
      status: response.status()
    }
  })

  return run()
}

test('onPageRequest keeps routing requests after an abortTypes navigation', async t => {
  t.deepEqual(await gotoWithAbortTypes(t, continueUnlessHandled), {
    documentType: 'text/html',
    imagesFromServer: 0,
    imageWidth: 0,
    routedNext: true,
    status: 200
  })
})

test('onPageRequest that continues without a priority resolves requests before abortTypes', async t => {
  t.deepEqual(await gotoWithAbortTypes(t, req => req.continue()), {
    documentType: 'text/html',
    imagesFromServer: 1,
    imageWidth: 2,
    routedNext: true,
    status: 200
  })
})

test('onPageRequest that responds without a priority resolves requests before abortTypes', async t => {
  const respondWithImage = req =>
    req.resourceType() === 'image'
      ? req.respond({ status: 200, contentType: 'image/png', body: PIXEL_PNG })
      : req.continue()

  t.deepEqual(await gotoWithAbortTypes(t, respondWithImage), {
    documentType: 'text/html',
    imagesFromServer: 0,
    imageWidth: 2,
    routedNext: true,
    status: 200
  })
})

const AD_SCRIPT_URL = 'https://securepubads.g.doubleclick.net/tag/js/gpt.js'
const AD_IMAGE_URL = 'https://securepubads.g.doubleclick.net/pagead/img.gif'

test('onPageRequest from the README skips requests adblock already resolved', async t => {
  const browserless = await getBrowserContext(t)
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(`<html><body><script src="${AD_SCRIPT_URL}"></script><h1>ok</h1></body></html>`)
  })

  const run = browserless.withPage((page, goto) => async () => {
    const outcomes = []
    const recordOutcome = req => {
      const resolution = Promise.resolve(continueUnlessHandled(req))
      outcomes.push(
        resolution.then(
          () => ({ url: req.url(), error: null }),
          error => ({ url: req.url(), error: error.message })
        )
      )
      return resolution.catch(() => {})
    }

    await goto(page, { url: new URL('/first', url).href })
    await goto(page, {
      url: new URL('/second', url).href,
      waitUntil: 'load',
      onPageRequest: recordOutcome
    })
    const settled = await Promise.all(outcomes)
    return {
      routedAdScript: settled.some(({ url }) => url === AD_SCRIPT_URL),
      errors: settled.filter(({ error }) => error).map(({ error }) => error)
    }
  })

  t.deepEqual(await run(), { routedAdScript: true, errors: [] })
})

const createPreloadedRoute = async (t, { crossOrigin = '' } = {}) => {
  const requests = []

  const stylesheetOrigin = await runServer(t, ({ req, res }) => {
    requests.push(req.url)
    res.setHeader('access-control-allow-origin', '*')
    res.setHeader('content-type', 'text/css')
    res.end('h1 { color: red }')
  })

  const stylesheetUrl = new URL('/route.css', stylesheetOrigin).href
  const crossOriginLine =
    crossOrigin === false ? '' : `link.crossOrigin = ${JSON.stringify(crossOrigin)}`

  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(`<html><body><div id="root"></div><script>
      const render = html => { document.getElementById('root').innerHTML = html }
      const link = document.createElement('link')
      link.rel = 'stylesheet'
      ${crossOriginLine}
      link.href = '${stylesheetUrl}'
      link.addEventListener('load', () => render('<h1>route</h1>'))
      link.addEventListener('error', () => render('<h1>error boundary</h1>'))
      document.head.appendChild(link)
    </script></body></html>`)
  })

  return { url, requests }
}

const getHeading = async (t, url, opts) => {
  const browserless = await getBrowserContext(t)
  const run = browserless.evaluate(async page => {
    await page.waitForSelector('h1')
    return page.$eval('h1', el => el.textContent)
  })
  return run(url, { abortTypes: ['image', 'stylesheet', 'font'], ...opts })
}

for (const adblock of [true, false]) {
  test(`stubStylesheets loads an aborted stylesheet as empty (adblock: ${adblock})`, async t => {
    const { url, requests } = await createPreloadedRoute(t)
    t.is(await getHeading(t, url, { adblock, stubStylesheets: true }), 'route')
    t.deepEqual(requests, [])
  })
}

test('stubStylesheets loads a cross-origin stylesheet requested with credentials', async t => {
  const { url, requests } = await createPreloadedRoute(t, { crossOrigin: 'use-credentials' })
  t.is(await getHeading(t, url, { adblock: false, stubStylesheets: true }), 'route')
  t.deepEqual(requests, [])
})

test('stubStylesheets is disabled by default', async t => {
  const { url, requests } = await createPreloadedRoute(t)
  t.is(await getHeading(t, url, { adblock: false }), 'error boundary')
  t.deepEqual(requests, [])
})

test('stubStylesheets only applies to stylesheets in `abortTypes`', async t => {
  const { url, requests } = await createPreloadedRoute(t)
  const opts = { adblock: false, abortTypes: ['image'], stubStylesheets: true }
  t.is(await getHeading(t, url, opts), 'route')
  t.deepEqual(requests, ['/route.css'])
})

test('stubStylesheets answers a no-cors stylesheet with an empty text/css response', async t => {
  const browserless = await getBrowserContext(t)
  const { url, requests } = await createPreloadedRoute(t, { crossOrigin: false })
  const run = browserless.withPage((page, goto) => async () => {
    let stylesheet
    page.on('response', response => {
      if (response.request().resourceType() === 'stylesheet') stylesheet = response
    })
    await goto(page, {
      url,
      adblock: false,
      abortTypes: ['image', 'stylesheet', 'font'],
      stubStylesheets: true,
      waitUntil: 'load'
    })
    return {
      text: await page.$eval('h1', el => el.textContent),
      origin: stylesheet.request().headers().origin || null,
      status: stylesheet.status(),
      headers: stylesheet.headers(),
      body: await stylesheet.text()
    }
  })
  const result = await run()
  t.is(result.text, 'route')
  t.deepEqual(requests, [])
  t.is(result.origin, null)
  t.is(result.status, 200)
  t.is(result.headers['access-control-allow-origin'], '*')
  t.falsy(result.headers['access-control-allow-credentials'])
  t.is(result.headers['content-type'], 'text/css')
  t.is(result.body, '')
})

test('stubStylesheets never overrides a request `onPageRequest` aborts', async t => {
  const { url, requests } = await createPreloadedRoute(t)
  const onPageRequest = req =>
    req.resourceType() === 'stylesheet' ? req.abort('failed', 0) : req.continue({}, 0)
  const heading = await getHeading(t, url, {
    adblock: false,
    onPageRequest,
    stubStylesheets: true
  })
  t.is(heading, 'error boundary')
  t.deepEqual(requests, [])
})

const TRANSPARENT_GIF = Buffer.from(
  'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'base64'
)

const createTexturedScene = async (t, { crossOrigin = 'anonymous' } = {}) => {
  const requests = []

  const imageOrigin = await runServer(t, ({ req, res }) => {
    requests.push(req.url)
    res.setHeader('access-control-allow-origin', '*')
    res.setHeader('content-type', 'image/gif')
    res.end(TRANSPARENT_GIF)
  })

  const imageUrl = new URL('/texture.gif', imageOrigin).href
  const crossOriginLine =
    crossOrigin === false ? '' : `texture.crossOrigin = ${JSON.stringify(crossOrigin)}`

  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(`<html><body><div id="root"><h1>scene</h1></div><script>
      const root = document.getElementById('root')
      const texture = new window.Image()
      ${crossOriginLine}
      texture.addEventListener('load', () => { root.dataset.texture = 'load' })
      texture.addEventListener('error', () => {
        root.innerHTML = ''
        root.dataset.texture = 'error'
      })
      texture.src = '${imageUrl}'
    </script></body></html>`)
  })

  return { url, imageUrl, requests }
}

const getScene = async (t, url, opts) => {
  const browserless = await getBrowserContext(t)
  const run = browserless.evaluate(async page => {
    await page.waitForSelector('#root[data-texture]')
    return page.$eval('#root', el => el.textContent)
  })
  return run(url, { abortTypes: ['image', 'stylesheet', 'font'], ...opts })
}

for (const adblock of [true, false]) {
  test(`stubImages keeps a page that empties itself on an image error (adblock: ${adblock})`, async t => {
    const { url, requests } = await createTexturedScene(t)
    t.is(await getScene(t, url, { adblock, stubImages: true }), 'scene')
    t.deepEqual(requests, [])
  })
}

test('stubImages is disabled by default', async t => {
  const { url, requests } = await createTexturedScene(t)
  t.is(await getScene(t, url, { adblock: false }), '')
  t.deepEqual(requests, [])
})

test('stubImages only applies to images in `abortTypes`', async t => {
  const { url, requests } = await createTexturedScene(t)
  const opts = { adblock: false, abortTypes: ['stylesheet'], stubImages: true }
  t.is(await getScene(t, url, opts), 'scene')
  t.deepEqual(requests, ['/texture.gif'])
})

test('stubImages still aborts other resource types', async t => {
  const browserless = await getBrowserContext(t)
  const requests = []
  const url = await runServer(t, ({ req, res }) => {
    if (req.url !== '/') {
      if (req.url !== '/favicon.ico') requests.push(req.url)
      return res.end()
    }
    res.setHeader('content-type', 'text/html')
    res.end(`<html><body><script>
      const settle = load => load.then(() => 'load', () => 'error')
      const element = (tag, attributes) =>
        settle(new Promise((resolve, reject) => {
          const el = Object.assign(document.createElement(tag), attributes)
          el.onload = el.onloadeddata = resolve
          el.onerror = reject
          document.body.appendChild(el)
        }))
      Promise.all([
        element('link', { rel: 'stylesheet', href: '/style.css' }),
        element('script', { src: '/script.js' }),
        element('video', { src: '/video.mp4', preload: 'auto' }),
        settle(new window.FontFace('probe', 'url(/font.woff2)').load()),
        settle(window.fetch('/data.json'))
      ]).then(outcomes => { document.body.dataset.outcomes = outcomes.join(' ') })
    </script></body></html>`)
  })
  const run = browserless.evaluate(async page => {
    await page.waitForSelector('body[data-outcomes]')
    return page.$eval('body', el => el.dataset.outcomes)
  })
  const abortTypes = ['image', 'stylesheet', 'script', 'media', 'font', 'fetch']
  const outcomes = await run(url, { adblock: false, abortTypes, stubImages: true })
  t.is(outcomes, 'error error error error error')
  t.deepEqual(requests, [])
})

test('stubImages never overrides a request `onPageRequest` aborts', async t => {
  const { url, requests } = await createTexturedScene(t)
  const onPageRequest = req =>
    req.resourceType() === 'image' ? req.abort('failed', 0) : req.continue({}, 0)
  t.is(await getScene(t, url, { adblock: false, onPageRequest, stubImages: true }), '')
  t.deepEqual(requests, [])
})

test('stubImages does not stub an image adblock blocks', async t => {
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(`<html><body><div id="root"></div><script>
      const root = document.getElementById('root')
      const pixel = new window.Image()
      pixel.addEventListener('load', () => { root.textContent = 'load'; root.dataset.texture = 'load' })
      pixel.addEventListener('error', () => { root.textContent = 'error'; root.dataset.texture = 'error' })
      pixel.src = '${AD_IMAGE_URL}'
    </script></body></html>`)
  })
  t.is(await getScene(t, url, { adblock: true, stubImages: true }), 'error')
})

test('stubImages loads a cross-origin image requested with credentials', async t => {
  const { url, requests } = await createTexturedScene(t, { crossOrigin: 'use-credentials' })
  t.is(await getScene(t, url, { adblock: false, stubImages: true }), 'scene')
  t.deepEqual(requests, [])
})

for (const { headers, scene } of [
  { headers: { 'access-control-allow-origin': '*' }, scene: 'scene' },
  { headers: {}, scene: '' }
]) {
  test(`an image stub loads a CORS image only with CORS headers: ${JSON.stringify(
    headers
  )}`, async t => {
    const { url, requests } = await createTexturedScene(t)
    const onPageRequest = req =>
      req.resourceType() === 'image'
        ? req.respond({ status: 200, contentType: 'image/gif', headers, body: TRANSPARENT_GIF }, 0)
        : req.continue({}, 0)
    const opts = { adblock: false, abortTypes: [], onPageRequest }
    t.is(await getScene(t, url, opts), scene)
    t.deepEqual(requests, [])
  })
}

test('stubImages answers a no-cors image with a transparent 1x1 GIF', async t => {
  const browserless = await getBrowserContext(t)
  const { url, imageUrl, requests } = await createTexturedScene(t, { crossOrigin: false })
  const run = browserless.withPage((page, goto) => async () => {
    let image
    page.on('response', response => {
      if (response.url() === imageUrl) image = response
    })
    await goto(page, {
      url,
      adblock: false,
      abortTypes: ['image'],
      stubImages: true,
      waitUntil: 'load'
    })
    const body = await image.buffer()
    return {
      headers: image.headers(),
      bytes: body.length,
      pixel: await page.evaluate(async src => {
        const img = new window.Image()
        img.src = src
        await img.decode()
        const canvas = document.createElement('canvas')
        const context = canvas.getContext('2d')
        context.drawImage(img, 0, 0)
        return {
          width: img.naturalWidth,
          height: img.naturalHeight,
          alpha: context.getImageData(0, 0, 1, 1).data[3]
        }
      }, `data:image/gif;base64,${Buffer.from(body).toString('base64')}`)
    }
  })
  const result = await run()
  t.deepEqual(requests, [])
  t.is(result.headers['access-control-allow-origin'], '*')
  t.is(result.headers['content-type'], 'image/gif')
  t.is(result.bytes, 42)
  t.deepEqual(result.pixel, { width: 1, height: 1, alpha: 0 })
})

const htmlServer = t =>
  runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end('<html><body><h1>ok</h1></body></html>')
  })

const recordDocumentsInto = urls => req => {
  if (req.resourceType() === 'document') urls.push(req.url())
  return req.continue(req.continueRequestOverrides(), 0)
}

const plainGotoStatus = (goto, page, url) =>
  goto(page, { url, adblock: false, timeout: 5000 }).then(({ response }) => response?.status())

const failInterceptionSetup = page => {
  page.setRequestInterception = () => Promise.reject(new Error('interception setup failed'))
  return () => delete page.setRequestInterception
}

test('`onPageRequest` runs once per request when a page navigates again', async t => {
  const browserless = await getBrowserContext(t)
  const url = await htmlServer(t)

  const documentUrls = []
  const onPageRequest = recordDocumentsInto(documentUrls)

  const navigateTwice = browserless.withPage((page, goto) => async () => {
    const first = new URL('/first', url).href
    const second = new URL('/second', url).href
    await goto(page, { url: first, adblock: false, onPageRequest })
    await goto(page, { url: second, adblock: false, onPageRequest })
    return { first, second }
  })

  const { first, second } = await navigateTwice()

  t.deepEqual(documentUrls, [first, second])
})

test('a later `onPageRequest` replaces the earlier one on the same page', async t => {
  const browserless = await getBrowserContext(t)
  const url = await htmlServer(t)

  const urlsSeenBy = { earlier: [], later: [] }
  const navigate = browserless.withPage((page, goto) => async () => {
    const first = new URL('/first', url).href
    const second = new URL('/second', url).href
    const third = new URL('/third', url).href
    await goto(page, {
      url: first,
      adblock: false,
      onPageRequest: recordDocumentsInto(urlsSeenBy.earlier)
    })
    await goto(page, {
      url: second,
      adblock: false,
      onPageRequest: recordDocumentsInto(urlsSeenBy.later)
    })
    const { response } = await goto(page, { url: third, adblock: false })
    return { first, second, third, status: response.status() }
  })

  const { first, second, third, status } = await navigate()

  t.deepEqual(urlsSeenBy.earlier, [first])
  t.deepEqual(urlsSeenBy.later, [second, third])
  t.is(status, 200)
})

test('`onPageRequest` keeps its place before request listeners added after the first goto', async t => {
  const browserless = await getBrowserContext(t)
  const url = await htmlServer(t)

  const listenerOrder = []
  const onPageRequest = req => {
    if (req.resourceType() === 'document') listenerOrder.push('onPageRequest')
    return req.continue(req.continueRequestOverrides(), 0)
  }

  const navigate = browserless.withPage((page, goto) => async () => {
    await goto(page, { url: new URL('/first', url).href, adblock: false, onPageRequest })
    page.on('request', req => {
      if (req.resourceType() === 'document') listenerOrder.push('later listener')
    })
    listenerOrder.length = 0
    await goto(page, { url: new URL('/second', url).href, adblock: false, onPageRequest })
  })

  await navigate()

  t.deepEqual(listenerOrder, ['onPageRequest', 'later listener'])
})

test('a later goto whose interception setup fails keeps routing requests to `onPageRequest`', async t => {
  const browserless = await getBrowserContext(t)
  const url = await htmlServer(t)
  const documentUrls = []
  const onPageRequest = recordDocumentsInto(documentUrls)

  const navigate = browserless.withPage((page, goto) => async () => {
    const first = new URL('/first', url).href
    const second = new URL('/second', url).href
    await goto(page, { url: first, adblock: false, onPageRequest })
    const restoreInterceptionSetup = failInterceptionSetup(page)
    const { response } = await goto(page, {
      url: second,
      adblock: false,
      onPageRequest,
      timeout: 5000
    })
    restoreInterceptionSetup()
    return { first, second, status: response?.status() }
  })

  const { first, second, status } = await navigate()

  t.deepEqual(documentUrls, [first, second])
  t.is(status, 200)
})

test('a goto after a failed interception setup routes requests to `onPageRequest` again', async t => {
  const browserless = await getBrowserContext(t)
  const url = await htmlServer(t)
  const documentUrls = []
  const onPageRequest = recordDocumentsInto(documentUrls)

  const navigate = browserless.withPage((page, goto) => async () => {
    const first = new URL('/first', url).href
    const second = new URL('/second', url).href
    const restoreInterceptionSetup = failInterceptionSetup(page)
    await goto(page, { url: first, adblock: false, onPageRequest })
    restoreInterceptionSetup()
    const { response } = await goto(page, {
      url: second,
      adblock: false,
      onPageRequest,
      timeout: 5000
    })
    return { second, status: response?.status() }
  })

  const { second, status } = await navigate()

  t.deepEqual(documentUrls, [second])
  t.is(status, 200)
})

const delay = ms => new Promise(resolve => setTimeout(resolve, ms))

const overlappingGotoKeepsLaterRoute = test.macro(
  async (t, { failEarlierAfter, enableLaterAfter }) => {
    const browserless = await getBrowserContext(t)
    const url = await htmlServer(t)
    const urlsSeenBy = { earlier: [], later: [] }

    const navigate = browserless.withPage((page, goto) => async () => {
      const setRequestInterception = page.setRequestInterception.bind(page)
      let setups = 0
      page.setRequestInterception = async enabled => {
        if (++setups === 1) {
          await delay(failEarlierAfter)
          throw new Error('Fetch.enable failed')
        }
        await delay(enableLaterAfter)
        return setRequestInterception(enabled)
      }

      await Promise.allSettled([
        goto(page, {
          url: new URL('/first', url).href,
          adblock: false,
          onPageRequest: recordDocumentsInto(urlsSeenBy.earlier)
        }),
        goto(page, {
          url: new URL('/second', url).href,
          adblock: false,
          onPageRequest: recordDocumentsInto(urlsSeenBy.later)
        })
      ])
      delete page.setRequestInterception

      const third = new URL('/third', url).href
      return { third, status: await plainGotoStatus(goto, page, third) }
    })

    const { third, status } = await navigate()

    t.is(urlsSeenBy.later.at(-1), third)
    t.is(status, 200)
  }
)

test(
  'a failed setup of an overlapping goto keeps the route a later goto already set up',
  overlappingGotoKeepsLaterRoute,
  { failEarlierAfter: 300, enableLaterAfter: 0 }
)

test(
  'a failed setup of an overlapping goto keeps the route a later goto is still setting up',
  overlappingGotoKeepsLaterRoute,
  { failEarlierAfter: 0, enableLaterAfter: 300 }
)

test('an abortTypes goto keeps interception on for an `onPageRequest` set by an earlier goto', async t => {
  const browserless = await getBrowserContext(t)
  const url = await htmlServer(t)
  const documentUrls = []
  const onPageRequest = recordDocumentsInto(documentUrls)

  const navigate = browserless.withPage((page, goto) => async () => {
    const first = new URL('/first', url).href
    const third = new URL('/third', url).href
    await goto(page, { url: first, adblock: false, onPageRequest })
    await goto(page, { url: new URL('/second', url).href, adblock: false, abortTypes: ['image'] })
    const { response } = await goto(page, { url: third, adblock: false, timeout: 5000 })
    return { first, third, status: response?.status() }
  })

  const { first, third, status } = await navigate()

  t.is(documentUrls[0], first)
  t.is(documentUrls.at(-1), third)
  t.is(status, 200)
})

test('an abortTypes goto still aborts while a route from a failed earlier goto continues requests', async t => {
  const browserless = await getBrowserContext(t)
  let imageRequests = 0
  const url = await runServer(t, ({ req, res }) => {
    if (req.url === '/asset.png') {
      imageRequests += 1
      res.setHeader('content-type', 'image/png')
      return res.end(Buffer.alloc(0))
    }
    res.setHeader('content-type', 'text/html')
    res.end('<html><body><img src="/asset.png"/><h1>ok</h1></body></html>')
  })
  const documentUrls = []

  const navigate = browserless.withPage((page, goto) => async () => {
    const restoreInterceptionSetup = failInterceptionSetup(page)
    await goto(page, {
      url: new URL('/first', url).href,
      adblock: false,
      onPageRequest: recordDocumentsInto(documentUrls)
    })
    restoreInterceptionSetup()
    const imageRequestsBefore = imageRequests
    await goto(page, {
      url: new URL('/second', url).href,
      adblock: false,
      abortTypes: ['image'],
      waitUntil: 'load'
    })
    const imagesDuringAbortTypes = imageRequests - imageRequestsBefore
    const third = new URL('/third', url).href
    return { imagesDuringAbortTypes, third, status: await plainGotoStatus(goto, page, third) }
  })

  const { imagesDuringAbortTypes, third, status } = await navigate()

  t.is(imagesDuringAbortTypes, 0)
  t.is(documentUrls.at(-1), third)
  t.is(status, 200)
})

test('an abortTypes goto keeps interception on for adblock enabled by an earlier goto', async t => {
  const browserless = await getBrowserContext(t)
  const url = await htmlServer(t)

  const navigate = browserless.withPage((page, goto) => async () => {
    await goto(page, { url: new URL('/first', url).href })
    await goto(page, { url: new URL('/second', url).href, adblock: false, abortTypes: ['image'] })
    return plainGotoStatus(goto, page, new URL('/third', url).href)
  })

  t.is(await navigate(), 200)
})

test('an abortTypes goto turns interception off once adblock is disabled', async t => {
  const browserless = await getBrowserContext(t)
  const url = await htmlServer(t)

  const navigate = browserless.withPage((page, goto) => async () => {
    await goto(page, { url: new URL('/first', url).href })
    await page.disableAdblock()
    await goto(page, { url: new URL('/second', url).href, adblock: false, abortTypes: ['image'] })
    return plainGotoStatus(goto, page, new URL('/third', url).href)
  })

  t.is(await navigate(), 200)
})

test('an abortTypes goto turns interception off when adblock is disabled during that goto', async t => {
  const browserless = await getBrowserContext(t)
  const url = await htmlServer(t)

  const navigate = browserless.withPage((page, goto) => async () => {
    await goto(page, { url: new URL('/first', url).href })
    await goto(page, {
      url: new URL('/second', url).href,
      adblock: false,
      abortTypes: ['image'],
      waitUntilAuto: () => page.disableAdblock()
    })
    return plainGotoStatus(goto, page, new URL('/third', url).href)
  })

  t.is(await navigate(), 200)
})

test('an abortTypes goto turns interception off when adblock failed to start on the page', async t => {
  const browserless = await getBrowserContext(t)
  const url = await htmlServer(t)

  const navigate = browserless.withPage((page, goto) => async () => {
    const restoreInterceptionSetup = failInterceptionSetup(page)
    await goto(page, { url: new URL('/first', url).href })
    restoreInterceptionSetup()
    await goto(page, { url: new URL('/second', url).href, adblock: false, abortTypes: ['image'] })
    return plainGotoStatus(goto, page, new URL('/third', url).href)
  })

  t.is(await navigate(), 200)
})

test('a goto without abortTypes leaves interception the caller enabled on', async t => {
  const browserless = await getBrowserContext(t)
  const url = await htmlServer(t)
  const documentUrls = []

  const navigate = browserless.withPage((page, goto) => async () => {
    await page.setRequestInterception(true)
    page.on('request', recordDocumentsInto(documentUrls))
    await goto(page, { url: new URL('/first', url).href, adblock: false })
    return plainGotoStatus(goto, page, new URL('/second', url).href)
  })

  t.is(await navigate(), 200)
  t.is(documentUrls.length, 2)
})

const overlappingAbortTypesKeepBlocking = test.macro(async (t, { afterFailedSetup }) => {
  const browserless = await getBrowserContext(t)
  const firstEnded = Promise.withResolvers()
  const imageRequests = []
  const url = await runServer(t, async ({ req, res }) => {
    if (req.url.startsWith('/pixel.png')) {
      imageRequests.push(req.url)
      res.setHeader('content-type', 'image/png')
      return res.end(PIXEL_PNG)
    }
    if (req.url === '/second') await firstEnded.promise
    res.setHeader('content-type', 'text/html')
    res.end(`<html><body><img src="/pixel.png?from=${req.url}"/></body></html>`)
  })

  const navigate = browserless.withPage((page, goto) => async () => {
    const abortImages = { adblock: false, abortTypes: ['image'], timeout: 5000 }
    if (afterFailedSetup) {
      const restoreInterceptionSetup = failInterceptionSetup(page)
      await goto(page, { url: new URL('/failed', url).href, ...abortImages })
      restoreInterceptionSetup()
      imageRequests.length = 0
    }
    const first = goto(page, { url: new URL('/first', url).href, ...abortImages })
    const second = goto(page, { url: new URL('/second', url).href, ...abortImages })
    await first
    firstEnded.resolve()
    const { response } = await second
    return response?.status()
  })

  t.is(await navigate(), 200)
  t.deepEqual(imageRequests, [])
})

test(
  'an abortTypes goto that ends keeps an overlapping abortTypes goto blocking',
  overlappingAbortTypesKeepBlocking,
  { afterFailedSetup: false }
)

test(
  'an abortTypes goto that ends keeps an overlapping abortTypes goto blocking after a failed setup',
  overlappingAbortTypesKeepBlocking,
  { afterFailedSetup: true }
)

test('a failed abortTypes setup does not keep interception on after an overlapping abortTypes goto', async t => {
  const browserless = await getBrowserContext(t)
  const url = await htmlServer(t)

  const navigate = browserless.withPage((page, goto) => async () => {
    const abortImages = { adblock: false, abortTypes: ['image'], timeout: 5000 }
    const restoreInterceptionSetup = failInterceptionSetup(page)
    const failed = goto(page, {
      url: new URL('/first', url).href,
      waitForTimeout: 3000,
      ...abortImages
    })
    restoreInterceptionSetup()
    await page.waitForFunction(() => window.location.pathname === '/first')
    await goto(page, { url: new URL('/second', url).href, ...abortImages })
    const status = await plainGotoStatus(goto, page, new URL('/third', url).href)
    await failed
    return status
  })

  t.is(await navigate(), 200)
})

test('a failed interception setup detaches the abortTypes listener before navigating', async t => {
  const browserless = await getBrowserContext(t)
  const url = await htmlServer(t)

  const navigate = browserless.withPage((page, goto) => async () => {
    await goto(page, { url, adblock: false })
    const listenerCountsDuringNavigation = []
    const countListeners = () => listenerCountsDuringNavigation.push(page.listenerCount('request'))
    page.on('request', countListeners)
    const listenersBefore = page.listenerCount('request')
    const restoreInterceptionSetup = failInterceptionSetup(page)
    const { response } = await goto(page, { url, adblock: false, abortTypes: ['image'] })
    restoreInterceptionSetup()
    page.off('request', countListeners)
    return { listenersBefore, listenerCountsDuringNavigation, status: response?.status() }
  })

  const { listenersBefore, listenerCountsDuringNavigation, status } = await navigate()

  t.true(listenerCountsDuringNavigation.length > 0)
  t.true(listenerCountsDuringNavigation.every(count => count === listenersBefore))
  t.is(status, 200)
})

test('waits interception setup before starting navigation', async t => {
  const browserless = await getBrowserContext(t)
  const imageData =
    'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEUlEQVR4AWP8DwQMQMDEAAUAPfgEADYYS7QAAAAASUVORK5CYII='
  let imageRequests = 0

  const url = await runServer(t, ({ req, res }) => {
    if (req.url === '/asset.png') imageRequests += 1

    if (req.url === '/') {
      res.setHeader('content-type', 'text/html')
      return res.end('<html><body><img src="/asset.png"/><h1>ok</h1></body></html>')
    }

    if (req.url === '/asset.png') {
      res.setHeader('content-type', 'image/png')
      return res.end(Buffer.from(imageData, 'base64'))
    }

    res.statusCode = 204
    return res.end()
  })

  const run = browserless.withPage((page, goto) => async () => {
    const originalSetRequestInterception = page.setRequestInterception.bind(page)

    page.setRequestInterception = (...args) =>
      new Promise(resolve => setTimeout(resolve, 200)).then(() =>
        originalSetRequestInterception(...args)
      )

    await goto(page, {
      url,
      waitUntil: 'load',
      abortTypes: ['image'],
      adblock: false
    })
  })

  await run()
  t.is(imageRequests, 0)
})

test('does not call stopLoading after successful navigation', async t => {
  const browserless = await getBrowserContext(t)
  const url = await runServer(t, ({ res }) => {
    res.writeHead(200, { 'Content-Type': 'text/html' })
    res.end('<html><body><h1>ok</h1></body></html>')
  })

  const run = browserless.withPage((page, goto) => async () => {
    const client = page._client()
    const originalSend = client.send.bind(client)
    let stopLoadingCalls = 0

    client.send = (...args) => {
      if (args[0] === 'Page.stopLoading') stopLoadingCalls += 1
      return originalSend(...args)
    }

    await goto(page, { url, waitUntil: 'load', timeout: 900, adblock: false })
    await new Promise(resolve => setTimeout(resolve, 700))

    client.send = originalSend
    return stopLoadingCalls
  })

  t.is(await run(), 0)
})

test('supports waitForSelector and waitForFunction in the same navigation', async t => {
  const browserless = await getBrowserContext(t)
  const url = await runServer(t, ({ res }) => {
    res.writeHead(200, { 'Content-Type': 'text/html' })
    res.end(`
      <html>
        <body>
          <script>
            setTimeout(() => {
              const el = document.createElement('div')
              el.id = 'late'
              document.body.appendChild(el)
              window.__ready = true
            }, 60)
          </script>
        </body>
      </html>
    `)
  })

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, {
      url,
      waitUntil: 'load',
      adblock: false,
      waitForSelector: '#late',
      waitForFunction: () => window.__ready === true,
      timeout: 2000
    })
    return page.evaluate(() => ({
      late: Boolean(document.getElementById('late')),
      ready: window.__ready === true
    }))
  })

  t.deepEqual(await run(), { late: true, ready: true })
})

const readEmulation = page =>
  page.evaluate(() => ({
    screenWidth: window.screen.width,
    screenHeight: window.screen.height,
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    tabletMediaQuery: window.matchMedia('(max-device-width: 1024px)').matches
  }))

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

const readScreen = page =>
  page.evaluate(() => ({
    screen: `${window.screen.width}x${window.screen.height}`,
    fits: window.screen.width >= window.innerWidth && window.screen.height >= window.innerHeight,
    tabletMediaQuery: window.matchMedia('(max-device-width: 1024px)').matches,
    wideMediaQuery: window.matchMedia('(min-device-width: 2560px)').matches,
    ultraWideMediaQuery: window.matchMedia('(min-device-width: 3840px)').matches
  }))

const emulationServer = (t, requests = []) =>
  runServer(t, ({ req, res }) => {
    requests.push(req.headers)
    res.setHeader('content-type', 'text/html')
    res.end('<html><body><h1>ok</h1></body></html>')
  })

test('desktop screen fits the viewport across reloads and navigations', async t => {
  const browserless = await getBrowserContext(t)
  const url = await emulationServer(t)

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, { url, waitUntil: 'load', adblock: false })
    const first = await readEmulation(page)
    await page.reload()
    const afterReload = await readEmulation(page)
    await goto(page, { url, waitUntil: 'load', adblock: false })
    const afterSecondGoto = await readEmulation(page)
    return [first, afterReload, afterSecondGoto]
  })

  for (const state of await run()) {
    t.true(state.screenWidth >= state.innerWidth)
    t.true(state.screenHeight >= state.innerHeight)
    t.false(state.tabletMediaQuery)
  }
})

test('non default desktop viewport renders inside a screen that fits it', async t => {
  const browserless = await getBrowserContext(t)
  const url = await emulationServer(t)

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, {
      url,
      viewport: { width: 1920, height: 1080 },
      waitUntil: 'load',
      adblock: false
    })
    return readEmulation(page)
  })

  const state = await run()
  t.is(state.innerWidth, 1920)
  t.true(state.screenWidth >= state.innerWidth)
  t.true(state.screenHeight >= state.innerHeight)
})

const readWindow = page =>
  page.evaluate(() => ({
    outer: [window.outerWidth, window.outerHeight],
    inner: [window.innerWidth, window.innerHeight],
    screen: [window.screen.width, window.screen.height]
  }))

const BROWSER_UI_HEIGHT = 87

for (const [name, opts, outer] of [
  ['the default viewport', {}, [1280, 800 + BROWSER_UI_HEIGHT]],
  ['a custom viewport', { viewport: { width: 900, height: 600 } }, [900, 600 + BROWSER_UI_HEIGHT]],
  ['a viewport as tall as its screen', { viewport: { width: 1920, height: 1080 } }, [1920, 1080]],
  ['a mobile device, by its emulation', { device: 'iPhone 13' }, [390, 844]]
]) {
  test(`the window holds ${name}`, async t => {
    const browserless = await getBrowserContext(t)
    const url = await emulationServer(t)

    const run = browserless.withPage((page, goto) => async () => {
      await goto(page, { url, waitUntil: 'load', adblock: false, ...opts })
      return readWindow(page)
    })

    t.deepEqual((await run()).outer, outer)
  })
}

test('the window follows the viewport of a later navigation', async t => {
  const browserless = await getBrowserContext(t)
  const url = await emulationServer(t)

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, { url, waitUntil: 'load', adblock: false })
    await goto(page, {
      url,
      viewport: { width: 1600, height: 900 },
      waitUntil: 'load',
      adblock: false
    })
    return readWindow(page)
  })

  const { inner, outer, screen } = await run()
  t.deepEqual(inner, [1600, 900])
  t.deepEqual(outer, [1600, 900 + BROWSER_UI_HEIGHT])
  t.true(outer[1] <= screen[1])
})

test('a page gets its window back after another page resized it', async t => {
  const browserless = await getBrowserContext(t)
  const url = await emulationServer(t)
  const visit = (goto, page, width, height) =>
    goto(page, { url, viewport: { width, height }, waitUntil: 'load', adblock: false })

  const run = browserless.withPage((page, goto) => async () => {
    await visit(goto, page, 1600, 900)
    await browserless.withPage((other, goto) => () => visit(goto, other, 800, 600))()
    await visit(goto, page, 1600, 900)
    return readWindow(page)
  })

  t.deepEqual((await run()).outer, [1600, 900 + BROWSER_UI_HEIGHT])
})

test('screen stays fitted after puppeteer re-applies the same viewport', async t => {
  const browserless = await getBrowserContext(t)
  const url = await emulationServer(t)

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, { url, waitUntil: 'load', adblock: false })
    await page.setViewport(page.viewport())
    await goto(page, { url, waitUntil: 'load', adblock: false })
    const afterSetViewport = await readEmulation(page)
    await page.screenshot({ fullPage: true, captureBeyondViewport: false })
    await goto(page, { url, waitUntil: 'load', adblock: false })
    const afterScreenshot = await readEmulation(page)
    return [afterSetViewport, afterScreenshot]
  })

  for (const state of await run()) {
    t.true(state.screenWidth >= state.innerWidth)
    t.false(state.tabletMediaQuery)
  }
})

test('screen is re-applied as soon as puppeteer re-applies the viewport', async t => {
  const browserless = await getBrowserContext(t)
  const url = await emulationServer(t)

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, {
      url,
      viewport: { width: 1920, height: 1200 },
      waitUntil: 'load',
      adblock: false
    })
    await page.setViewport(page.viewport())
    const afterSetViewport = await readScreen(page)
    await page.screenshot({ fullPage: true, captureBeyondViewport: false })
    const afterScreenshot = await readScreen(page)
    return [afterSetViewport, afterScreenshot]
  })

  for (const state of await run()) {
    t.true(state.fits, JSON.stringify(state))
    t.false(state.tabletMediaQuery)
  }
})

test('changing the viewport right before closing the page leaves no unhandled rejection', async t => {
  const browserless = await getBrowserContext(t)
  const url = await emulationServer(t)
  const unhandled = []
  const onUnhandledRejection = error => unhandled.push(error.message)
  process.on('unhandledRejection', onUnhandledRejection)
  t.teardown(() => process.off('unhandledRejection', onUnhandledRejection))

  const settled = []
  for (let round = 0; round < 5; round++) {
    const page = await browserless.page()
    await browserless.goto(page, { url, waitUntil: 'load', adblock: false })
    const pending = page.setViewport({ width: 1400, height: 900 }).then(
      () => 'resolved',
      error => error.message
    )
    await page.close()
    settled.push(await pending)
  }
  await sleep(500)

  t.deepEqual(unhandled, [])
  t.deepEqual(settled, Array(5).fill('resolved'))
})

test('a metrics override that bypasses page.setViewport still carries the screen', async t => {
  const browserless = await getBrowserContext(t)
  const url = await emulationServer(t)

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, { url, waitUntil: 'load', adblock: false })
    await Object.getPrototypeOf(page).setViewport.call(page, page.viewport())
    const afterBypass = await readScreen(page)
    await goto(page, { url, waitUntil: 'load', adblock: false })
    const afterGoto = await readScreen(page)
    return [afterBypass, afterGoto]
  })

  for (const state of await run()) {
    t.true(state.fits, JSON.stringify(state))
    t.false(state.tabletMediaQuery)
  }
})

test('full page screenshots never change the screen or device width media queries', async t => {
  const browserless = await getBrowserContext(t)
  const queries = [
    '(max-device-width: 1024px)',
    '(min-device-width: 1366px)',
    '(min-device-width: 1440px)',
    '(min-device-width: 1920px)'
  ]
  const url = await runServer(t, ({ req, res }) => {
    res.setHeader('content-type', 'text/html')
    const body =
      req.url === '/short'
        ? '<div style="height:1000px">short</div>'
        : `<p>${'lorem ipsum '.repeat(2500)}</p>`
    res.end(`<html><head><script>
      window.__changes = []
      window.__screens = [screen.width + 'x' + screen.height]
      for (const query of ${JSON.stringify(queries)}) {
        matchMedia(query).addEventListener('change', () => window.__changes.push(query))
      }
      addEventListener('resize', () => window.__screens.push(screen.width + 'x' + screen.height))
    </script></head><body style="margin:0">${body}</body></html>`)
  })

  const run = browserless.withPage((page, goto) => async () => {
    const results = []
    for (const path of ['short', 'tall']) {
      for (const captureBeyondViewport of [false, true]) {
        await goto(page, { url: `${url}${path}`, waitUntil: 'load', adblock: false })
        await page.screenshot({ fullPage: true, captureBeyondViewport })
        await page.evaluate(
          () =>
            new Promise(resolve =>
              window.requestAnimationFrame(() =>
                window.requestAnimationFrame(() => setTimeout(resolve, 250))
              )
            )
        )
        results.push({
          path,
          captureBeyondViewport,
          ...(await page.evaluate(() => ({
            changes: window.__changes,
            screens: [...new Set(window.__screens)]
          })))
        })
      }
    }
    return results
  })

  for (const result of await run()) {
    t.deepEqual(result.changes, [], JSON.stringify(result))
    t.deepEqual(result.screens, ['1440x900'], JSON.stringify(result))
  }
})

test('popups opened by a navigated page keep the screen of untouched pages', async t => {
  const browserless = await getBrowserContext(t)
  const url = await runServer(t, ({ req, res }) => {
    res.setHeader('content-type', 'text/html')
    if (req.url === '/popup') return res.end('<html><body>popup</body></html>')
    res.end(
      '<html><body><a id="blank" href="/popup" target="_blank" rel="opener">blank</a></body></html>'
    )
  })
  const context = await browserless.context()
  const untouched = await context.newPage()
  t.teardown(() => untouched.close())
  await untouched.goto(`${url}popup`)
  const expected = await readScreen(untouched)

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, { url, waitUntil: 'load', adblock: false })
    const waitForPopup = () => new Promise(resolve => page.once('popup', resolve))
    const [opened] = await Promise.all([
      waitForPopup(),
      page.evaluate(() => {
        window.open('/popup')
      })
    ])
    await page.bringToFront()
    const [blank] = await Promise.all([waitForPopup(), page.click('#blank')])
    const popups = [opened, blank]
    await Promise.all(
      popups.map(popup => popup.waitForFunction(() => document.readyState === 'complete'))
    )
    const screens = await Promise.all(popups.map(readScreen))
    await Promise.all(popups.map(popup => popup.close()))
    return screens
  })

  for (const state of await run()) t.is(state.screen, expected.screen)
})

test('a connection that cannot be intercepted still applies the viewport', async t => {
  const browserless = await getBrowserContext(t)
  const url = await emulationServer(t)
  const browser = await puppeteer.connect({
    browserWSEndpoint: await getBrowserWSEndpoint(),
    defaultViewport: browserless.goto.defaultViewport
  })
  t.teardown(() => browser.disconnect())
  const context = await browser.createBrowserContext()
  t.teardown(() => context.close())
  const page = await context.newPage()
  const connection = page._client().connection()
  Object.defineProperty(connection, '_rawSend', { value: connection._rawSend, writable: false })

  const { error } = await browserless.goto(page, {
    url,
    viewport: { width: 1920, height: 1080 },
    waitUntil: 'load',
    adblock: false
  })
  const state = await readEmulation(page)

  t.falsy(error)
  t.is(state.innerWidth, 1920)
  t.is(state.innerHeight, 1080)
})

test('a prerendered page activated by a click keeps a fitting screen', async t => {
  const browserless = await getBrowserContext(t)
  const prerendered = []
  const url = await runServer(t, ({ req, res }) => {
    res.setHeader('content-type', 'text/html')
    res.setHeader('cache-control', 'no-store')
    if (req.url === '/next') {
      if (/prerender/.test(req.headers['sec-purpose'] || '')) prerendered.push(req.url)
      return res.end('<html><body><h1>next</h1></body></html>')
    }
    res.end(
      '<html><head><script type="speculationrules">{"prerender":[{"source":"list","urls":["/next"],"eagerness":"immediate"}]}</script></head><body><a id="next" href="/next">next</a></body></html>'
    )
  })

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, { url, waitUntil: 'load', adblock: false })
    const initialSession = page._client()
    for (let attempt = 0; attempt < 50 && prerendered.length === 0; attempt++) await sleep(100)
    await sleep(1000)
    await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.click('#next')])
    return { swapped: page._client() !== initialSession, state: await readScreen(page) }
  })

  const { swapped, state } = await run()
  t.true(prerendered.length > 0)
  t.true(swapped)
  t.true(state.fits, JSON.stringify(state))
  t.false(state.tabletMediaQuery)
})

test('a default navigation keeps a desktop viewport set by the user', async t => {
  const browserless = await getBrowserContext(t)
  const url = await emulationServer(t)

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, { url, waitUntil: 'load', adblock: false })
    await page.setViewport({ width: 1024, height: 700 })
    await goto(page, { url, waitUntil: 'load', adblock: false })
    return readEmulation(page)
  })

  const state = await run()
  t.is(state.innerWidth, 1024)
  t.true(state.screenWidth >= state.innerWidth)
  t.false(state.tabletMediaQuery)
})

test('a page viewport never changes the screen of other pages', async t => {
  const browserless = await getBrowserContext(t)
  const other = await getBrowserContext(t)
  const url = await emulationServer(t)
  const watcher = await browserless.page()
  t.teardown(() => watcher.close())

  await browserless.goto(watcher, { url, waitUntil: 'load', adblock: false })
  const before = await readScreen(watcher)

  const run = other.withPage((page, goto) => async () => {
    await goto(page, {
      url,
      viewport: { width: 1920, height: 1200 },
      waitUntil: 'load',
      adblock: false
    })
    await goto(page, {
      url,
      viewport: { width: 5000, height: 3000, deviceScaleFactor: 1 },
      waitUntil: 'load',
      adblock: false
    })
  })
  await run()

  t.deepEqual(await readScreen(watcher), before)
  t.false(before.wideMediaQuery)
})

test('a large viewport elsewhere does not make later default pages report a huge screen', async t => {
  const browserless = await getBrowserContext(t)
  const url = await emulationServer(t)

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, {
      url,
      viewport: { width: 5000, height: 3000, deviceScaleFactor: 1 },
      waitUntil: 'load',
      adblock: false
    })
  })
  await run()

  const readDefault = browserless.withPage((page, goto) => async () => {
    await goto(page, { url, waitUntil: 'load', adblock: false })
    return readScreen(page)
  })
  const state = await readDefault()

  t.is(state.screen, '1440x900')
  t.false(state.ultraWideMediaQuery)
})

test('connect mode clients sharing one browser keep their own screens', async t => {
  const browserless = await getBrowserContext(t)
  const url = await emulationServer(t)
  const browserWSEndpoint = await getBrowserWSEndpoint()
  const connect = async () => {
    const browser = await puppeteer.connect({
      browserWSEndpoint,
      defaultViewport: browserless.goto.defaultViewport
    })
    t.teardown(() => browser.disconnect())
    const context = await browser.createBrowserContext()
    t.teardown(() => context.close())
    return context
  }
  const opts = { url, waitUntil: 'load', adblock: false }

  const owner = await puppeteer.connect({ browserWSEndpoint })
  t.teardown(() => owner.disconnect())
  const session = await owner.target().createCDPSession()
  const { screenInfos } = await session.send('Emulation.getScreenInfos')
  const primary = screenInfos.find(({ isPrimary }) => isPrimary)
  t.teardown(() =>
    session.send('Emulation.updateScreen', {
      screenId: primary.id,
      width: primary.width,
      height: primary.height
    })
  )
  await session.send('Emulation.updateScreen', { screenId: primary.id, width: 800, height: 600 })

  const [clientA, clientB] = await Promise.all([connect(), connect()])
  const pageA = await clientA.newPage()
  await browserless.goto(pageA, opts)
  const pageB = await clientB.newPage()
  await browserless.goto(pageB, { ...opts, viewport: { width: 1920, height: 1200 } })
  const pageA2 = await clientA.newPage()
  await browserless.goto(pageA2, { ...opts, viewport: { width: 1920, height: 1080 } })

  await pageB.reload()
  const afterOtherClient = await readScreen(pageB)
  await browserless.goto(pageB, { ...opts, viewport: { width: 1920, height: 1200 } })
  const afterRepeatGoto = await readScreen(pageB)

  t.true(afterOtherClient.fits, JSON.stringify(afterOtherClient))
  t.true(afterRepeatGoto.fits, JSON.stringify(afterRepeatGoto))
})

test('switching from a mobile device back to the default device restores desktop metrics', async t => {
  const browserless = await getBrowserContext(t)
  const url = await emulationServer(t)

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, { url, device: 'iPhone 15', waitUntil: 'load', adblock: false })
    const { device } = await goto(page, { url, waitUntil: 'load', adblock: false })
    return { device, state: await readEmulation(page) }
  })

  const { device, state } = await run()
  t.is(state.innerWidth, device.viewport.width)
  t.true(state.screenWidth >= state.innerWidth)
  t.false(state.tabletMediaQuery)
})

test('repeat navigations do not add emulation round trips', async t => {
  const browserless = await getBrowserContext(t)
  const url = await emulationServer(t)

  const run = browserless.withPage((page, goto) => async () => {
    const client = page._client()
    const originalSend = client.send.bind(client)
    const calls = []
    client.send = (method, ...args) => {
      calls.push(method)
      return originalSend(method, ...args)
    }

    const countRepeatGoto = async opts => {
      await goto(page, { url, waitUntil: 'load', adblock: false, ...opts })
      calls.length = 0
      await goto(page, { url, waitUntil: 'load', adblock: false, ...opts })
      return calls.filter(method => method.startsWith('Emulation.'))
    }

    const counts = {
      defaultDevice: await countRepeatGoto({}),
      desktopViewport: await countRepeatGoto({ viewport: { width: 1920, height: 1080 } }),
      mobileDevice: await countRepeatGoto({ device: 'iPhone 15' })
    }

    client.send = originalSend
    return counts
  })

  const counts = await run()
  const emulationCalls = ['defaultDevice', 'desktopViewport', 'mobileDevice'].map(name =>
    counts[name].filter(method => method !== 'Emulation.setEmulatedMedia')
  )
  t.deepEqual(emulationCalls, [[], [], []], JSON.stringify(counts))
})

test('mobile screen matches the device viewport', async t => {
  const browserless = await getBrowserContext(t)
  const url = await emulationServer(t)

  const run = browserless.withPage((page, goto) => async () => {
    const { device } = await goto(page, {
      url,
      device: 'Galaxy S8',
      waitUntil: 'load',
      adblock: false
    })
    return { device, state: await readEmulation(page) }
  })

  const { device, state } = await run()
  t.is(state.screenWidth, device.viewport.width)
  t.is(state.screenHeight, device.viewport.height)
})
