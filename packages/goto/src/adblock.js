'use strict'

const { Request } = require('@ghostery/adblocker-puppeteer')
const pTimeout = require('p-timeout').default
const fs = require('fs/promises')
const path = require('path')

const debug = require('debug-logfmt')('browserless:goto:adblock')

const { loadEngine } = require('./engine')

const lazyLoaders = []

const lazy = fn => {
  let p
  const load = () =>
    (p ??= fn().catch(error => {
      p = undefined
      throw error
    }))
  lazyLoaders.push(load)
  return load
}

const autoconsentDir = path.dirname(require.resolve('@duckduckgo/autoconsent'))

const withIsolatedEvaluate = frame =>
  new Proxy(frame, {
    get: (target, property) => {
      if (property === 'evaluate') return (...args) => target.isolatedRealm().evaluate(...args)
      const value = Reflect.get(target, property, target)
      return typeof value === 'function' ? value.bind(target) : value
    }
  })

const HIDDEN_FRAME_ATTRIBUTE = 'data-browserless-blocked-frame'

const FRAME_SOURCES = () =>
  Array.from(
    document.querySelectorAll('iframe[src],iframe[href]'),
    frame => frame.getAttribute('src') || frame.getAttribute('href')
  ).filter(Boolean)

const HIDE_FRAMES = (attribute, sources, ...requested) => {
  const scanned = Array.from(document.querySelectorAll('iframe[src],iframe[href]')).filter(frame =>
    [frame.getAttribute('src'), frame.getAttribute('href')].some(source => sources.includes(source))
  )
  const selector = `[${attribute}]`
  const hide = frame => frame.style.setProperty('display', 'none', 'important')
  const keepHidden = frame => {
    let rehidesLeft = 10
    new window.MutationObserver((_, observer) => {
      const { style } = frame
      const stylesheetWins = style.getPropertyPriority('display') !== 'important'
      if (stylesheetWins || style.getPropertyValue('display') === 'none') return
      hide(frame)
      if (--rehidesLeft === 0) observer.disconnect()
    }).observe(frame, { attributeFilter: ['style'] })
  }
  for (const frame of requested.concat(scanned)) {
    if (!frame[attribute]) {
      keepHidden(frame)
      frame[attribute] = true
    }
    frame.setAttribute(attribute, '')
    hide(frame)
    const root = frame.getRootNode()
    if (!root.adoptedStyleSheets.some(sheet => sheet.cssRules[0]?.selectorText === selector)) {
      const sheet = new window.CSSStyleSheet()
      sheet.replaceSync(`${selector}{display:none!important}`)
      root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet]
    }
  }
}

const closestFrameUrl = frame => {
  for (let current = frame; current; current = current.parentFrame()) {
    const url = current.url()
    if (url) return url
  }
  return ''
}

const matchesAsSubFrame = (engine, url, sourceUrl) =>
  engine.match(Request.fromRawDetails({ url, sourceUrl, type: 'sub_frame' })).match

const collapseBlockedFrames = async (engine, frame) => {
  const sourceUrl = closestFrameUrl(frame)
  const blocked = (await frame.evaluate(FRAME_SOURCES)).filter(url =>
    matchesAsSubFrame(engine, url, sourceUrl)
  )
  if (blocked.length > 0) {
    await frame.evaluate(HIDE_FRAMES, HIDDEN_FRAME_ATTRIBUTE, blocked)
  }
}

const hideFrameElement = async frame => {
  const parent = frame.parentFrame()
  const { backendNodeId } = await parent._client().send('DOM.getFrameOwner', { frameId: frame._id })
  const realm = parent.isolatedRealm()
  const element = await realm.adoptBackendNode(backendNodeId)
  try {
    await realm.evaluate(HIDE_FRAMES, HIDDEN_FRAME_ATTRIBUTE, [], element)
  } finally {
    await element.dispose()
  }
}

const pagesHidingBlockedFrames = new WeakSet()

const isBlockedFrameDocument = (engine, request) => {
  if (request.isInterceptResolutionHandled() || request.resourceType() !== 'document') return false
  const frame = request.frame()
  const parent = frame?.parentFrame()
  return (
    Boolean(parent) &&
    pagesHidingBlockedFrames.has(frame.page()) &&
    matchesAsSubFrame(engine, request.url(), closestFrameUrl(parent))
  )
}

