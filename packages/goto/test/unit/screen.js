'use strict'

const { default: test } = require('ava')
const createGoto = require('../../src')
const { getScreen, getWindow } = require('../../src/screen')

const METRICS_OVERRIDE = 'Emulation.setDeviceMetricsOverride'
const DEFAULT_VIEWPORT = {
  width: 1280,
  height: 800,
  deviceScaleFactor: 2,
  isMobile: false,
  hasTouch: false,
  isLandscape: false
}

const createConnection = () => {
  const sent = []
  const sessions = new Map()
  const connection = {
    sent,
    _rawSend: (callbacks, method, params, sessionId) => {
      sent.push({ method, params, sessionId })
      return Promise.resolve(method === 'Browser.getWindowForTarget' ? { windowId: 7 } : undefined)
    },
    session: id => sessions.get(id),
    createSession: (id, parentId) => {
      const listeners = []
      const session = {
        id: () => id,
        connection: () => connection,
        parentSession: () => sessions.get(parentId),
        once: (event, listener) => listeners.push(listener),
        disconnect: () => listeners.splice(0).forEach(listener => listener()),
        send: (method, params) => connection._rawSend(undefined, method, params, id)
      }
      sessions.set(id, session)
      return session
    }
  }
  return connection
}

const createPage = (connection, sessionId, viewport = DEFAULT_VIEWPORT) => {
  let current = viewport
  const noop = () => Promise.resolve()
  const browser = { version: () => Promise.resolve('Chrome/152.0.7977.83') }
  const page = {
    session: connection.createSession(sessionId),
    setViewport: async next => {
      current = next
      await page.session.send(METRICS_OVERRIDE, {
        mobile: Boolean(next.isMobile),
        width: next.width,
        height: next.height,
        deviceScaleFactor: next.deviceScaleFactor ?? 1
      })
    },
    viewport: () => current,
    setExtraHTTPHeaders: noop,
    setUserAgent: noop,
    emulateMediaFeatures: noop,
    addStyleTag: noop,
    mainFrame: () => ({ isolatedRealm: () => ({ evaluate: noop }) }),
    goto: () => Promise.resolve(null),
    waitForNetworkIdle: noop,
    browser: () => browser,
    _client: () => page.session
  }
  return page
}

const overrides = (connection, sessionId) =>
  connection.sent
    .filter(call => call.method === METRICS_OVERRIDE && call.sessionId === sessionId)
    .map(
      ({ params }) =>
        `${params.width}x${params.height} screen ${params.screenWidth}x${params.screenHeight}`
    )

const navigate = (goto, page, opts) =>
  goto(page, { url: 'about:blank', waitUntil: 'load', adblock: false, ...opts })

test('a desktop page gets its screen once, not on every navigation', async t => {
  const goto = createGoto({ timeout: 10000 })
  const connection = createConnection()
  const page = createPage(connection, 'a')

  await navigate(goto, page)
  await navigate(goto, page)
  await navigate(goto, page)

  t.deepEqual(overrides(connection, 'a'), ['1280x800 screen 1440x900'])
})

test('a viewport as tall as its screen keeps that screen', async t => {
  const goto = createGoto({ timeout: 10000 })
  const connection = createConnection()
  const page = createPage(connection, 'a')

  await navigate(goto, page, { viewport: { width: 1920, height: 1080 } })
  await navigate(goto, page, { viewport: { width: 1920, height: 1080 } })

  t.deepEqual(overrides(connection, 'a'), ['1920x1080 screen 1920x1080'])
})

test('the viewport step succeeds without a viewport or a tracked screen', async t => {
  const debug = require('debug')
  debug.enable('browserless:goto')
  const lines = []
  const write = process.stderr.write
  process.stderr.write = (chunk, ...args) => {
    lines.push(String(chunk))
    return write.call(process.stderr, chunk, ...args)
  }
  t.teardown(() => {
    process.stderr.write = write
    debug.disable()
  })
  const goto = createGoto({ timeout: 10000 })
  const untracked = createConnection()
  Object.defineProperty(untracked, '_rawSend', { value: untracked._rawSend, writable: false })

  await navigate(goto, createPage(untracked, 'a', goto.defaultViewport))
  await navigate(goto, createPage(createConnection(), 'b', null))

  const steps = lines.filter(line => line.includes('viewport '))
  t.is(steps.length, 2)
  t.false(steps.some(line => line.includes('error=')))
})

