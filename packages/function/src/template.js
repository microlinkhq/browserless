'use strict'

const { receiveProtocolNames } = require('./protocol-error')
const walk = require('acorn-walk')
const acorn = require('acorn')

let cachedCode
let cachedAst
const parse = code => {
  if (code === cachedCode) return cachedAst
  const ast = acorn.parse(code, { ecmaVersion: 2023, sourceType: 'module' })
  cachedCode = code
  cachedAst = ast
  return ast
}

const propertyName = node => {
  if (node.computed) {
    return node.property.type === 'Literal' ? node.property.value : undefined
  }
  return node.property.name
}

const isUsingName = (code, name) => {
  const ast = parse(code)
  let result = false

  walk.simple(ast, {
    ObjectPattern (node) {
      for (const prop of node.properties) {
        if (prop.type === 'Property' && prop.key.name === name) result = true
        if (prop.type === 'RestElement' && prop.argument.name === name) result = true
      }
    },
    MemberExpression (node) {
      if (node.property.name === name || node.property.value === name) result = true
    }
  })

  return result
}

const isUsingPage = code => isUsingName(code, 'page')
const isUsingResponse = code => isUsingName(code, 'response')

const addRenamedPageBindings = (pattern, pageNames) => {
  for (const prop of pattern.properties) {
    if (prop.type === 'Property' && prop.key.name === 'page' && prop.value.type === 'Identifier') {
      pageNames.add(prop.value.name)
    }
  }
}

const memberAccessOf = code => {
  const ast = parse(code)
  const pageNames = new Set(['page'])
  const names = new Set()
  let escapes = false

  const markAccess = name => {
    if (name == null) escapes = true
    else names.add(name)
  }

  const isPageBinding = (node, parent) =>
    parent?.type === 'Property' &&
    parent.key.name === 'page' &&
    (parent.key === node || parent.value === node)

  walk.ancestor(ast, {
    ObjectPattern (node) {
      addRenamedPageBindings(node, pageNames)
    },
    RestElement (node) {
      if (node.argument.name === 'page') escapes = true
    },
    Identifier (node, ancestors) {
      if (!pageNames.has(node.name)) return
      const parent = ancestors[ancestors.length - 2]
      if (isPageBinding(node, parent)) return
      if (parent?.type === 'MemberExpression' && parent.object === node) {
        markAccess(propertyName(parent))
        return
      }
      escapes = true
    },
    MemberExpression (node, ancestors) {
      if (propertyName(node) !== 'page') return
      const parent = ancestors[ancestors.length - 2]
      if (parent?.type === 'MemberExpression' && parent.object === node) {
        markAccess(propertyName(parent))
        return
      }
      escapes = true
    }
  })

  return { escapes, names: [...names] }
}

const pageAccessOf = (code, usesPage = isUsingPage(code)) => ({
  usesPage,
  usesResponse: isUsingResponse(code),
  ...memberAccessOf(code)
})

const needsBrowserFor = ({ usesPage, usesResponse, escapes, names }, extendPage) => {
  if (!usesPage) return false
  if (usesResponse || escapes) return true
  const stubs = new Set(Object.keys(extendPage || {}))
  return names.length === 0 || names.some(name => !stubs.has(name))
}

const needsBrowser = (code, extendPage, usesPage = isUsingPage(code)) =>
  usesPage ? needsBrowserFor(pageAccessOf(code, usesPage), extendPage) : false

const literalName = node => {
  if (!node) return
  if (node.type === 'Identifier') return node.name
  if (node.type === 'Literal') return node.value
}

const collectKeys = (node, keys = new Set()) => {
  if (!node) return keys
  if (node.type === 'ArrayExpression') {
    for (const el of node.elements) collectKeys(el, keys)
    return keys
  }
  if (node.type !== 'ObjectExpression') return keys
  for (const prop of node.properties) {
    if (prop.type === 'SpreadElement') {
      collectKeys(prop.argument, keys)
      continue
    }
    if (prop.type !== 'Property') continue
    const name = !prop.computed || prop.key.type === 'Literal' ? literalName(prop.key) : undefined
    if (name != null) keys.add(name)
    collectKeys(prop.value, keys)
  }
  return keys
}

const isPageObject = (node, pageNames) => {
  if (node.type === 'Identifier') return pageNames.has(node.name)
  return node.type === 'MemberExpression' && propertyName(node) === 'page'
}

