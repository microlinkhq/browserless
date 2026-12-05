'use strict'

const { shallowEqualObjects } = require('shallow-equal')
const { setTimeout } = require('node:timers/promises')
const createDevices = require('@browserless/devices')
const { syncChromeVersion } = createDevices
const toughCookie = require('tough-cookie')
const pReflect = require('p-reflect')
const pTimeout = require('p-timeout')
const isUrl = require('is-url-http')

const { DEFAULT_INTERCEPT_RESOLUTION_PRIORITY, CDPSessionEvent } = require('puppeteer')

const { getClientHints } = require('./client-hints')
const networkIdle = require('./network-idle')
const adblock = require('./adblock')
const dismiss = require('./dismiss')
const removeConsent = require('./remove-consent')
const permissions = require('./permissions')
const { getScreen } = require('./screen')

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

const truncate = (str, n = 80) => (str.length > n ? str.substr(0, n - 1) + '…' : str)

const isEmpty = val => val == null || !(Object.keys(val) || val).length

const chromeVersionCache = new WeakMap()

const chromeVersionFromBrowser = async (page, timeout) => {
  try {
    const browser = page.browser()
    if (chromeVersionCache.has(browser)) return chromeVersionCache.get(browser)
    const lookup = browser.version().catch(() => {})
    const raw = await (timeout ? pTimeout(lookup, timeout).catch(() => {}) : lookup)
    const version = raw?.match(/^(?:Headless)?Chrome\/([\d.]+)/)?.[1]
    if (version || timeout) chromeVersionCache.set(browser, version)
    return version
  } catch {
    return undefined
  }
}

const PORTRAIT = { angle: 0, type: 'portraitPrimary' }
const LANDSCAPE = { angle: 90, type: 'landscapePrimary' }

const METRICS_OVERRIDE = 'Emulation.setDeviceMetricsOverride'

const NETWORK_IDLE_TIME = 500
const NETWORK_IDLE_CONCURRENCY = 2

const screensByConnection = new WeakMap()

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
  const rawSend = connection._rawSend
  if (typeof rawSend !== 'function') return undefined
  const screens = new Map()
  const send = (callbacks, method, params, sessionId, options) => {
    const scopeId =
      method === METRICS_OVERRIDE && sessionId
        ? screenScope(connection, screens, sessionId)
        : undefined
    return rawSend.call(
      connection,
      callbacks,
      method,
      scopeId === undefined ? params : withScreen(screens, scopeId, params),
      sessionId,
      options
    )
  }
  try {
    connection._rawSend = send
  } catch {
    return undefined
  }
  return screens
}

const interceptMetricsOverrides = connection => {
  if (!screensByConnection.has(connection)) {
    screensByConnection.set(connection, patchRawSend(connection))
  }
  return screensByConnection.get(connection)
}