test('the window is fitted on every desktop navigation', async t => {
  const goto = createGoto({ timeout: 10000 })
  const connection = createConnection()
  const page = createPage(connection, 'a')

  await navigate(goto, page)
  await navigate(goto, page)
  await navigate(goto, page, { viewport: { width: 1920, height: 1080 } })
  await navigate(goto, page, { device: 'iPhone 13' })
  await navigate(goto, page, { viewport: { width: 65500, height: 150 } })

  const fitted = connection.sent.filter(({ method }) => method === 'Browser.setWindowBounds')
  t.deepEqual(
    fitted.map(({ params }) => params),
    [
      { windowId: 7, bounds: { left: 0, top: 0, width: 1280, height: 887 } },
      { windowId: 7, bounds: { left: 0, top: 0, width: 1280, height: 887 } },
      { windowId: 7, bounds: { left: 0, top: 0, width: 1920, height: 1080 } }
    ]
  )
})

for (const refused of ['Browser.', 'Browser.setWindowBounds']) {
  test(`a refused ${refused} keeps the viewport and loads the page`, async t => {
    const goto = createGoto({ timeout: 10000 })
    const connection = createConnection()
    const rawSend = connection._rawSend
    connection._rawSend = (callbacks, method, ...args) =>
      method.startsWith(refused)
        ? Promise.reject(new Error(`'${method}' wasn't found`))
        : rawSend(callbacks, method, ...args)
    const page = createPage(connection, 'a')
    let loads = 0
    page.goto = async () => {
      loads++
      return null
    }

    await t.notThrowsAsync(navigate(goto, page))
    await t.notThrowsAsync(navigate(goto, page, { viewport: { width: 1920, height: 1080 } }))

    t.is(loads, 2)

    t.deepEqual(overrides(connection, 'a'), [
      '1280x800 screen 1440x900',
      '1920x1080 screen 1920x1080'
    ])
  })
}

test('a fit sends the viewport the page has when the window id arrives', async t => {
  const goto = createGoto({ timeout: 10000 })
  const connection = createConnection()
  const rawSend = connection._rawSend
  let answer
  const asked = new Promise(resolve => {
    connection._rawSend = (callbacks, method, ...args) => {
      const sent = rawSend(callbacks, method, ...args)
      if (method !== 'Browser.getWindowForTarget') return sent
      resolve()
      return new Promise(resolve => (answer = () => resolve({ windowId: 7 })))
    }
  })
  const page = createPage(connection, 'a')

  const navigation = navigate(goto, page)
  await asked
  await page.setViewport({ width: 1600, height: 900 })
  answer()
  await navigation

  const fitted = connection.sent.filter(({ method }) => method === 'Browser.setWindowBounds')
  t.deepEqual(
    fitted.map(({ params }) => params.bounds),
    [{ left: 0, top: 0, width: 1600, height: 987 }]
  )
})

test('a viewport gone before the window id arrives sends no bounds', async t => {
  const goto = createGoto({ timeout: 10000 })
  const connection = createConnection()
  const rawSend = connection._rawSend
  const page = createPage(connection, 'a')
  connection._rawSend = (callbacks, method, ...args) => {
    const sent = rawSend(callbacks, method, ...args)
    if (method !== 'Browser.getWindowForTarget') return sent
    return page.setViewport({ width: 390, height: 844, isMobile: true }).then(() => sent)
  }

  await navigate(goto, page)

  t.false(connection.sent.some(({ method }) => method === 'Browser.setWindowBounds'))
})

test('a viewport that outgrew its screen gets one that holds it, then its window', async t => {
  const goto = createGoto({ timeout: 10000 })
  const connection = createConnection()
  const page = createPage(connection, 'a')

  await navigate(goto, page)
  await page.setViewport({ ...DEFAULT_VIEWPORT, height: 1000 })
  await navigate(goto, page)
  await navigate(goto, page)

  t.deepEqual(overrides(connection, 'a'), [
    '1280x800 screen 1440x900',
    '1280x1000 screen 1440x900',
    '1280x1000 screen 1920x1080'
  ])
  t.deepEqual(
    connection.sent
      .filter(({ method }) => method === 'Browser.setWindowBounds')
      .map(({ params }) => params.bounds.height),
    [887, 1080, 1080]
  )
})