let loadedEngine

const getEngine = lazy(() =>
  loadEngine().then(engine => {
    const { onFrameNavigated, onRequest, removeBlockedFrames } = engine
    engine.onFrameNavigated = frame => onFrameNavigated(withIsolatedEvaluate(frame))
    engine.removeBlockedFrames = frame =>
      pagesHidingBlockedFrames.has(frame.page())
        ? collapseBlockedFrames(engine, frame)
        : removeBlockedFrames.call(engine, frame)
    engine.onRequest = request => {
      if (!isBlockedFrameDocument(engine, request)) return onRequest(request)
      hideFrameElement(request.frame()).catch(() => {})
      request.abort('blockedbyclient', engine.priority)
    }
    engine.on('request-blocked', ({ url }) => debug('block', url))
    engine.on('request-redirected', ({ url }) => debug('redirect', url))
    loadedEngine = engine
    return engine
  })
)

/**
 * autoconsent.playwright.js is the only browser-injectable IIFE bundle in the package.
 * It is not in the package's "exports" map, so pin @duckduckgo/autoconsent with ~ to
 * avoid breakage from internal restructuring on minor/patch bumps.
 */
const getAutoconsentPlaywrightScript = lazy(() =>
  fs.readFile(path.resolve(autoconsentDir, 'autoconsent.playwright.js'), 'utf8')
)

const getAutoconsentRules = lazy(() =>
  fs.readFile(path.resolve(autoconsentDir, '../rules/compact-rules.json'), 'utf8').then(JSON.parse)
)

/* Configuration passed to autoconsent's `initResp` message.
   See https://github.com/duckduckgo/autoconsent/blob/main/docs/api.md */
const autoconsentConfig = Object.freeze({
  /* activate consent rule matching */
  enabled: true,
  /* automatically reject (opt-out) all cookies */
  autoAction: 'optOut',
  /* skip these CMPs even if detected */
  disabledCmps: [],
  /* hide banners early via CSS before detection finishes */
  enablePrehide: true,
  /* apply CSS-only rules that hide popups lacking a reject button */
  enableCosmeticRules: true,
  /* enable rules auto-generated from common CMP patterns */
  enableGeneratedRules: true,
  /* detect CMPs using heuristics when no specific rule matches */
  enableHeuristicDetection: true,
  /* heuristic popup handling when no specific rule matches:
     click reject if present, else acknowledge (ok/got it), else a lone accept */
  heuristicMode: 'tier2',
  /* also wait on DOM mutations (not just polling) to catch late-mounted popups */
  enablePopupMutationObserver: true,
  /* run in the page's main world (false = isolated world) */
  isMainWorld: false,
  /* max ms to keep prehide CSS applied before removing it */
  prehideTimeout: 2000,
  /* how many times to retry CMP detection (~50 ms apart) */
  detectRetries: 20,
  logs: {
    /* CMP detection / opt-out lifecycle events */
    lifecycle: false,
    /* individual rule step execution */
    rulesteps: false,
    /* CMP detection step details */
    detectionsteps: false,
    /* eval snippet calls */
    evals: false,
    /* rule errors */
    errors: false,
    /* background ↔ content-script messages */
    messages: false,
    /* wait/delay step timing */
    waits: false
  }
})

const AUTOCONSENT_WORLD = 'browserless_autoconsent'
const AUTOCONSENT_BINDING = 'browserlessAutoconsentBinding'

const RECEIVE_MESSAGE = `function (message) {
  const receive = Object.prototype.hasOwnProperty.call(window, 'autoconsentReceiveMessage') && window.autoconsentReceiveMessage
  return typeof receive === 'function' ? receive(message) : undefined
}`

const AUTOCONSENT_PENDING_INIT_RESP = 'browserlessAutoconsentPendingInitResp'

const DELIVER_INIT_RESP = `function (initResp) {
  if (!Object.prototype.hasOwnProperty.call(window, '${AUTOCONSENT_PENDING_INIT_RESP}')) return;
  delete window.${AUTOCONSENT_PENDING_INIT_RESP};
  return window.autoconsentReceiveMessage(initResp);
}`

