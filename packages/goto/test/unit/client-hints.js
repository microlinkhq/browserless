'use strict'

const { runServer, getBrowserContext } = require('@browserless/test')
const { default: test } = require('ava')

const { getClientHints } = require('../../src/client-hints')
const createGoto = require('../../src')

const macUserAgent = version =>
  `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${version} Safari/537.36`

const brandsOf = list => list.map(({ brand, version }) => `${brand}/${version}`)

test('brands match the GREASE order real Google Chrome 152 reports', t => {
  const { userAgentMetadata } = getClientHints(macUserAgent('152.0.7977.83'))

  t.deepEqual(brandsOf(userAgentMetadata.brands), [
    'Chromium/152',
    'Not?A_Brand/24',
    'Google Chrome/152'
  ])
  t.deepEqual(brandsOf(userAgentMetadata.fullVersionList), [
    'Chromium/152.0.7977.83',
    'Not?A_Brand/24.0.0.0',
    'Google Chrome/152.0.7977.83'
  ])
  t.is(userAgentMetadata.fullVersion, '152.0.7977.83')
})

test('brands match the GREASE order real Google Chrome Canary 154 reports', t => {
  const { userAgentMetadata } = getClientHints(macUserAgent('154.0.8013.0'))

  t.deepEqual(brandsOf(userAgentMetadata.brands), [
    'Chromium/154',
    'Google Chrome/154',
    'Not A(Brand/99'
  ])
})

test('reduced user agent takes the full version from the browser when majors match', t => {
  t.is(
    getClientHints(macUserAgent('152.0.0.0'), '152.0.7977.83').userAgentMetadata.fullVersion,
    '152.0.7977.83'
  )
  t.is(
    getClientHints(macUserAgent('150.0.0.0'), '152.0.7977.83').userAgentMetadata.fullVersion,
    '150.0.0.0'
  )
})

test('macOS user agent reports macOS hints', t => {
  const { platform, userAgentMetadata } = getClientHints(macUserAgent('152.0.7977.83'))

  t.is(platform, 'MacIntel')
  t.like(userAgentMetadata, {
    platform: 'macOS',
    architecture: 'arm',
    bitness: '64',
    model: '',
    mobile: false,
    wow64: false,
    formFactors: ['Desktop']
  })
})

test('Windows user agent reports Windows hints', t => {
  const { platform, userAgentMetadata } = getClientHints(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36'
  )

  t.is(platform, 'Win32')
  t.like(userAgentMetadata, {
    platform: 'Windows',
    platformVersion: '19.0.0',
    architecture: 'x86',
    bitness: '64',
    mobile: false
  })
})

test('Android user agent reports a mobile device with its model', t => {
  const { platform, userAgentMetadata } = getClientHints(
    'Mozilla/5.0 (Linux; Android 7.0; SM-G950U Build/NRD90M) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.7977.83 Mobile Safari/537.36'
  )

  t.is(platform, 'Linux armv8l')
  t.like(userAgentMetadata, {
    platform: 'Android',
    platformVersion: '7.0.0',
    model: 'SM-G950U',
    mobile: true,
    formFactors: ['Mobile']
  })
})

test('Android WebView user agent reports the Android WebView brand', t => {
  const { platform, userAgentMetadata } = getClientHints(
    'Mozilla/5.0 (Linux; Android 13; Pixel 7 Build/TQ3A.230805.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/152.0.7977.83 Mobile Safari/537.36'
  )

  t.is(platform, 'Linux armv8l')
  t.deepEqual(brandsOf(userAgentMetadata.brands), [
    'Chromium/152',
    'Not?A_Brand/24',
    'Android WebView/152'
  ])
  t.false(userAgentMetadata.brands.some(({ brand }) => brand === 'Google Chrome'))
  t.like(userAgentMetadata, { platform: 'Android', model: 'Pixel 7', mobile: true })
})

test('Linux and Chrome OS user agents report their platform', t => {
  const linux = getClientHints(
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36'
  )
  t.is(linux.platform, 'Linux x86_64')
  t.like(linux.userAgentMetadata, { platform: 'Linux', architecture: 'x86', bitness: '64' })

  const linuxArm = getClientHints(
    'Mozilla/5.0 (X11; Linux aarch64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36'
  )
  t.is(linuxArm.platform, 'Linux aarch64')
  t.like(linuxArm.userAgentMetadata, { platform: 'Linux', architecture: 'arm', bitness: '64' })

  const chromeOS = getClientHints(
    'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36'
  )
  t.is(chromeOS.platform, 'Linux x86_64')
  t.like(chromeOS.userAgentMetadata, { platform: 'Chrome OS', platformVersion: '14541.0.0' })
})