test('the window stays inside a kept screen shorter than a fresh one', async t => {
  const goto = createGoto({ timeout: 10000 })
  const connection = createConnection()
  const page = createPage(connection, 'a')

  await navigate(goto, page, { viewport: { width: 1536, height: 864 } })
  await page.setViewport({ ...DEFAULT_VIEWPORT, height: 850 })
  await navigate(goto, page)

  const fitted = connection.sent.filter(({ method }) => method === 'Browser.setWindowBounds')
  t.deepEqual(fitted.at(-1).params.bounds, { left: 0, top: 0, width: 1280, height: 864 })
})

test('a mobile page is left as it is on its first navigation', async t => {
  const goto = createGoto({ timeout: 10000, defaultDevice: 'iPhone 13' })
  const connection = createConnection()
  const page = createPage(connection, 'a', goto.defaultViewport)

  await navigate(goto, page)

  t.deepEqual(
    connection.sent.filter(
      ({ method }) => method === METRICS_OVERRIDE || method.startsWith('Browser.')
    ),
    []
  )
})

test('every metrics override on a tracked session carries the screen', async t => {
  const goto = createGoto({ timeout: 10000 })
  const connection = createConnection()
  const page = createPage(connection, 'a')

  await navigate(goto, page)
  await page.setViewport(page.viewport())
  await page.session.send(METRICS_OVERRIDE, {
    mobile: false,
    width: 1920,
    height: 1200,
    deviceScaleFactor: 1
  })

  t.deepEqual(overrides(connection, 'a'), [
    '1280x800 screen 1440x900',
    '1280x800 screen 1440x900',
    '1920x1200 screen 2560x1440'
  ])
})

test('sessions attached under a tracked session carry the screen after a swap', async t => {
  const goto = createGoto({ timeout: 10000 })
  const connection = createConnection()
  const page = createPage(connection, 'primary')

  await navigate(goto, page)
  const prerender = connection.createSession('prerender', 'primary')
  await prerender.send(METRICS_OVERRIDE, {
    mobile: false,
    width: 1280,
    height: 800,
    deviceScaleFactor: 2
  })
  page.session = prerender
  await navigate(goto, page)

  t.deepEqual(overrides(connection, 'prerender'), ['1280x800 screen 1440x900'])
})

test('a prerender attached to the same tab carries the screen, other tabs do not', async t => {
  const goto = createGoto({ timeout: 10000 })
  const connection = createConnection()
  connection.createSession('tab')
  connection.createSession('other-tab')
  const page = createPage(connection, 'primary')
  page.session = connection.createSession('primary', 'tab')
  const prerender = connection.createSession('prerender', 'tab')
  const otherPage = connection.createSession('other-page', 'other-tab')

  await navigate(goto, page)
  const metrics = { mobile: false, width: 1280, height: 800, deviceScaleFactor: 2 }
  await prerender.send(METRICS_OVERRIDE, metrics)
  await otherPage.send(METRICS_OVERRIDE, metrics)
  page.session = prerender
  await navigate(goto, page)

  t.deepEqual(overrides(connection, 'prerender'), ['1280x800 screen 1440x900'])
  t.deepEqual(overrides(connection, 'other-page'), ['1280x800 screen undefinedxundefined'])
})

test('mobile overrides, explicit screens and untracked pages are left untouched', async t => {
  const goto = createGoto({ timeout: 10000 })
  const connection = createConnection()
  const page = createPage(connection, 'a')
  const untracked = connection.createSession('untracked')

  await navigate(goto, page)
  await page.session.send(METRICS_OVERRIDE, {
    mobile: true,
    width: 393,
    height: 659,
    deviceScaleFactor: 3
  })
  await page.session.send(METRICS_OVERRIDE, {
    mobile: false,
    width: 1280,
    height: 800,
    deviceScaleFactor: 1,
    screenWidth: 1600,
    screenHeight: 1000
  })
  await untracked.send(METRICS_OVERRIDE, {
    mobile: false,
    width: 1280,
    height: 800,
    deviceScaleFactor: 1
  })

  t.deepEqual(overrides(connection, 'a').slice(1), [
    '393x659 screen undefinedxundefined',
    '1280x800 screen 1600x1000'
  ])
  t.deepEqual(overrides(connection, 'untracked'), ['1280x800 screen undefinedxundefined'])
})

test('a transient full page override keeps the screen the page already has', async t => {
  const goto = createGoto({ timeout: 10000 })
  const connection = createConnection()
  const page = createPage(connection, 'a')

  await navigate(goto, page)
  for (const height of [5000, 1000, 800]) {
    await page.session.send(METRICS_OVERRIDE, {
      mobile: false,
      width: 1280,
      height,
      deviceScaleFactor: 2
    })
  }

  t.deepEqual(overrides(connection, 'a'), [
    '1280x800 screen 1440x900',
    '1280x5000 screen 1440x900',
    '1280x1000 screen 1440x900',
    '1280x800 screen 1440x900'
  ])
})