/* autoconsent sends objects through `autoconsentSendMessage`, while the CDP
   binding takes a string under its own name: Chrome re-installs bindings on a
   back/forward cache restore, which must not replace the wrapper.
   The injection runs after the document exists, so `window.<id>` can already
   resolve to a page element: an own `autoconsentReceiveMessage` property keeps
   autoconsent's startup guard from reading `<div id="autoconsentReceiveMessage">`.
   CDP runs the `Runtime.callFunctionOn` that carries `initResp` right behind
   this evaluation, so a first run marks the reply pending and its `init` goes
   out `preinitialized` for Node to skip a second reply. */
const toContentScript = autoconsentScript => `{
  if (!Object.prototype.hasOwnProperty.call(window, 'autoconsentReceiveMessage')) {
    Object.defineProperty(window, 'autoconsentReceiveMessage', { value: undefined, writable: true, configurable: true });
  }
  const firstRun = typeof window.autoconsentReceiveMessage !== 'function';
  let bootstrapping = firstRun;
  window.autoconsentSendMessage = message => window.${AUTOCONSENT_BINDING}(JSON.stringify(
    bootstrapping && message && message.type === 'init' ? Object.assign({}, message, { preinitialized: true }) : message
  ));
  ${autoconsentScript}
  ;bootstrapping = false;
  if (firstRun && typeof window.autoconsentReceiveMessage === 'function') {
    window.${AUTOCONSENT_PENDING_INIT_RESP} = true;
  }
}`

const getContentScript = lazy(() => getAutoconsentPlaywrightScript().then(toContentScript))

const getInitResp = lazy(() =>
  getAutoconsentRules().then(rules => ({
    type: 'initResp',
    config: autoconsentConfig,
    rules: { compact: rules }
  }))
)

const isPopupSelector = selector =>
  typeof selector === 'string' ||
  (Array.isArray(selector) &&
    selector.length > 0 &&
    selector.every(part => typeof part === 'string'))

const collectPopupSelectors = steps => {
  const selectors = []
  const visit = step => {
    if (!step || typeof step !== 'object') return
    if (step.check !== 'none' && isPopupSelector(step.visible)) selectors.push(step.visible)
    if (Array.isArray(step.any)) step.any.forEach(visit)
    if (Array.isArray(step.then)) step.then.forEach(visit)
    if (Array.isArray(step.else)) step.else.forEach(visit)
  }
  for (const step of steps || []) visit(step)
  return selectors
}

const getPopupSelectors = lazy(() =>
  getAutoconsentRules().then(compactRules => {
    const { decodeRules } = require('@duckduckgo/autoconsent')
    return new Map(
      decodeRules(compactRules).map(rule => [rule.name, collectPopupSelectors(rule.detectPopup)])
    )
  })
)

const POPUP_DETECTION_GRACE_MS = 250

const POPUP_CLOSE_POLL_MS = 50

const IS_POPUP_VISIBLE = `function (selectors) {
  const matches = (selector, parent) => {
    if (typeof selector !== 'string') return []
    if (selector.startsWith('xpath/')) {
      const snapshot = document.evaluate(
        selector.slice('xpath/'.length),
        parent,
        null,
        XPathResult.ORDERED_NODE_SNAPSHOT_TYPE,
        null
      )
      const nodes = []
      for (let index = 0; index < snapshot.snapshotLength; index++) {
        nodes.push(snapshot.snapshotItem(index))
      }
      return nodes
    }
    const root = parent.shadowRoot || parent.contentDocument || parent
    if (!root.querySelectorAll) return []
    try {
      return Array.from(root.querySelectorAll(selector))
    } catch {
      return []
    }
  }
  const targeted = selector => {
    if (!Array.isArray(selector)) return matches(selector, document)
    let parent = document
    let found = []
    for (const part of selector) {
      found = matches(part, parent)
      if (found.length === 0) return []
      parent = found[0]
    }
    return found
  }
  const shown = el =>
    !!el &&
    el.nodeType === 1 &&
    el.getClientRects().length > 0 &&
    getComputedStyle(el).visibility !== 'hidden'
  return selectors.some(selector => targeted(selector).some(shown))
}`