test('Linux user agent reports an empty platform version like Chromium does', t => {
  const { userAgentMetadata } = getClientHints(
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36'
  )

  t.is(userAgentMetadata.platformVersion, '')
})

test('Chromium based browsers with their own brand get their platform but no client hints', t => {
  const windows = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko)'
  const platforms = {
    'Mozilla/5.0 (Linux; Android 13; SM-S901B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/23.0 Chrome/115.0.0.0 Mobile Safari/537.36':
      'Linux armv8l',
    [`${windows} Chrome/152.0.0.0 Safari/537.36 OPR/110.0.0.0`]: 'Win32',
    [`${windows} Chrome/152.0.0.0 YaBrowser/24.1.0.0 Safari/537.36`]: 'Win32',
    [`${windows} Chrome/152.0.0.0 Safari/537.36 Edg/152.0.0.0`]: 'Win32',
    [`${windows} Chrome/152.0.0.0 Safari/537.36 Vivaldi/7.1.3570.39`]: 'Win32'
  }

  for (const [userAgent, platform] of Object.entries(platforms)) {
    t.deepEqual(getClientHints(userAgent), { platform }, userAgent)
  }
})

const goto = createGoto({ timeout: 10000 })

const createMockPage = ({ browser, userAgentOverrides }) => {
  const noop = () => Promise.resolve()
  return {
    setViewport: noop,
    viewport: () => null,
    setExtraHTTPHeaders: noop,
    setUserAgent: options => {
      userAgentOverrides.push(options)
      return Promise.resolve()
    },
    emulateMediaFeatures: noop,
    addStyleTag: noop,
    mainFrame: () => ({ isolatedRealm: () => ({ evaluate: noop }) }),
    goto: () => Promise.resolve(null),
    waitForNetworkIdle: noop,
    browser: () => browser,
    _client: () => ({ send: noop })
  }
}

const gotoWithUserAgent = (page, userAgent, opts) =>
  goto(page, {
    url: 'about:blank',
    headers: { 'user-agent': userAgent },
    waitUntil: 'load',
    adblock: false,
    ...opts
  })

test('a browser version lookup that never settles does not block the user agent override', async t => {
  const userAgentOverrides = []
  const browser = { version: () => new Promise(() => {}) }
  const page = createMockPage({ browser, userAgentOverrides })
  const userAgent = macUserAgent('152.0.0.0')

  const outcome = await Promise.race([
    gotoWithUserAgent(page, userAgent).then(() => 'navigated'),
    new Promise(resolve => setTimeout(resolve, 3000, 'blocked'))
  ])

  t.is(outcome, 'navigated')
  t.is(userAgentOverrides.length, 1)
  t.is(userAgentOverrides[0].userAgent, userAgent)
  t.is(userAgentOverrides[0].userAgentMetadata.fullVersion, '152.0.0.0')
})

test('a hung or failed browser version lookup runs once per browser', async t => {
  const lookupResults = {
    hung: () => new Promise(() => {}),
    failed: () => Promise.reject(new Error('Target closed'))
  }

  for (const [name, lookupResult] of Object.entries(lookupResults)) {
    const userAgentOverrides = []
    let lookups = 0
    const browser = {
      version: () => {
        lookups++
        return lookupResult()
      }
    }
    const page = createMockPage({ browser, userAgentOverrides })

    await gotoWithUserAgent(page, macUserAgent('152.0.0.0'))
    await gotoWithUserAgent(page, macUserAgent('152.0.0.0'))

    t.is(lookups, 1, name)
    t.deepEqual(
      userAgentOverrides.map(({ userAgentMetadata }) => userAgentMetadata.fullVersion),
      ['152.0.0.0', '152.0.0.0'],
      name
    )
  }
})

test('a browser version lookup slower than one navigation budget still reaches later navigations', async t => {
  const userAgentOverrides = []
  const browser = {
    version: () => new Promise(resolve => setTimeout(resolve, 300, 'HeadlessChrome/999.0.0.0'))
  }
  const page = createMockPage({ browser, userAgentOverrides })

  await goto(page, {
    url: 'about:blank',
    headers: { 'user-agent': macUserAgent('152.0.0.0') },
    timeout: 1000,
    waitUntil: 'load',
    adblock: false
  })
  await goto(page, { url: 'about:blank', waitUntil: 'load', adblock: false })

  t.is(userAgentOverrides[0].userAgentMetadata.fullVersion, '152.0.0.0')
  t.true(userAgentOverrides[1].userAgent.includes('Chrome/999.0.0.0'))
  t.is(userAgentOverrides[1].userAgentMetadata.fullVersion, '999.0.0.0')
})