const trackScreen = page => {
  const client = page._client()
  const connection = typeof client.connection === 'function' ? client.connection() : undefined
  if (!connection) return undefined
  const screens = interceptMetricsOverrides(connection)
  if (!screens) return undefined
  const tab = client.parentSession() ?? client
  const isFirstNavigation = !screens.has(tab.id())
  if (isFirstNavigation) {
    screens.set(tab.id(), undefined)
    tab.once(CDPSessionEvent.Disconnected, () => screens.delete(tab.id()))
  }
  return { isFirstNavigation, resetScreen: () => screens.set(tab.id(), undefined) }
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

const parseCookiesWithJar = (url, str) => {
  const jar = new toughCookie.CookieJar(undefined, { rejectPublicSuffixes: false })

  return str.split(';').reduce((acc, cookieStr) => {
    const cookie = jar.setCookieSync(cookieStr.trim(), url)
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
  const result = await pReflect(timeout ? pTimeout(fn, timeout) : fn)
  const errorProps = result.isRejected ? { error: result.reason.message || result.reason } : {}
  duration(props, errorProps)
  return result
}

const stopLoadingOnTimeout = (page, timeout) => {
  let timeoutId

  return {
    promise: new Promise(resolve => {
      timeoutId = globalThis.setTimeout(() => {
        // resolve with `undefined` (no navigation response): `pReflect` would
        // otherwise leak its `{ isFulfilled, value, ... }` settlement object as
        // the race winner, which downstream treats as an HTTPResponse.
        pReflect(page._client().send('Page.stopLoading')).then(() => resolve())
      }, timeout)

      if (typeof timeoutId.unref === 'function') timeoutId.unref()
    }),
    clear: () => {
      if (timeoutId) clearTimeout(timeoutId)
    }
  }
}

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
  const chunks = str.split(';')
  const cookies = new Array(chunks.length)
  let index = 0

  for (const chunk of chunks) {
    const cookieStr = chunk.trim()

    if (cookieStr.length === 0) {
      return parseCookiesWithJar(url, str)
    }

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

const isolatedRealm = page =>
  typeof page.mainFrame === 'function' ? page.mainFrame().isolatedRealm() : page

const insertInlineStyle = (page, css) =>
  isolatedRealm(page).evaluate(content => {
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

const inject = async (page, { timeout, mediaType, animations, modules, scripts, styles }) => {
  const postPromises = []

  if (mediaType) {
    postPromises.push(
      run({
        fn: page.emulateMediaType(mediaType),
        timeout,
        debug: { mediaType }
      })
    )
  }

  if (animations === false) {
    postPromises.push(
      run({
        fn: insertInlineStyle(page, disableAnimations),
        timeout,
        debug: 'disableAnimations'
      })
    )
  }

  if (modules) {
    postPromises.push(
      run({
        fn: Promise.all(
          castArray(modules).map(value => injectScript(page, value, { type: 'module' }))
        ),
        timeout,
        debug: 'modules'
      })
    )
  }

  if (scripts) {
    postPromises.push(
      run({
        fn: Promise.all(castArray(scripts).map(value => injectScript(page, value))),
        timeout,
        debug: 'scripts'
      })
    )
  }

  if (styles) {
    postPromises.push(
      run({
        fn: Promise.all(castArray(styles).map(style => injectStyle(page, style))),
        timeout,
        debug: 'styles'
      })
    )
  }

  return Promise.all(postPromises)
}

module.exports = ({ defaultDevice = 'Macbook Pro 13', timeout: globalTimeout, ...deviceOpts }) => {
  const getDevice = createDevices(deviceOpts)
  const { viewport: defaultViewport } = getDevice.findDevice(defaultDevice)

  const needsViewport = (current, viewport) =>
    !shallowEqualObjects(current, viewport) &&
    (!shallowEqualObjects(defaultViewport, viewport) ||
      Boolean(current?.isMobile) !== Boolean(viewport.isMobile))

  const applyViewport = async (page, viewport) => {
    const screen = trackScreen(page)
    const current = page.viewport()
    if (needsViewport(current, viewport)) {
      screen?.resetScreen()
      return page.setViewport(viewport)
    }
    if (!screen?.isFirstNavigation || !current || current.isMobile) return
    return page._client().send(METRICS_OVERRIDE, toMetricsOverride(current))
  }

  const timeouts = {
    base: (milliseconds = globalTimeout) => Math.round(milliseconds * (2 / 3)),
    action: (milliseconds = globalTimeout) => Math.round(milliseconds * (1 / 11)),
    goto: (milliseconds = globalTimeout) => Math.round(milliseconds * (7 / 8))
  }

  // related https://github.com/puppeteer/puppeteer/issues/1353
  const _waitUntilAuto = (page, { timeout, credit = true }) => {
    const served = credit ? networkIdle.quietFor(page) : 0
    const remaining = Math.max(0, NETWORK_IDLE_TIME - served)

    return run({
      fn: (async () => {
        // Puppeteer restarts its timer with the same idleTime after inflight
        // exceeds concurrency. If the tracker reset while that call was
        // pending, the leftover remainder is not a full window — ask again.
        let left = remaining
        while (true) {
          const since = page[networkIdle.STATE]?.quietSince
          await page.waitForNetworkIdle({
            idleTime: left,
            concurrency: NETWORK_IDLE_CONCURRENCY
          })
          if (page[networkIdle.STATE]?.quietSince === since) return
          left = Math.max(0, NETWORK_IDLE_TIME - networkIdle.quietFor(page))
        }
      })(),
      debug: { fn: 'waitUntilAuto:networkIdle', served, remaining },
      timeout
    })
  }

  const goto = async (
    page,
    {
      abortTypes = [],
      adblock: withAdblock = true,
      animations = false,
      authenticate,
      click,
      colorScheme,
      flattenShadowDOM = false,
      headers: rawHeaders = {},
      html,
      javascript = true,
      mediaType,
      modules,
      notifications = false,
      removeConsent: withRemoveConsent = false,
      scripts,
      scroll,
      stubStylesheets = false,
      styles,
      timeout,
      timezone,
      url,
      waitForFunction,
      waitForSelector,
      waitForTimeout,
      waitUntil = 'auto',
      waitUntilAuto = _waitUntilAuto,
      onPageRequest,
      ...args
    }
  ) => {
    const baseTimeout = timeouts.base(timeout || globalTimeout)
    const actionTimeout = timeouts.action(baseTimeout)
    const gotoTimeout = timeouts.goto(baseTimeout)

    const isWaitUntilAuto = waitUntil === 'auto'
    if (isWaitUntilAuto) waitUntil = 'load'

    // Attached before navigation so the idle window is measured from when the
    // page actually went quiet, rather than from whenever `waitUntilAuto` is
    // reached. Idempotent, so a reused page keeps one tracker and its history.
    if (isWaitUntilAuto) networkIdle.track(page, { concurrency: NETWORK_IDLE_CONCURRENCY })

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

    const requestHandlers = []
    let abortTypesHandler
    let disableInterceptionForAbortTypes = false

    if (onPageRequest) {
      const onPageRequestHandler = req => onPageRequest(req, page)
      page.on('request', onPageRequestHandler)
      requestHandlers.push(onPageRequestHandler)
    }

    if (abortTypes.length > 0) {
      abortTypesHandler = req => {
        if (req.isInterceptResolutionHandled()) return
        const resourceType = req.resourceType()
        const url = truncate(req.url())

        if (!abortTypesSet.has(resourceType)) {
          debug.continue({ url, resourceType })
          return req.continue(req.continueRequestOverrides(), DEFAULT_INTERCEPT_RESOLUTION_PRIORITY)
        }
        if (stubStylesheets && resourceType === 'stylesheet') {
          debug.stub({ url, resourceType })
          return req.respond(emptyStylesheet(req), DEFAULT_INTERCEPT_RESOLUTION_PRIORITY)
        }

        debug.abort({ url, resourceType })
        return req.abort('blockedbyclient', DEFAULT_INTERCEPT_RESOLUTION_PRIORITY)
      }

      page.on('request', abortTypesHandler)
      requestHandlers.push(abortTypesHandler)
    }

    if (requestHandlers.length > 0) {
      prePromises.push(
        run({
          fn: page.setRequestInterception(true),
          debug: 'enableInterception'
        }).then(result => {
          // If interception setup fails, remove handlers to avoid keeping dead listeners.
          if (result.isRejected) {
            requestHandlers.forEach(handler => page.off('request', handler))
          } else if (abortTypesHandler && !withAdblock && !onPageRequest) {
            disableInterceptionForAbortTypes = true
          }
          return result
        })
      )
    }

    if (withAdblock) {
      prePromises.push(...adblock.enableBlockingInPage(page, run, actionTimeout))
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

    const device = getDevice({
      headers: rawHeaders,
      device: args.device ?? defaultDevice,
      viewport: args.viewport
    })

    if (device.userAgent && !rawHeaders['user-agent']) {
      device.userAgent = rawHeaders['user-agent'] = syncChromeVersion(
        device.userAgent,
        (await chromeVersionFromBrowser(page)) || getDevice.chromeVersion
      )
    }

    if (!isEmpty(device.viewport)) {
      prePromises.push(
        run({
          fn: applyViewport(page, device.viewport),
          timeout: actionTimeout,
          debug: 'viewport'
        })
      )
    }

    // sec-fetch-* headers are per-request metadata the browser computes
    // automatically (same-origin vs cross-site, navigation vs subresource, etc.).
    // setExtraHTTPHeaders would stamp a single static value on every request,
    // overriding Chrome's correct per-request values for cross-origin sub-resources.
    const headers = {}
    for (const key of Object.keys(rawHeaders)) {
      if (!key.startsWith('sec-fetch-')) headers[key] = rawHeaders[key]
    }

    const headersKeys = Object.keys(headers)

    if (headersKeys.length > 0) {
      const cookie = headers.cookie
      const userAgent = headers['user-agent']

      if (cookie) {
        const cookies = parseCookies(url, cookie)
        prePromises.push(
          run({
            fn: page.setCookie(...cookies),
            timeout: actionTimeout,
            debug: ['cookies', ...cookies.map(({ name }) => name)]
          })
        )
      }

      if (userAgent) {
        const versionTimeout = Math.round(actionTimeout / 2)
        prePromises.push(
          run({
            fn: chromeVersionFromBrowser(page, versionTimeout).then(browserVersion =>
              page.setUserAgent({ userAgent, ...getClientHints(userAgent, browserVersion) })
            ),
            timeout: actionTimeout,
            debug: { 'user-agent': userAgent }
          })
        )
      }

      if (cookie) {
        const httpHeaders = {}
        const httpHeadersKeys = []

        for (const key of headersKeys) {
          if (key === 'cookie') continue
          httpHeaders[key] = headers[key]
          httpHeadersKeys.push(key)
        }

        if (httpHeadersKeys.length > 0) {
          prePromises.push(
            run({
              fn: page.setExtraHTTPHeaders(httpHeaders),
              timeout: actionTimeout,
              debug: { headers: httpHeadersKeys }
            })
          )
        }
      } else if (!(userAgent && headersKeys.length === 1)) {
        prePromises.push(
          run({
            fn: page.setExtraHTTPHeaders(headers),
            timeout: actionTimeout,
            debug: { headers: headersKeys }
          })
        )
      }
    }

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

    try {
      await Promise.all(prePromises)

      let clearStopLoadingTimer = () => {}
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

      if (withAdblock) {
        await Promise.all([
          run({
            fn: adblock.runAutoConsent(page),
            timeout: actionTimeout,
            debug: 'autoconsent:run'
          }),
          run({
            fn: dismiss.run(page),
            timeout: actionTimeout,
            debug: 'dismiss:run'
          })
        ])
        await run({
          fn: adblock.waitForConsent(page),
          timeout: actionTimeout,
          debug: 'autoconsent:close'
        })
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

      if (waitForTimeout) {
        await setTimeout(waitForTimeout)
      }

      await inject(page, {
        timeout: actionTimeout,
        mediaType,
        animations,
        modules,
        scripts,
        styles
      })

      if (click) {
        for (const selector of castArray(click)) {
          await run({
            fn: page.click(selector),
            timeout: actionTimeout,
            debug: { click: selector }
          })
        }
      }

      if (scroll) {
        await run({
          fn: page.$eval(scroll, el => el.scrollIntoView()),
          timeout: actionTimeout,
          debug: { scroll }
        })
      }

      if (isWaitUntilAuto) {
        await waitUntilAuto(page, { response, timeout: gotoTimeout })
      }

      if (withRemoveConsent) {
        await run({
          fn: removeConsent(page),
          timeout: actionTimeout,
          debug: 'removeConsent'
        })
      }

      if (flattenShadowDOM) {
        const isolatedRealm = page.mainFrame().isolatedRealm()
        const { isRejected, reason: flattenError } = await run({
          fn: isolatedRealm.evaluate(() => {
            ;(function flatten (root) {
              const replaceSlot = (slot, nodes) => {
                const parent = slot.parentNode
                if (!parent) return
                for (const node of nodes) parent.insertBefore(node, slot)
                slot.remove()
              }

              const flattenNode = node => {
                if (node.nodeType !== window.Node.ELEMENT_NODE) return
                if (node.shadowRoot) flattenElement(node)
                flattenChildren(node)
              }

              const flattenChildren = root => {
                for (const el of root.querySelectorAll('*')) {
                  if (el.shadowRoot) flattenElement(el)
                  if (el.localName !== 'slot') continue

                  const slot = el
                  const nodes = slot.assignedNodes({ flatten: true })
                  if (nodes.length > 0) {
                    const clones = nodes.map(node => {
                      flattenNode(node)
                      return node.cloneNode(true)
                    })

                    replaceSlot(slot, clones)
                  } else {
                    const fallback = [...slot.childNodes]
                    fallback.forEach(flattenNode)
                    if (fallback.length > 0) {
                      replaceSlot(
                        slot,
                        fallback.map(n => n.cloneNode(true))
                      )
                    } else slot.remove()
                  }
                }
              }

              const flattenElement = el => {
                flattenChildren(el.shadowRoot)
                el.innerHTML = el.shadowRoot.innerHTML
              }

              flattenChildren(root)
            })(document.body)
          }),
          timeout: actionTimeout,
          debug: 'flattenShadowDOM'
        })

        if (isRejected) error = error || flattenError || new Error('flattenShadowDOM failed')
      }

      return { response, device, error }
    } finally {
      if (abortTypesHandler) page.off('request', abortTypesHandler)
      if (disableInterceptionForAbortTypes) {
        await pReflect(page.setRequestInterception(false))
      }
    }
  }

  goto.getDevice = getDevice
  goto.defaultDevice = defaultDevice
  goto.devices = getDevice.devices
  goto.findDevice = getDevice.findDevice
  goto.deviceDescriptors = getDevice.deviceDescriptors
  goto.defaultViewport = defaultViewport
  goto.waitUntilAuto = _waitUntilAuto
  goto.waitForConsent = (page, { timeout, detectFor } = {}) =>
    run({ fn: adblock.waitForConsent(page, { detectFor }), timeout, debug: 'autoconsent:close' })
  goto.timeouts = timeouts
  goto.run = run

  return goto
}

module.exports.parseCookies = parseCookies
module.exports.inject = inject