const popupProbeShows = response =>
  Boolean(response?.exceptionDetails) || response?.result?.value === true

const createDeferred = () => {
  const deferred = { settled: false }
  deferred.promise = new Promise(resolve => {
    deferred.resolve = () => {
      deferred.settled = true
      resolve()
    }
  })
  return deferred
}

const isPending = deferred => deferred !== undefined && !deferred.settled

const startDetecting = (consent, graceMs = POPUP_DETECTION_GRACE_MS) => {
  consent.detecting = createDeferred()
  consent.detecting.until = Date.now() + graceMs
  setTimeout(consent.detecting.resolve, graceMs)
}

const endsBefore = (deferred, ms) => !isPending(deferred) || deferred.until < Date.now() + ms

const createConsent = () => ({ detecting: undefined, popup: undefined })

const sessions = new WeakMap()

const sessionOf = page => {
  if (!sessions.has(page)) sessions.set(page, { initDone: false })
  return sessions.get(page)
}

const resetConsent = state => {
  state.consent?.detecting?.resolve()
  state.consent?.popup?.resolve()
  state.consent = undefined
}

const waitForPopupHidden = async (client, executionContextId, selectors, timeout) => {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    const visible = await client
      .send('Runtime.callFunctionOn', {
        functionDeclaration: IS_POPUP_VISIBLE,
        executionContextId,
        arguments: [{ value: selectors }],
        returnByValue: true
      })
      .then(popupProbeShows, () => true)
    if (!visible) return
    await new Promise(resolve => setTimeout(resolve, POPUP_CLOSE_POLL_MS))
  }
}

const closePopup = async ({ state, client, executionContextId, cmp, timeout }) => {
  const popup = state.consent?.popup
  if (!popup) return
  const selectors = (await getPopupSelectors().catch(() => new Map())).get(cmp) || []
  if (selectors.length > 0) await waitForPopupHidden(client, executionContextId, selectors, timeout)
  popup.resolve()
}

const waitForConsent = async (page, { detectFor = 0 } = {}) => {
  const consent = sessions.get(page)?.consent
  if (!consent) return
  const detectionMs = Math.max(POPUP_DETECTION_GRACE_MS, detectFor)
  if (!consent.detecting) startDetecting(consent, detectionMs)
  else if (detectFor > 0 && !isPending(consent.popup) && endsBefore(consent.detecting, detectFor)) {
    startDetecting(consent, detectionMs)
  }
  await consent.detecting.promise
  await consent.popup?.promise
}

const AUTOCONSENT_PREHIDE_ID = 'autoconsent-prehide'
const AUTOCONSENT_GLOBAL_PREHIDE =
  '#didomi-popup,.didomi-popup-container,.didomi-popup-notice,.didomi-consent-popup-preferences,#didomi-notice,.didomi-popup-backdrop,.didomi-screen-medium'

/* Mirrors autoconsent's own prehide (`style#autoconsent-prehide`, opacity rule)
   so it lands before the bundle is compiled; autoconsent appends to the same
   element and removes it, and an unclaimed prehide removes itself. */
const toPrehideScript = (selectors, patterned) => `{
  try {
    const receive = Object.prototype.hasOwnProperty.call(window, 'autoconsentReceiveMessage') && window.autoconsentReceiveMessage;
    if (typeof receive !== 'function' && !document.getElementById('${AUTOCONSENT_PREHIDE_ID}')) {
      const selector = [${JSON.stringify(selectors)}]
        .concat(${JSON.stringify(
          patterned
        )}.filter(([pattern]) => window.location.href.match(pattern)).map(([, patternSelectors]) => patternSelectors))
        .join(',');
      const css = ':is(' + selector + ') { opacity: 0 !important; z-index: -1 !important; pointer-events: none !important; } ';
      const style = document.createElement('style');
      style.id = '${AUTOCONSENT_PREHIDE_ID}';
      style.innerText = css;
      const append = () => (document.head || document.documentElement).appendChild(style);
      if (document.head || document.documentElement) append();
      else document.addEventListener('DOMContentLoaded', append, { once: true });
      setTimeout(() => { if (style.innerText === css) style.remove(); }, ${
        autoconsentConfig.prehideTimeout
      });
    }
  } catch {}
}`