test('a navigation that changes the viewport picks a new screen', async t => {
  const goto = createGoto({ timeout: 10000 })
  const connection = createConnection()
  const page = createPage(connection, 'a')

  await navigate(goto, page, { viewport: { width: 1920, height: 1080 } })
  await navigate(goto, page, { viewport: { width: 1366, height: 768 } })

  t.deepEqual(overrides(connection, 'a'), [
    '1920x1080 screen 1920x1080',
    '1366x768 screen 1366x768'
  ])
})

test('a disconnected tab stops getting the screen', async t => {
  const goto = createGoto({ timeout: 10000 })
  const connection = createConnection()
  const page = createPage(connection, 'a')

  await navigate(goto, page)
  page.session.disconnect()
  await page.session.send(METRICS_OVERRIDE, {
    mobile: false,
    width: 1280,
    height: 800,
    deviceScaleFactor: 2
  })

  t.deepEqual(overrides(connection, 'a'), [
    '1280x800 screen 1440x900',
    '1280x800 screen undefinedxundefined'
  ])
})

test('a connection that cannot be intercepted still applies the viewport', async t => {
  const goto = createGoto({ timeout: 10000 })
  const unpatchable = {
    missing: connection => {
      connection._rawSend = undefined
    },
    readonly: connection => {
      Object.defineProperty(connection, '_rawSend', {
        value: connection._rawSend,
        writable: false
      })
    }
  }

  for (const [name, makeUnpatchable] of Object.entries(unpatchable)) {
    const connection = createConnection()
    const page = createPage(connection, 'a', { width: 800, height: 600 })
    const sent = []
    const methods = []
    page.session.send = (method, params) => {
      methods.push(method)
      sent.push(params)
      return connection._rawSend?.(undefined, method, params, 'a')
    }
    makeUnpatchable(connection)

    const { error } = await navigate(goto, page, { viewport: { width: 1920, height: 1080 } })
    await navigate(goto, page, { viewport: { width: 1920, height: 1080 } })

    t.falsy(error, name)
    t.like(page.viewport(), { width: 1920, height: 1080 }, name)
    t.is(sent.filter(params => params?.screenWidth).length, 0, name)
    t.false(
      methods.some(method => method.startsWith('Browser.')),
      name
    )
  }
})

test('desktop screen is the smallest common resolution that fits the viewport', t => {
  t.deepEqual(getScreen({ width: 1280, height: 800 }), { width: 1440, height: 900 })
  t.deepEqual(getScreen({ width: 1366, height: 768 }), { width: 1366, height: 768 })
  t.deepEqual(getScreen({ width: 1920, height: 1200 }), { width: 2560, height: 1440 })
  t.deepEqual(getScreen({ width: 5000, height: 3000 }), { width: 5000, height: 3000 })
})

test('portrait desktop viewports get a portrait screen', t => {
  t.deepEqual(getScreen({ width: 800, height: 1200 }), { width: 900, height: 1440 })
  t.deepEqual(getScreen({ width: 768, height: 1024 }), { width: 768, height: 1366 })
})

test('the window holds the viewport and the browser bars, inside the screen', t => {
  const sizeOf = viewport => {
    const { width, height } = getWindow(viewport)
    return [width, height]
  }
  t.deepEqual(sizeOf({ width: 1280, height: 800 }), [1280, 887])
  t.deepEqual(sizeOf({ width: 1366, height: 768 }), [1366, 768])
  t.deepEqual(sizeOf({ width: 800, height: 1200 }), [800, 1287])
  t.deepEqual(sizeOf({ width: 3840, height: 2160 }), [3840, 2160])
})

test('a viewport larger than any screen gets no window', t => {
  t.is(getWindow({ width: 3841, height: 2160 }), undefined)
  t.is(getWindow({ width: 65500, height: 150 }), undefined)
})

test('a mobile or missing viewport gets no window', t => {
  t.is(getWindow(null), undefined)
  t.is(getWindow({ width: 390, height: 844, isMobile: true }), undefined)
})

test('a viewport that leaves a side to the window gets no window', t => {
  t.is(getWindow({ width: 0, height: 0 }), undefined)
  t.is(getWindow({ width: 0, height: 600 }), undefined)
  t.is(getWindow({ width: 800, height: 0 }), undefined)
})