/**
 * Page method names and calls in `code`. Includes renamed bindings
 * (`{ page: p } => p.extract(...)`) and `obj.page.extract(...)`.
 * `keys` are nested object-literal keys on the call arguments.
 */
const inspect = code => {
  const ast = parse(code)
  const pageNames = new Set(['page'])
  const methods = new Set()
  const calls = []

  walk.ancestor(ast, {
    ObjectPattern (node) {
      addRenamedPageBindings(node, pageNames)
    },
    CallExpression (node) {
      const callee = node.callee
      if (callee.type !== 'MemberExpression' || !isPageObject(callee.object, pageNames)) return
      const method = propertyName(callee)
      if (method == null) return
      methods.add(method)
      const keys = new Set()
      for (const arg of node.arguments) collectKeys(arg, keys)
      calls.push({ method, keys })
    },
    MemberExpression (node, ancestors) {
      const parent = ancestors[ancestors.length - 2]
      if (parent?.type === 'CallExpression' && parent.callee === node) return
      if (!isPageObject(node.object, pageNames)) return
      const method = propertyName(node)
      if (method != null) methods.add(method)
    }
  })

  return { methods, calls }
}

const asAsyncExpr = src => (/^async\s/.test(src) ? src : `async ${src}`)

const stringifyFn = fn => {
  const src = fn.toString().trim().replace(/;$/, '')
  if (/^(?:async\s+)?function[\s*(]/.test(src)) return asAsyncExpr(src)
  if (/^(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/.test(src)) {
    if (/\bthis\b/.test(src)) {
      throw new TypeError('extendPage arrow functions cannot use `this`; use a function')
    }
    return asAsyncExpr(src)
  }
  const paren = src.indexOf('(')
  if (paren === -1) throw new TypeError('extendPage function could not be inlined')
  return asAsyncExpr(`function ${src.slice(paren)}`)
}

const applyExtendPage = (extendPage = {}) => {
  const jsonKeys = []
  const fnLines = []
  for (const [name, value] of Object.entries(extendPage)) {
    if (typeof value === 'function') {
      fnLines.push(`page[${JSON.stringify(name)}] = ${stringifyFn(value)}`)
    } else {
      jsonKeys.push(name)
    }
  }
  const lines = []
  if (jsonKeys.length) {
    lines.push(`for (const name of ${JSON.stringify(jsonKeys)}) {
        const value = pageValues[name]
        page[name] = async () => value
      }`)
  }
  lines.push(...fnLines)
  return lines.join('\n      ')
}

const exposedHost = (hostPage, extendPage) => {
  if (!hostPage) return
  if (typeof hostPage !== 'object' || Array.isArray(hostPage)) {
    throw new TypeError('Expected `hostPage` to be an object of functions')
  }
  const covered = new Set(Object.keys(extendPage || {}))
  const host = {}
  for (const [name, value] of Object.entries(hostPage)) {
    if (typeof value !== 'function') {
      throw new TypeError(`Expected hostPage.${name} to be a function`)
    }
    // Assignment through this name sets [[Prototype]] instead of an own method.
    if (name === '__proto__') {
      throw new TypeError('Expected hostPage.__proto__ not to be a method name')
    }
    if (!covered.has(name)) host[name] = value
  }
  return Object.keys(host).length ? host : undefined
}

const applyHostPage = (hostPage, extendPage) =>
  Object.keys(exposedHost(hostPage, extendPage) || {})
    .map(
      name =>
        `page[${JSON.stringify(name)}] = (...args) => globalThis.__isolated_host(${JSON.stringify(
          name
        )}, args)`
    )
    .join('\n      ')

// _response is a plain JSON object serialized via isolated-function;
// wrap each value as a method to match Puppeteer's HTTPResponse API.
const withResponse = `
  const { _response: _r, pageValues, targetId: _t, strictTarget: _s, _viewport, args, ...rest } = opts
  const response = _r
    ? Object.fromEntries(Object.entries(_r).map(([k, v]) => [k, () => v]))
    : undefined
  const { device: _d, ...userArgs } = args || {}
  const toInput = runtime => ({ ...runtime, ...rest, ...userArgs, ...runtime, url })`

const normalizeOpts = (code, usesPageOrOpts) => {
  if (usesPageOrOpts && typeof usesPageOrOpts === 'object') {
    const extendPage = usesPageOrOpts.extendPage || {}
    const hostPage = usesPageOrOpts.hostPage || {}
    const usesPage = usesPageOrOpts.usesPage ?? isUsingPage(code)
    return {
      usesPage,
      needsBrowser:
        usesPageOrOpts.needsBrowser ?? needsBrowser(code, { ...extendPage, ...hostPage }, usesPage),
      extendPage,
      hostPage
    }
  }
  const usesPage = usesPageOrOpts ?? isUsingPage(code)
  return { usesPage, needsBrowser: usesPage, extendPage: {}, hostPage: {} }
}

/**
 * `browser.pages()` builds a `Page` for every target on the browser, one CDP
 * session each, including pages other contexts own and may be navigating. The
 * target registry is local state, so a caller that already knows which page it
 * wants pays for that one alone. Falls through to the scan when the id is not
 * carried, so an unexpected shape degrades rather than failing to resolve.
 */
const PAGE_OF_TARGET = `
        const pageOfTarget = async (browser, targetId) => {
          try {
            const target = browser
              .targets()
              .find(candidate => candidate._targetId === targetId && candidate.type() === 'page')
            return target ? await target.page() : undefined
          } catch {
            return undefined
          }
        }`

const PAGE_NOT_FOUND = 'Could not resolve the supplied page'

const RESOLVE_PAGE = `
        const knownTargetId = candidate => {
          try {
            return candidate.target()._targetId ?? candidate.mainFrame()._id
          } catch {
            return undefined
          }
        }
        const askTargetId = async candidate => {
          let session
          try {
            session = await candidate.createCDPSession()
            const { targetInfo } = await session.send('Target.getTargetInfo')
            return targetInfo.targetId
          } catch {
            return undefined
          } finally {
            if (session) { try { await session.detach() } catch {} }
          }
        }
        const resolvePage = async (pages, targetId) => {
          for (const candidate of pages) {
            if (knownTargetId(candidate) === targetId) return candidate
          }
          for (const candidate of pages) {
            if (await askTargetId(candidate) === targetId) return candidate
          }
        }`

/**
 * Puppeteer emulates `defaultViewport` on every page it attaches to, and reloads
 * the page when that turns touch or mobile emulation on. A page that was open
 * before connecting is already emulated by the session that opened it, `screen`
 * included, so only the pages opened later take it. Of the open ones, the page
 * the function runs in records its viewport, with nothing sent to the browser.
 *
 * A session clears only an override of its own, and a reload brings back the one
 * of the other session. So `setViewport(null)` first takes the override over as
 * a desktop one, which leaves the reload, if any, before the clear.
 *
 * Chrome captures at the scale the capturing session emulates, or at 1 when it
 * emulates none. So the first screenshot takes over the metrics Puppeteer
 * recorded, with the size, scale and `screen` the page has by then. Only a
 * mobile page tells its emulated size as the outer one.
 *
 * They are cleared before disconnecting, with nothing sent after that, and the
 * `release` span tells the host to emulate its page again. The reply to the
 * clear waits for the page, which can be busy or show a dialog. Chrome runs the
 * commands of a connection in order, so the reply of the browser to a later one
 * is enough.
 */
const KEEP_EMULATION = `
      const { CdpPage } = require('@cloudflare/puppeteer/internal/cdp/Page.js')
      const { setViewport } = CdpPage.prototype
      const keepOpenPages = browser => {
        const openTargets = new Set(browser.targets())
        CdpPage.prototype.setViewport = async function (viewport) {
          const isAttaching = openTargets.delete(this.target())
          if (!isAttaching) return setViewport.call(this, viewport)
        }
      }
      let releaseMetrics
      const recordViewport = page => {
        const client = page._client()
        let metricsToTake
        const release = () => {
          client.send('Emulation.clearDeviceMetricsOverride').catch(() => {})
          client.send = () => new Promise(() => {})
          return client.connection().send('Browser.getVersion').catch(() => {})
        }
        const metricsReplaced = () => { metricsToTake = undefined }
        const takeMetricsOver = () => {
          if (!metricsToTake) return
          return page
            .mainFrame()
            .isolatedRealm()
            .evaluate(
              mobile => ({
                width: mobile ? window.outerWidth : window.innerWidth,
                height: mobile ? window.outerHeight : window.innerHeight,
                deviceScaleFactor: window.devicePixelRatio,
                screenWidth: window.screen.width,
                screenHeight: window.screen.height
              }),
              metricsToTake.mobile
            )
            .catch(() => ({}))
            .then(current => {
              releaseMetrics = release
              return client.send('Emulation.setDeviceMetricsOverride', { ...metricsToTake, ...current })
            })
            .then(metricsReplaced)
        }
        const changeViewport = async viewport => {
          releaseMetrics = release
          const current = page.viewport()
          const isClearing = !viewport && current
          if (isClearing) await setViewport.call(page, { ...current, isMobile: false, hasTouch: false })
          return setViewport.call(page, viewport).then(metricsReplaced)
        }
        let lastChange = Promise.resolve()
        const inOrder = change => {
          const pending = lastChange.then(change)
          lastChange = pending.catch(() => {})
          return pending
        }
        page.setViewport = viewport => {
          const requested = viewport && { ...viewport }
          return inOrder(() => changeViewport(requested))
        }
        const { screenshot } = page
        page.screenshot = options =>
          inOrder(takeMetricsOver).then(() => screenshot.call(page, options))
        client.send = async (method, params) => {
          if (method === 'Emulation.setDeviceMetricsOverride') metricsToTake = params
        }
        page.reload = async () => {}
        return setViewport.call(page, _viewport).finally(() => {
          delete client.send
          delete page.reload
        })
      }`

const template = (code, usesPageOrOpts) => {
  const {
    usesPage,
    needsBrowser: withBrowser,
    extendPage,
    hostPage
  } = normalizeOpts(code, usesPageOrOpts)
  const extensions = [applyHostPage(hostPage, extendPage), applyExtendPage(extendPage)]
    .filter(Boolean)
    .join('\n      ')
  const prelude = exposedHost(hostPage, extendPage)
    ? `${withResponse}
    ;(${receiveProtocolNames})()`
    : withResponse

  if (!usesPage) {
    return `async (url, _, opts) => {
    ${prelude}
    return (${code})(toInput({ response }))
  }`
  }

  if (!withBrowser) {
    return `async (url, _, opts) => {
    ${prelude}
    const page = {}
    ${extensions}
    return (${code})(toInput({ page, response }))
  }`
  }

  return `
    async (url, browserWSEndpoint, opts) => {
      ${prelude}
      const timed = globalThis.__isolated_time
      const puppeteer = await timed('require', () => require('@cloudflare/puppeteer'))
      ${KEEP_EMULATION}
      const browser = await timed('connect', () =>
        puppeteer.connect({ browserWSEndpoint, defaultViewport: _viewport })
      )
      if (_viewport) keepOpenPages(browser)
      ${RESOLVE_PAGE}
      ${PAGE_OF_TARGET}
      try {
        const { targetId, strictTarget } = opts
        let page = targetId
          ? await timed('target', () => pageOfTarget(browser, targetId))
          : undefined
        if (!page) {
          const pages = await timed('pages', () => browser.pages())
          if (targetId && (strictTarget || pages.length > 1)) {
            page = await timed('resolve', () => resolvePage(pages, targetId))
          }
          if (!page) {
            if (strictTarget) throw new Error(${JSON.stringify(PAGE_NOT_FOUND)})
            page = pages[pages.length - 1]
          }
        }
        const isAnotherPage = targetId && knownTargetId(page) !== targetId
        if (_viewport && !isAnotherPage) await timed('viewport', () => recordViewport(page))
        ${extensions}
        return await (${code})(toInput({ page, response }))
      } finally {
        if (releaseMetrics) await timed('release', releaseMetrics)
        await timed('disconnect', () => browser.disconnect())
      }
    }`
}

module.exports = template
module.exports.isUsingPage = isUsingPage
module.exports.needsBrowser = needsBrowser
module.exports.needsBrowserFor = needsBrowserFor
module.exports.pageAccessOf = pageAccessOf
module.exports.exposedHost = exposedHost
module.exports.inspect = inspect
module.exports.PAGE_NOT_FOUND = PAGE_NOT_FOUND
module.exports.RESOLVE_PAGE = RESOLVE_PAGE
module.exports.PAGE_OF_TARGET = PAGE_OF_TARGET