const getPrehideScript = lazy(() =>
  getAutoconsentRules().then(compactRules => {
    const { decodeRules } = require('@duckduckgo/autoconsent')
    const topFrameRules = decodeRules(compactRules).filter(
      rule => rule.prehideSelectors?.length && rule.runContext?.main !== false
    )
    const selectors = topFrameRules
      .filter(rule => !rule.runContext?.urlPattern)
      .flatMap(rule => rule.prehideSelectors)
    const patterned = topFrameRules
      .filter(rule => rule.runContext?.urlPattern)
      .map(rule => [rule.runContext.urlPattern, rule.prehideSelectors.join(',')])
    return toPrehideScript([AUTOCONSENT_GLOBAL_PREHIDE, ...selectors].join(','), patterned)
  })
)

const injectContentScript = async (client, frameId, contentScript, prehideScript) => {
  const [{ executionContextId }, initResp] = await Promise.all([
    client.send('Page.createIsolatedWorld', { frameId, worldName: AUTOCONSENT_WORLD }),
    getInitResp()
  ])
  const prehide =
    prehideScript &&
    client
      .send('Runtime.evaluate', { expression: prehideScript, contextId: executionContextId })
      .catch(() => {})
  const evaluation = client.send('Runtime.evaluate', {
    expression: contentScript,
    contextId: executionContextId
  })
  const initialization = client
    .send('Runtime.callFunctionOn', {
      functionDeclaration: DELIVER_INIT_RESP,
      executionContextId,
      arguments: [{ value: initResp }]
    })
    .catch(() => {})
  const [result] = await Promise.all([evaluation, prehide, initialization])
  return result
}

const parseMessage = payload => {
  try {
    const message = JSON.parse(payload)
    return message && typeof message === 'object' ? message : undefined
  } catch {}
}

const sendMessage = (client, executionContextId, message) =>
  client
    .send('Runtime.callFunctionOn', {
      functionDeclaration: RECEIVE_MESSAGE,
      executionContextId,
      arguments: [{ value: message }],
      awaitPromise: true,
      returnByValue: true
    })
    .catch(() => {})

const onMessage = async ({ page, state, client, executionContextId, message, timeout }) => {
  switch (message.type) {
    case 'init': {
      state.initDone = true
      state.consent ??= createConsent()
      if (message.preinitialized) return
      return sendMessage(client, executionContextId, await getInitResp())
    }

    case 'eval': {
      let result = false
      try {
        result = await pTimeout(page.evaluate(message.code), { milliseconds: timeout })
      } catch {}
      return sendMessage(client, executionContextId, { type: 'evalResp', id: message.id, result })
    }

    case 'cmpDetected': {
      debug(message.type, { cmp: message.cmp })
      const { consent } = state
      if (!consent || isPending(consent.detecting)) break
      startDetecting(consent)
      break
    }

    case 'popupFound': {
      debug(message.type, { cmp: message.cmp })
      const { consent } = state
      if (!consent) break
      if (!isPending(consent.popup)) consent.popup = createDeferred()
      consent.detecting?.resolve()
      break
    }

    case 'autoconsentDone':
      debug(message.type, { cmp: message.cmp })
      return closePopup({ state, client, executionContextId, cmp: message.cmp, timeout })

    case 'optOutResult':
      debug(message.type, { result: message.result })
      if (!message.result) state.consent?.popup?.resolve()
      break

    case 'autoconsentError':
      debug(message.type, { details: message.details })
      break
  }
}

const listenUntilClose = (page, client, listeners) => {
  const detach = () => {
    page.off('close', detach)
    for (const [event, handler] of listeners) client.off(event, handler)
  }
  for (const [event, handler] of listeners) client.on(event, handler)
  page.on('close', detach)
  return detach
}

const warmup = async () => {
  await Promise.all(lazyLoaders.map(load => load()))
}

