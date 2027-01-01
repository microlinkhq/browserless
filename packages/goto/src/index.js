'use strict'

const { shallowEqualObjects } = require('shallow-equal')
const { setTimeout } = require('node:timers/promises')
const createDevices = require('@browserless/devices')
const toughCookie = require('tough-cookie')
const pReflect = require('p-reflect').default
const { default: pTimeout, TimeoutError } = require('p-timeout')
const isUrl = require('is-url-http')

const { DEFAULT_INTERCEPT_RESOLUTION_PRIORITY, CDPSessionEvent } = require('puppeteer')

const { getClientHints } = require('./client-hints')
const inPageFlattenShadowDOM = require('./flatten-shadow-dom')
const { splitHeaders, hasExtraHeaders } = require('./headers')
const setOriginHeaders = require('./origin-headers')
const networkIdle = require('./network-idle')
const adblock = require('./adblock')
const dismiss = require('./dismiss')
const clickSelector = require('./click')
const permissions = require('./permissions')
const { getScreen, getWindow } = require('./screen')
const trackParsedDocument = require('./parsed-document')

const debug = require('debug-logfmt')('browserless:goto')
debug.continue = require('debug-logfmt')('browserless:goto:continue')
debug.abort = require('debug-logfmt')('browserless:goto:abort')
debug.stub = require('debug-logfmt')('browserless:goto:stub')