test('a default device navigation waits for the browser version however short its timeout', async t => {
  const userAgentOverrides = []
  const browser = {
    version: () => new Promise(resolve => setTimeout(resolve, 300, 'HeadlessChrome/999.0.0.0'))
  }
  const page = createMockPage({ browser, userAgentOverrides })

  await goto(page, { url: 'about:blank', timeout: 1000, waitUntil: 'load', adblock: false })

  t.true(userAgentOverrides[0].userAgent.includes('Chrome/999.0.0.0'))
})

test('a failed browser version lookup does not stop a default device navigation', async t => {
  const userAgentOverrides = []
  const browser = { version: () => Promise.reject(new Error('Target closed')) }
  const page = createMockPage({ browser, userAgentOverrides })

  await goto(page, { url: 'about:blank', waitUntil: 'load', adblock: false })

  t.is(userAgentOverrides.length, 1)
  t.true(userAgentOverrides[0].userAgent.startsWith('Mozilla/5.0'))
})

test('a navigation without a device or a viewport leaves the viewport alone', async t => {
  const browser = { version: () => Promise.resolve('Chrome/152.0.7977.83') }
  const page = createMockPage({ browser, userAgentOverrides: [] })
  const connection = {}
  page._client = () => ({ send: () => Promise.resolve(), connection: () => connection })
  const viewports = []
  page.setViewport = viewport => {
    viewports.push(viewport)
    return Promise.resolve()
  }
  const navigate = viewport =>
    goto(page, { url: 'about:blank', device: '', viewport, waitUntil: 'load', adblock: false })

  await navigate(undefined)
  await navigate({})
  await navigate({ width: 800, height: 600 })

  t.deepEqual(viewports, [{ width: 800, height: 600 }])
})

test('a flattenShadowDOM failure is returned as the navigation error', async t => {
  const browser = { version: () => Promise.resolve('Chrome/152.0.7977.83') }
  const page = createMockPage({ browser, userAgentOverrides: [] })
  const flattenError = new Error('flatten failed')
  page.mainFrame = () => ({
    isolatedRealm: () => ({ evaluate: () => Promise.reject(flattenError) })
  })

  const { error } = await goto(page, {
    url: 'about:blank',
    flattenShadowDOM: true,
    waitUntil: 'load',
    adblock: false
  })

  t.is(error, flattenError)
})

test('a reduced user agent header gets the browser full version on the first navigation', async t => {
  const userAgentOverrides = []
  const browser = { version: () => Promise.resolve('Chrome/152.0.7977.83') }
  const page = createMockPage({ browser, userAgentOverrides })

  await gotoWithUserAgent(page, macUserAgent('152.0.0.0'))

  t.is(userAgentOverrides.length, 1)
  t.is(userAgentOverrides[0].userAgentMetadata.fullVersion, '152.0.7977.83')
})

test('non Chrome user agents get their platform but no client hints', t => {
  const platforms = {
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1':
      'iPhone',
    'Mozilla/5.0 (iPad; CPU OS 11_0 like Mac OS X) AppleWebKit/604.1.34 (KHTML, like Gecko) Version/11.0 Mobile/15A5341f Safari/604.1':
      'iPad',
    'Mozilla/5.0 (iPod touch; CPU iPhone OS 12_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/12.0 Mobile/15E148 Safari/604.1':
      'iPod',
    'Mozilla/5.0 (Mobile; Windows Phone 8.1; Android 4.0; Trident/7.0; Touch; rv:11.0; IEMobile/11.0; NOKIA; Lumia 930) like iPhone OS 7_0_3 Mac OS X AppleWebKit/537 (KHTML, like Gecko) Mobile Safari/537':
      'Linux armv8l',
    'Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0':
      'Linux x86_64',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.5; rv:127.0) Gecko/20100101 Firefox/127.0':
      'MacIntel',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:127.0) Gecko/20100101 Firefox/127.0': 'Win32',
    'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.7977.83 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)':
      'Linux armv8l',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/152.0.0.0 Safari/537.36':
      'MacIntel'
  }

  for (const [userAgent, platform] of Object.entries(platforms)) {
    t.deepEqual(getClientHints(userAgent), { platform }, userAgent)
  }
})

const windowsUserAgent = (suffix = '') =>
  `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36${suffix}`

const brandedHints = userAgent =>
  getClientHints(userAgent, '120.0.6099.109', { brandedClientHints: true })

const PRODUCTS = [
  [' Edg/120.0.0.0', 'Microsoft Edge', '120', '120.0.0.0'],
  [' Edg/120', 'Microsoft Edge', '120', '120'],
  [' Edg/120.0.2210.91', 'Microsoft Edge', '120', '120.0.2210.91'],
  [' EdgA/120.0.0.0', 'Microsoft Edge', '120', '120.0.0.0'],
  [' OPR/106.0.0.0', 'Opera', '106', '106.0.0.0']
]