const createAutoConsent = async (page, state, client, timeout) => {
  const topFrameContexts = new Set()
  state.initDone = false
  state.injection = undefined

  const detach = listenUntilClose(page, client, [
    [
      'Runtime.executionContextCreated',
      ({ context }) => {
        const isTopFrame = context.auxData?.frameId === page.mainFrame()._id
        if (context.name === AUTOCONSENT_WORLD) {
          if (isTopFrame) topFrameContexts.add(context.id)
        } else if (context.auxData?.isDefault && isTopFrame && state.script) {
          state.injection = injectContentScript(
            client,
            context.auxData.frameId,
            state.script,
            state.prehideScript
          ).then(
            ({ exceptionDetails }) => !exceptionDetails,
            error => {
              debug('autoconsent:inject:error', { message: error.message })
              return false
            }
          )
        }
      }
    ],
    [
      'Runtime.executionContextsCleared',
      () => {
        topFrameContexts.clear()
        resetConsent(state)
        state.initDone = false
        state.injection = undefined
      }
    ],
    [
      'Runtime.bindingCalled',
      ({ name, payload, executionContextId }) => {
        if (name !== AUTOCONSENT_BINDING || !topFrameContexts.has(executionContextId)) return
        const message = parseMessage(payload)
        if (message) {
          onMessage({ page, state, client, executionContextId, message, timeout }).catch(error =>
            debug('autoconsent:error', { message: error.message })
          )
        }
      }
    ]
  ])

  state.detach = detach

  try {
    const [contentScript, prehideScript] = await Promise.all([
      getContentScript(),
      getPrehideScript().catch(error => {
        debug('autoconsent:prehide:error', { message: error.message })
      }),
      getInitResp()
    ])
    state.prehideScript = prehideScript
    await client.send('Runtime.addBinding', {
      name: AUTOCONSENT_BINDING,
      executionContextName: AUTOCONSENT_WORLD
    })
    state.script = contentScript
  } catch (error) {
    detach()
    throw error
  }
}

/* Puppeteer swaps the page to a new CDP session when a prerendered page is
   activated, so listeners and the binding follow the session, not the page. */
const setupAutoConsent = (page, timeout) => {
  const client = page._client()
  const state = sessionOf(page)
  state.timeout = timeout
  if (state.client !== client) {
    state.detach?.()
    state.client = client
    state.setup = createAutoConsent(page, state, client, timeout).catch(error => {
      if (state.client === client) {
        state.client = undefined
        state.setup = undefined
      }
      throw error
    })
  }
  return state.setup
}

/* `Page.createIsolatedWorld` returns the document's existing autoconsent world
   when there is one, where autoconsent's own guard skips a second instance. */
const runAutoConsent = async page => {
  const state = sessions.get(page)
  if (!state) return
  if (state.setup && page._client() !== state.client) await setupAutoConsent(page, state.timeout)
  if (state.initDone || !state.script) return
  if (await state.injection) return
  return injectContentScript(
    page._client(),
    page.mainFrame()._id,
    state.script,
    state.prehideScript
  )
}

const isBlockingInPage = page => loadedEngine?.isBlockingEnabled(page) === true

const enableBlockingInPage = (
  page,
  timeout,
  onEnableFailed,
  { hideBlockedFrames = false } = {}
) => {
  getAutoconsentRules().catch(() => {})

  if (hideBlockedFrames) pagesHidingBlockedFrames.add(page)
  else pagesHidingBlockedFrames.delete(page)

  page.disableAdblock = () =>
    getEngine()
      .then(engine => engine.disableBlockingInPage(page, { keepRequestInterception: true }))
      .then(() => debug('disabled'))
      .catch(() => {})

  return {
    autoconsent: setupAutoConsent(page, timeout),
    engine: getEngine().then(engine =>
      engine.enableBlockingInPage(page).catch(async error => {
        await engine.disableBlockingInPage(page, { keepRequestInterception: true }).catch(() => {})
        await onEnableFailed()
        throw error
      })
    )
  }
}

module.exports = {
  enableBlockingInPage,
  isBlockingInPage,
  runAutoConsent,
  waitForConsent,
  waitForPopupHidden,
  warmup,
  toPrehideScript,
  AUTOCONSENT_WORLD,
  AUTOCONSENT_BINDING
}