const corsHeaders = ({ origin }) =>
  origin
    ? { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true' }
    : { 'access-control-allow-origin': '*' }

const emptyStylesheet = req => ({
  status: 200,
  contentType: 'text/css',
  headers: corsHeaders(req.headers()),
  body: ''
})

const TRANSPARENT_GIF = Buffer.from(
  'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'base64'
)

const emptyImage = req => ({
  status: 200,
  contentType: 'image/gif',
  headers: corsHeaders(req.headers()),
  body: TRANSPARENT_GIF
})

const truncate = (str, n = 80) => (str.length > n ? str.substr(0, n - 1) + '…' : str)

const isEmpty = val => val == null || Object.keys(val).length === 0

const browserVersions = new WeakMap()

const browserVersion = async (page, timeout) => {
  const browser = page.browser()
  if (!browserVersions.has(browser)) {
    browserVersions.set(
      browser,
      browser.version().catch(() => {})
    )
  }
  const lookup = browserVersions.get(browser)
  const raw = await (timeout ? pTimeout(lookup, { milliseconds: timeout }).catch(() => {}) : lookup)
  return raw?.match(/^(?:Headless)?Chrome\/([\d.]+)/)?.[1]
}

const chromeVersionFor = (page, { deviceUserAgent, ownUserAgent, actionTimeout }) => {
  if (ownUserAgent) return browserVersion(page, Math.round(actionTimeout / 2))
  if (deviceUserAgent) return browserVersion(page)
}

const PORTRAIT = { angle: 0, type: 'portraitPrimary' }
const LANDSCAPE = { angle: 90, type: 'landscapePrimary' }

const METRICS_OVERRIDE = 'Emulation.setDeviceMetricsOverride'

const screensByConnection = new WeakMap()

const INTERCEPTION_DISABLED = 'disabled'

const pageRequestRoutes = new WeakMap()

const isInterceptable = req => req.interceptResolutionState().action !== INTERCEPTION_DISABLED

const createPageRequestRoute = page => {
  const route = {}
  pageRequestRoutes.set(page, route)
  page.on('request', req => {
    if (isInterceptable(req)) return route.onPageRequest(req, page)
  })
  return route
}

const routePageRequests = (page, onPageRequest) => {
  const route = pageRequestRoutes.get(page) || createPageRequestRoute(page)
  route.onPageRequest = onPageRequest
}

const abortTypesGotos = new WeakMap()

const countAbortTypesGoto = (page, change) =>
  abortTypesGotos.set(page, (abortTypesGotos.get(page) ?? 0) + change)

const keepsRequestInterception = page =>
  abortTypesGotos.get(page) > 0 || adblock.isBlockingInPage(page) || pageRequestRoutes.has(page)

const releaseRequestInterception = page =>
  keepsRequestInterception(page) ? undefined : pReflect(page.setRequestInterception(false))

const screenFor = (screen, params) =>
  screen && screen.width >= params.width ? screen : getScreen(params)

const withScreen = (screens, scopeId, params) => {
  if (params.mobile || params.screenWidth || params.screenHeight) return params
  const screen = screenFor(screens.get(scopeId), params)
  screens.set(scopeId, screen)
  return { ...params, screenWidth: screen.width, screenHeight: screen.height }
}

const screenScope = (connection, screens, sessionId) => {
  if (screens.has(sessionId)) return sessionId
  const parentId = connection.session(sessionId)?.parentSession()?.id()
  return screens.has(parentId) ? parentId : undefined
}

const patchRawSend = connection => {
  try {
    const rawSend = connection._rawSend.bind(connection)
    const screens = new Map()
    connection._rawSend = (callbacks, method, params, sessionId, options) => {
      const scopeId =
        method === METRICS_OVERRIDE && sessionId
          ? screenScope(connection, screens, sessionId)
          : undefined
      return rawSend(
        callbacks,
        method,
        scopeId === undefined ? params : withScreen(screens, scopeId, params),
        sessionId,
        options
      )
    }
    return screens
  } catch (error) {
    debug('screen:patch:error', { message: error.message })
  }
}

const interceptMetricsOverrides = connection => {
  if (!screensByConnection.has(connection)) {
    screensByConnection.set(connection, patchRawSend(connection))
  }
  return screensByConnection.get(connection)
}

const trackScreen = page => {
  const client = page._client()
  const screens = interceptMetricsOverrides(client.connection())
  if (!screens) return undefined
  const tab = client.parentSession() ?? client
  if (!screens.has(tab.id())) {
    screens.set(tab.id(), undefined)
    tab.once(CDPSessionEvent.Disconnected, () => screens.delete(tab.id()))
  }
  return {
    resetScreen: () => screens.set(tab.id(), undefined),
    holds: ({ height }) => screens.get(tab.id())?.height >= height,
    tracked: () => screens.get(tab.id())
  }
}

const fitWindow = async (page, screen) => {
  if (!getWindow(page.viewport())) return
  const client = page._client()
  const { windowId } = await client.send('Browser.getWindowForTarget')
  const bounds = getWindow(page.viewport(), screen.tracked())
  if (bounds) await client.send('Browser.setWindowBounds', { windowId, bounds })
}

const toMetricsOverride = viewport => ({
  mobile: false,
  width: viewport.width,
  height: viewport.height,
  deviceScaleFactor: viewport.deviceScaleFactor ?? 1,
  screenOrientation: viewport.isLandscape ? LANDSCAPE : PORTRAIT
})

const castArray = value => [].concat(value).filter(Boolean)

const getDefaultPath = pathname => {
  if (!pathname || pathname[0] !== '/') return '/'
  if (pathname === '/') return '/'

  const rightSlash = pathname.lastIndexOf('/')
  return rightSlash === 0 ? '/' : pathname.slice(0, rightSlash)
}

const splitCookieHeader = str =>
  str
    .split(';')
    .map(chunk => chunk.trim())
    .filter(chunk => chunk.length > 0)

const parseCookiesWithJar = (url, str) => {
  const jar = new toughCookie.CookieJar(undefined, { rejectPublicSuffixes: false })

  return splitCookieHeader(str).reduce((acc, cookieStr) => {
    const cookie = jar.setCookieSync(cookieStr, url)
    if (!cookie) return acc
    const parsedCookie = cookie.toJSON()

    parsedCookie.name = parsedCookie.key
    delete parsedCookie.key

    if (parsedCookie.expires) {
      parsedCookie.expires = Math.floor(new Date(parsedCookie.expires) / 1000)
    }

    acc.push(parsedCookie)
    return acc
  }, [])
}

const run = async ({ fn, timeout, debug: props }) => {
  const duration = debug.duration()
  const result = await pReflect(timeout ? pTimeout(fn, { milliseconds: timeout }) : fn)
  const errorProps = result.isRejected ? { error: result.reason.message || result.reason } : {}
  duration(props, errorProps)
  return result
}

const waitUntilNetworkIdle = (page, { timeout, credit }) =>
  run({
    fn: networkIdle.waitForIdle(page, { credit }),
    debug: { fn: 'waitUntilAuto:networkIdle' },
    timeout
  })

const stopLoadingOnTimeout = (page, timeout) => {
  let timeoutId

  return {
    promise: new Promise(resolve => {
      timeoutId = globalThis.setTimeout(() => {
        pReflect(page._client().send('Page.stopLoading')).then(() => resolve())
      }, timeout)

      if (typeof timeoutId.unref === 'function') timeoutId.unref()
    }),
    clear: () => {
      if (timeoutId) clearTimeout(timeoutId)
    }
  }
}

const noParsedDocument = () => undefined

const timeLeft = (budget, since) => Math.round(budget - (performance.now() - since))

const parseCookies = (url, str) => {
  let parsedURL

  try {
    parsedURL = new URL(url)
  } catch {
    return parseCookiesWithJar(url, str)
  }

  const domain = parsedURL.hostname

  if (!domain) {
    return parseCookiesWithJar(url, str)
  }

  const path = getDefaultPath(parsedURL.pathname)
  const chunks = splitCookieHeader(str)
  const cookies = new Array(chunks.length)
  let index = 0

  for (const cookieStr of chunks) {
    const separatorIndex = cookieStr.indexOf('=')

    if (separatorIndex === -1) {
      return parseCookiesWithJar(url, str)
    }

    const name = cookieStr.slice(0, separatorIndex).trim()

    if (name.length === 0) {
      return parseCookiesWithJar(url, str)
    }

    cookies[index++] = {
      name,
      value: cookieStr.slice(separatorIndex + 1).trim(),
      domain,
      path
    }
  }

  return cookies
}

const getMediaFeatures = ({ animations, colorScheme }) => {
  const prefers = []
  if (animations === false) prefers.push({ name: 'prefers-reduced-motion', value: 'reduce' })
  if (colorScheme) prefers.push({ name: 'prefers-color-scheme', value: colorScheme })
  return prefers
}

const injectScript = (page, value, attributes) =>
  page.addScriptTag({
    [getInjectKey('js', value)]: value,
    ...attributes
  })

const injectStyle = (page, style) =>
  page.addStyleTag({
    [getInjectKey('css', style)]: style
  })

const insertInlineStyle = (page, css) =>
  page
    .mainFrame()
    .isolatedRealm()
    .evaluate(function appendStyleElement (content) {
      const parent = document.head || document.documentElement
      const style = document.createElementNS('http://www.w3.org/1999/xhtml', 'style')
      style.textContent = content
      parent.appendChild(style)
    }, css)

const getInjectKey = (ext, value) =>
  isUrl(value) ? 'url' : value.endsWith(`.${ext}`) ? 'path' : 'content'

const disableAnimations = `
  *,
  ::before,
  ::after {
    animation-delay: 0s !important;
    transition-delay: 0s !important;
    animation-duration: 0s !important;
    transition-duration: 0s !important;
    transition-property: none !important;
  }
`.trim()

const injectSteps = (page, { mediaType, animations, modules, scripts, styles }) =>
  [
    mediaType && { fn: () => page.emulateMediaType(mediaType), debug: { mediaType } },
    animations === false && {
      fn: () => insertInlineStyle(page, disableAnimations),
      debug: 'disableAnimations'
    },
    modules && {
      fn: () =>
        Promise.all(castArray(modules).map(value => injectScript(page, value, { type: 'module' }))),
      debug: 'modules'
    },
    scripts && {
      fn: () => Promise.all(castArray(scripts).map(value => injectScript(page, value))),
      debug: 'scripts'
    },
    styles && {
      fn: () => Promise.all(castArray(styles).map(style => injectStyle(page, style))),
      debug: 'styles'
    }
  ].filter(Boolean)

const inject = async (page, { timeout, ...opts }) =>
  Promise.all(injectSteps(page, opts).map(({ fn, debug }) => run({ fn: fn(), timeout, debug })))

const skipStep = props => {
  debug(props, { skipped: 'budget' })
  return {
    isFulfilled: false,
    isRejected: true,
    reason: new TimeoutError('No navigation budget left')
  }
}

module.exports = ({ defaultDevice = 'Macbook Pro 13', timeout: globalTimeout, ...deviceOpts }) => {
  const getDevice = createDevices(deviceOpts)
  const { viewport: defaultViewport } = getDevice({ device: defaultDevice })

  const needsViewport = (current, viewport) =>
    !shallowEqualObjects(current, viewport) &&
    (!shallowEqualObjects(defaultViewport, viewport) ||
      Boolean(current?.isMobile) !== Boolean(viewport.isMobile))

  const applyViewport = async (page, viewport) => {
    const screen = trackScreen(page)
    const current = page.viewport()
    if (needsViewport(current, viewport)) {
      screen?.resetScreen()
      await page.setViewport(viewport)
      if (screen) await fitWindow(page, screen)
      return
    }
    let emulated
    if (screen && current && !current.isMobile && !screen.holds(current)) {
      screen.resetScreen()
      emulated = page._client().send(METRICS_OVERRIDE, toMetricsOverride(current))
    }
    await Promise.all([emulated, screen && fitWindow(page, screen)])
  }

  const timeouts = {
    base: (milliseconds = globalTimeout) => Math.round(milliseconds * (2 / 3)),
    action: (milliseconds = globalTimeout) => Math.round(milliseconds * (1 / 11)),
    goto: (milliseconds = globalTimeout) => Math.round(milliseconds * (7 / 8)),
    navigationStep: milliseconds => timeouts.action(timeouts.base(milliseconds)),
    postNavigationStep: milliseconds => timeouts.action(milliseconds)
  }

  const goto = async (
    page,
    {
      abortTypes = [],
      adblock: withAdblock = true,
      animations = false,
      authenticate,
      brandedClientHints = false,
      click,
      colorScheme,
      flattenShadowDOM = false,
      headers: rawHeaders = {},
      hideBlockedFrames = false,
      html,
      idleWaitInBudget = false,
      javascript = true,
      keepLateResponse = false,
      mediaType,
      modules,
      notifications = false,
      postLoadInBudget = false,
      scripts,
      scroll,
      stubImages = false,
      stubStylesheets = false,
      styles,
      timeout,
      timezone,
      url,
      waitForFunction,
      waitForSelector,
      waitForTimeout,
      waitOutsideBudget = false,
      waitUntil = 'auto',
      waitUntilAuto = waitUntilNetworkIdle,
      onPageRequest,
      ...args
    }
  ) => {
    const totalTimeout = timeout || globalTimeout
    const isWaitReserved = waitOutsideBudget && waitForTimeout > 0 && waitForTimeout < totalTimeout
    const reservedWait = isWaitReserved ? waitForTimeout : 0
    const stepsTimeout = totalTimeout - reservedWait
    const baseTimeout = timeouts.base(stepsTimeout)
    const actionTimeout = Math.max(1, timeouts.navigationStep(stepsTimeout))
    const gotoTimeout = Math.max(1, timeouts.goto(baseTimeout))

    const isWaitUntilAuto = waitUntil === 'auto'
    if (isWaitUntilAuto) waitUntil = 'load'

    if (isWaitUntilAuto) networkIdle.track(page)

    const prePromises = []

    if (authenticate) {
      prePromises.push(
        run({
          fn: page.authenticate(authenticate),
          timeout: actionTimeout,
          debug: 'authenticate'
        })
      )
    }

    if (modules || scripts || styles) {
      prePromises.push(
        run({
          fn: page.setBypassCSP(true),
          timeout: actionTimeout,
          debug: 'bypassCSP'
        })
      )
    }

    const abortTypesSet = abortTypes.length > 0 ? new Set(abortTypes) : null

    let abortTypesHandler

    const stopAbortTypes = () => {
      if (!abortTypesHandler) return
      page.off('request', abortTypesHandler)
      abortTypesHandler = undefined
      countAbortTypesGoto(page, -1)
      return releaseRequestInterception(page)
    }

    if (onPageRequest) routePageRequests(page, onPageRequest)

    try {
      if (abortTypes.length > 0) {
        abortTypesHandler = req => {
          if (req.isInterceptResolutionHandled()) return
          const resourceType = req.resourceType()
          const url = truncate(req.url())

          if (!abortTypesSet.has(resourceType)) {
            debug.continue({ url, resourceType })
            return req.continue(
              req.continueRequestOverrides(),
              DEFAULT_INTERCEPT_RESOLUTION_PRIORITY
            )
          }
          if (stubStylesheets && resourceType === 'stylesheet') {
            debug.stub({ url, resourceType })
            return req.respond(emptyStylesheet(req), DEFAULT_INTERCEPT_RESOLUTION_PRIORITY)
          }
          if (stubImages && resourceType === 'image') {
            debug.stub({ url, resourceType })
            return req.respond(emptyImage(req), DEFAULT_INTERCEPT_RESOLUTION_PRIORITY)
          }

          debug.abort({ url, resourceType })
          return req.abort('blockedbyclient', DEFAULT_INTERCEPT_RESOLUTION_PRIORITY)
        }

        page.on('request', abortTypesHandler)
        countAbortTypesGoto(page, 1)
      }

      if (onPageRequest || abortTypesHandler) {
        prePromises.push(
          run({
            fn: page.setRequestInterception(true),
            debug: 'enableInterception'
          }).then(({ isRejected }) => {
            if (isRejected) return stopAbortTypes()
          })
        )
      }

      if (withAdblock) {
        const { autoconsent, engine } = adblock.enableBlockingInPage(
          page,
          actionTimeout,
          () => releaseRequestInterception(page),
          { hideBlockedFrames }
        )
        prePromises.push(
          run({ fn: autoconsent, timeout: actionTimeout, debug: 'autoconsent:setup' }),
          run({ fn: engine, timeout: actionTimeout, debug: 'adblock' })
        )
        prePromises.push(
          run({
            fn: dismiss.setup(page),
            timeout: actionTimeout,
            debug: 'dismiss:setup'
          })
        )
      }

      if (javascript === false) {
        prePromises.push(
          run({
            fn: page.setJavaScriptEnabled(false),
            timeout: actionTimeout,
            debug: { javascript }
          })
        )
      }

      prePromises.push(
        run({
          fn: permissions.setNotifications(page, notifications),
          timeout: actionTimeout,
          debug: { notifications }
        })
      )

      const deviceArgs = {
        headers: rawHeaders,
        device: args.device ?? defaultDevice,
        viewport: args.viewport
      }

      const unsyncedDevice = getDevice(deviceArgs)
      const chromeVersion = await chromeVersionFor(page, {
        deviceUserAgent: unsyncedDevice.userAgent,
        ownUserAgent: rawHeaders['user-agent'],
        actionTimeout
      })

      const device = chromeVersion ? getDevice(deviceArgs, { chromeVersion }) : unsyncedDevice

      if (!isEmpty(device.viewport)) {
        prePromises.push(
          run({
            fn: applyViewport(page, device.viewport),
            timeout: actionTimeout,
            debug: 'viewport'
          })
        )
      }

      const headers = splitHeaders(rawHeaders, device.userAgent)

      if (headers.cookie) {
        const cookies = parseCookies(url, headers.cookie)
        prePromises.push(
          run({
            fn: page.setCookie(...cookies),
            timeout: actionTimeout,
            debug: ['cookies', ...cookies.map(({ name }) => name)]
          })
        )
      }

      setOriginHeaders.watchPlatform(page)

      if (headers.userAgent) {
        prePromises.push(
          run({
            fn: page.setUserAgent({
              userAgent: headers.userAgent,
              ...getClientHints(headers.userAgent, chromeVersion, { brandedClientHints })
            }),
            timeout: actionTimeout,
            debug: { 'user-agent': headers.userAgent }
          })
        )
      }

      if (hasExtraHeaders(headers)) {
        prePromises.push(
          run({
            fn: page.setExtraHTTPHeaders(headers.extra),
            timeout: actionTimeout,
            debug: { headers: Object.keys(headers.extra) }
          })
        )
      }

      prePromises.push(
        run({
          fn: setOriginHeaders(page, url, headers.credentials),
          timeout: actionTimeout,
          debug: { originHeaders: Object.keys(headers.credentials) }
        })
      )

      if (timezone) {
        prePromises.push(
          run({
            fn: page.emulateTimezone(timezone),
            timeout: actionTimeout,
            debug: { timezone }
          })
        )
      }

      const mediaFeatures = getMediaFeatures({ animations, colorScheme })

      if (mediaFeatures.length > 0) {
        prePromises.push(
          run({
            fn: page.emulateMediaFeatures(mediaFeatures),
            timeout: actionTimeout,
            debug: { mediaFeatures: mediaFeatures.map(({ name }) => name) }
          })
        )
      }

      await Promise.all(prePromises)

      let clearStopLoadingTimer = () => {}
      const stopTrackingParsedDocument =
        keepLateResponse && !html ? trackParsedDocument(page) : noParsedDocument
      const navigationStartedAt = performance.now()
      const navigationPromise = html
        ? page.setContent(html, { waitUntil, ...args })
        : (() => {
            const { promise, clear } = stopLoadingOnTimeout(page, gotoTimeout)
            clearStopLoadingTimer = clear
            return Promise.race([page.goto(url, { waitUntil, ...args }), promise])
          })()

      let { value: response, reason: error } = await run({
        fn: navigationPromise,
        timeout: gotoTimeout,
        debug: { fn: html ? 'html' : 'url', waitUntil }
      })
      clearStopLoadingTimer()

      let timeOutsideBudget = 0
      const budgetLeft = budget => timeLeft(budget + timeOutsideBudget, navigationStartedAt)

      const runPostLoad = ({ fn, debug: props }) => {
        const left = postLoadInBudget ? budgetLeft(baseTimeout) : Infinity
        return left <= 0
          ? skipStep(props)
          : run({ fn: fn(), timeout: Math.min(actionTimeout, left), debug: props })
      }

      const parsedResponse = stopTrackingParsedDocument()
      const lateResponse = response ? undefined : parsedResponse
      if (lateResponse) {
        response = lateResponse
        debug('lateResponse', { url: truncate(response.url()), status: response.status() })
      }

      if (withAdblock) {
        await Promise.all([
          runPostLoad({ fn: () => adblock.runAutoConsent(page), debug: 'autoconsent:run' }),
          runPostLoad({ fn: () => dismiss.run(page), debug: 'dismiss:run' })
        ])
        await runPostLoad({ fn: () => adblock.waitForConsent(page), debug: 'autoconsent:close' })
      }

      if (waitForSelector) {
        await run({
          fn: page.waitForSelector(waitForSelector),
          timeout: gotoTimeout,
          debug: { waitForSelector }
        })
      }

      if (waitForFunction) {
        await run({
          fn: page.waitForFunction(waitForFunction),
          timeout: gotoTimeout,
          debug: { waitForFunction }
        })
      }

      const hasNoDocument = response === undefined && !html
      if (waitForTimeout && !(reservedWait && hasNoDocument)) {
        const waitStartedAt = performance.now()
        await setTimeout(waitForTimeout)
        if (reservedWait) timeOutsideBudget = performance.now() - waitStartedAt
      }

      await Promise.all(
        injectSteps(page, { mediaType, animations, modules, scripts, styles }).map(runPostLoad)
      )

      if (click) {
        for (const selector of castArray(click)) {
          await runPostLoad({ fn: () => clickSelector(page, selector), debug: { click: selector } })
        }
      }

      if (scroll) {
        await runPostLoad({
          fn: () => page.$eval(scroll, el => el.scrollIntoView()),
          debug: { scroll }
        })
      }

      const isNetworkIdleSkipped = lateResponse && waitUntilAuto === waitUntilNetworkIdle

      if (isWaitUntilAuto && !isNetworkIdleSkipped) {
        const flattenReserve = postLoadInBudget && flattenShadowDOM ? actionTimeout : 0
        const idleBudget =
          postLoadInBudget || idleWaitInBudget ? baseTimeout - flattenReserve : Infinity
        const idleTimeout = Math.min(gotoTimeout, Math.max(1, budgetLeft(idleBudget)))
        await waitUntilAuto(page, {
          response,
          timeout: idleTimeout,
          isLateResponse: Boolean(lateResponse)
        })
      }

      if (flattenShadowDOM) {
        const { isRejected, reason: flattenError } = await runPostLoad({
          fn: () => page.mainFrame().isolatedRealm().evaluate(inPageFlattenShadowDOM),
          debug: 'flattenShadowDOM'
        })

        if (isRejected) error = error || flattenError
      }

      return { response, device, error }
    } finally {
      await stopAbortTypes()
    }
  }

  goto.getDevice = getDevice
  goto.defaultDevice = defaultDevice
  goto.defaultViewport = defaultViewport
  goto.waitUntilAuto = waitUntilNetworkIdle
  goto.waitForConsent = (page, { timeout, detectFor } = {}) =>
    run({ fn: adblock.waitForConsent(page, { detectFor }), timeout, debug: 'autoconsent:close' })
  goto.timeouts = timeouts
  goto.run = run

  return goto
}

module.exports.parseCookies = parseCookies
module.exports.inject = inject
Object.defineProperty(module.exports, 'timeweb', {
  enumerable: true,
  get: () => require('./timeweb')
})