for (const [suffix, brand, version, fullVersion] of PRODUCTS) {
  test(`brandedClientHints names ${brand} for an agent ending in${suffix}`, t => {
    const { platform, userAgentMetadata } = brandedHints(windowsUserAgent(suffix))

    t.is(platform, 'Win32')
    t.deepEqual(brandsOf(userAgentMetadata.brands), [
      'Not_A Brand/8',
      'Chromium/120',
      `${brand}/${version}`
    ])
    t.deepEqual(brandsOf(userAgentMetadata.fullVersionList), [
      'Not_A Brand/8.0.0.0',
      'Chromium/120.0.6099.109',
      `${brand}/${fullVersion}`
    ])
    t.is(userAgentMetadata.fullVersion, fullVersion)
  })

  test(`an agent ending in${suffix} gets no client hints without brandedClientHints`, t => {
    const userAgent = windowsUserAgent(suffix)

    for (const opts of [undefined, {}, { brandedClientHints: false }]) {
      t.deepEqual(getClientHints(userAgent, '120.0.6099.109', opts), { platform: 'Win32' })
    }
  })
}

test('brandedClientHints leaves every other agent as it was', t => {
  const userAgents = [
    windowsUserAgent(),
    macUserAgent('152.0.0.0'),
    windowsUserAgent(' Foo/1.0'),
    windowsUserAgent(' Edge/18.17763'),
    windowsUserAgent(' Edg/'),
    windowsUserAgent(' Edg/120.0.0.0 (compatible; Googlebot/2.1)'),
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:127.0) Gecko/20100101 Firefox/127.0 OPR/106.0.0.0',
    'mine/1.0 Edg/120.0.0.0',
    ''
  ]

  for (const userAgent of userAgents) {
    t.deepEqual(brandedHints(userAgent), getClientHints(userAgent, '120.0.6099.109'), userAgent)
  }
})

test('the brandedClientHints navigation option reaches the user agent override', async t => {
  const userAgentOverrides = []
  const browser = { version: () => Promise.resolve('Chrome/120.0.6099.109') }
  const page = createMockPage({ browser, userAgentOverrides })
  const userAgent = windowsUserAgent(' Edg/120.0.0.0')

  await gotoWithUserAgent(page, userAgent)
  await gotoWithUserAgent(page, userAgent, { brandedClientHints: true })

  t.is(userAgentOverrides[0].userAgentMetadata, undefined)
  t.deepEqual(brandsOf(userAgentOverrides[1].userAgentMetadata.brands), [
    'Not_A Brand/8',
    'Chromium/120',
    'Microsoft Edge/120'
  ])
})

test('a user agent that names no platform gets nothing', t => {
  for (const userAgent of [undefined, 'googlebot']) t.deepEqual(getClientHints(userAgent), {})
})

test('the headers the caller passes are left untouched', async t => {
  const userAgentOverrides = []
  const browser = { version: () => Promise.resolve('Chrome/152.0.7977.83') }
  const page = createMockPage({ browser, userAgentOverrides })
  const headers = Object.freeze({ 'x-foo': 'bar' })

  await goto(page, { url: 'about:blank', headers, waitUntil: 'load', adblock: false })

  t.deepEqual(headers, { 'x-foo': 'bar' })
  t.true(userAgentOverrides[0].userAgent.includes('Chrome/152.0.7977.83'))
})

test('a fuzzy default device resolves the same viewport as its exact name', t => {
  const exact = createGoto({ timeout: 10000, defaultDevice: 'Macbook Pro 13' })
  const fuzzy = createGoto({ timeout: 10000, defaultDevice: 'macbook pro 13' })

  t.truthy(exact.defaultViewport)
  t.deepEqual(fuzzy.defaultViewport, exact.defaultViewport)
})

for (const [name, brandedClientHints, expected] of [
  ['with brandedClientHints', true, ['Not_A Brand/8', 'Chromium/120', 'Microsoft Edge/120']],
  ['without brandedClientHints', false, []]
]) {
  test(`${name}, the page and its request agree on the brands of an Edge agent`, async t => {
    let sent
    const url = await runServer(t, ({ req, res }) => {
      if (req.url === '/') sent = req.headers
      res.setHeader('content-type', 'text/html')
      res.end('<!doctype html><title>brands</title>')
    })
    const browserless = await getBrowserContext(t)
    const readBrands = browserless.evaluate(
      page => page.evaluate(() => navigator.userAgentData.brands),
      { timeout: 10000 }
    )

    const brands = await readBrands(url, {
      headers: { 'user-agent': windowsUserAgent(' Edg/120.0.0.0') },
      adblock: false,
      brandedClientHints
    })

    t.deepEqual(brandsOf(brands), expected)
    t.is(
      sent['sec-ch-ua'],
      brands.length
        ? brands.map(({ brand, version }) => `"${brand}";v="${version}"`).join(', ')
        : undefined
    )
  })
}
