'use strict'

const { receiveProtocolNames } = require('./protocol-error')
const walk = require('acorn-walk')
const acorn = require('acorn')
const { builtinModules } = require('node:module')

const SHELL_BUILTINS = [
  'crypto',
  'dgram',
  'diagnostics_channel',
  'dns',
  'dns/promises',
  'domain',
  'events',
  'fs',
  'fs/promises',
  'http',
  'http2',
  'https',
  'inspector',
  'inspector/promises',
  'module',
  'net',
  'os',
  'path',
  'path/posix',
  'path/win32',
  'perf_hooks',
  'process',
  'punycode',
  'querystring',
  'readline',
  'readline/promises',
  'repl',
  'stream',
  'stream/consumers',
  'stream/promises',
  'stream/web',
  'string_decoder',
  'timers',
  'timers/promises',
  'tls',
  'trace_events',
  'tty',
  'url',
  'util',
  'util/types',
  'v8',
  'vm',
  'wasi',
  'worker_threads',
  'zlib'
]

const BARE_BUILTINS = new Set(builtinModules.filter(name => !name.startsWith('node:')))

const NODE_PROTOCOL_ONLY = new Set([
  'ffi',
  ...builtinModules
    .filter(name => name.startsWith('node:'))
    .map(name => name.slice('node:'.length))
    .filter(name => !BARE_BUILTINS.has(name))
])

const isShellBuiltin = moduleName => {
  const bare = moduleName.startsWith('node:') ? moduleName.slice('node:'.length) : moduleName
  if (moduleName.startsWith('node:') && NODE_PROTOCOL_ONLY.has(bare)) return true
  return SHELL_BUILTINS.includes(bare)
}

let cachedCode
let cachedAst
const parse = code => {
  if (code === cachedCode) return cachedAst
  const ast = acorn.parse(code, { ecmaVersion: 2023, sourceType: 'module' })
  cachedCode = code
  cachedAst = ast
  return ast
}

let cachedSlot
let cachedSlotAst
const parseSlot = code => {
  if (code === cachedSlot) return cachedSlotAst
  const ast = acorn.parse(`(${code}\n)`, { ecmaVersion: 2023, sourceType: 'module' })
  cachedSlot = code
  cachedSlotAst = ast
  return ast
}

const needsFullBuild = (code, esbuild) => {
  let ast
  try {
    ast = parseSlot(code)
  } catch {
    return false
  }
  let needed = false
  walk.simple(ast, {
    ImportExpression () {
      needed = true
    },
    MetaProperty (node) {
      if (node.meta.name === 'import' && node.property.name === 'meta') needed = true
    },
    CallExpression (node) {
      if (node.callee.type !== 'Identifier' || node.callee.name !== 'require') return
      const [specifier] = node.arguments
      const isLiteral = specifier?.type === 'Literal' && typeof specifier.value === 'string'
      if (!isLiteral || !isShellBuiltin(specifier.value)) needed = true
    }
  })
  const defined = Object.keys(esbuild?.define ?? {})
  let keyed = true
  try {
    JSON.stringify(esbuild ?? null, (key, value) => {
      if (typeof value === 'function' || typeof value === 'symbol') keyed = false
      return value
    })
  } catch {
    keyed = false
  }
  return needed || defined.some(name => code.includes(name)) || !keyed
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

const markUserFunctionSource = fullBuild => `
        const markUserFunction = fn => {
          if (!${fullBuild} || typeof require !== 'function' || typeof fn !== 'function') return fn
          return eval('(' + fn.toString() + '\\n)')
        }`

const REMEMBER_BUILTINS = `
        const rememberBuiltins = () => {
          const builtinProtos = new Set([Object.prototype, Function.prototype])
          const builtinValues = new WeakSet()
          const seenGlobals = new WeakSet()
          const rememberProto = proto => {
            while (proto && !builtinProtos.has(proto)) {
              builtinProtos.add(proto)
              builtinValues.add(proto)
              proto = Object.getPrototypeOf(proto)
            }
          }
          const rememberValue = value => {
            if (!value || (typeof value !== 'object' && typeof value !== 'function')) return
            if (seenGlobals.has(value)) return
            seenGlobals.add(value)
            builtinValues.add(value)
            if (typeof value === 'function') {
              try {
                if (value.prototype) {
                  rememberProto(value.prototype)
                  rememberValue(value.prototype)
                }
              } catch {}
            } else {
              try {
                rememberProto(Object.getPrototypeOf(value))
              } catch {}
            }
            rememberKeys(value)
          }
          const rememberKeys = value => {
            let keys
            try {
              keys = Reflect.ownKeys(value)
            } catch {
              return
            }
            for (const key of keys) {
              let desc
              try {
                desc = Object.getOwnPropertyDescriptor(value, key)
              } catch {
                continue
              }
              if (!desc) continue
              if (desc.get) {
                try {
                  const next = desc.get.call(value)
                  if (next && typeof next.then === 'function') next.then(() => {}, () => {})
                  rememberValue(next)
                } catch {}
                continue
              }
              if ('value' in desc) rememberValue(desc.value)
            }
          }
          builtinValues.add(Object.prototype)
          builtinValues.add(Function.prototype)
          rememberValue(globalThis)
          rememberKeys(globalThis)
          return { protos: builtinProtos, values: builtinValues }
        }`

const KEEP_PAGE_STACKS = `
        const stackState = globalThis.__functionStack || (globalThis.__functionStack = { depth: 0, saved: 0 })
        const enterStack = () => {
          if (stackState.depth === 0) {
            stackState.saved = Error.stackTraceLimit
            stackState.raised = stackState.saved < 10 ? 10 : stackState.saved
            stackState.wrote = false
          } else if (Error.stackTraceLimit !== stackState.raised) {
            stackState.wanted = Error.stackTraceLimit
            stackState.wrote = true
          }
          if (Error.stackTraceLimit < stackState.raised) Error.stackTraceLimit = stackState.raised
          stackState.depth++
        }
        const leaveStack = () => {
          stackState.depth--
          if (stackState.depth === 0 && Error.stackTraceLimit === stackState.raised) {
            Error.stackTraceLimit = stackState.wrote ? stackState.wanted : stackState.saved
          }
        }
        const wrappedProtos = new WeakSet()
        const wrappedCalls = new WeakSet()
        const rememberedBuiltins = typeof earlyBuiltins === 'undefined' ? rememberBuiltins() : earlyBuiltins
        const builtinProtos = rememberedBuiltins.protos
        const builtinValues = rememberedBuiltins.values
        const wrapCall = (original, receiver) => {
          const wrapped = function (...args) {
          enterStack()
          let result
          try {
            result = receiver ? original.apply(receiver, args) : original.apply(this, args)
          } catch (error) {
            leaveStack()
            throw error
          }
          let then
          try {
            then = result && result.then
          } catch (error) {
            leaveStack()
            throw error
          }
          if (typeof then === 'function') {
            let promise
            try {
              promise = result instanceof Promise
            } catch (error) {
              leaveStack()
              throw error
            }
            if (promise) {
              try {
                const settled = Promise.resolve(result)
                settled.finally(leaveStack).catch(() => {})
                settled.then(wrapValue, () => {}).catch(() => {})
              } catch (error) {
                leaveStack()
                throw error
              }
              return result
            }
            leaveStack()
            let pending
            const start = () => {
              if (pending) return pending
              enterStack()
              try {
                pending = Promise.resolve(result).then(value => {
                  wrapValue(value)
                  return value
                })
                pending.finally(leaveStack).catch(() => {})
              } catch (error) {
                leaveStack()
                pending = Promise.reject(error)
                pending.catch(() => {})
              }
              return pending
            }
            return new Proxy(result, {
              get (target, prop, receiver) {
                if (prop === 'then') {
                  return function (onFulfilled, onRejected) {
                    return start().then(onFulfilled, onRejected)
                  }
                }
                if (prop === 'catch' || prop === 'finally') {
                  const current = Reflect.get(target, prop, receiver)
                  if (typeof current === 'function') {
                    return wrappedCalls.has(current) ? current : wrapCall(current, target)
                  }
                  if (current !== undefined) return current
                  if (prop === 'catch') {
                    return function (onRejected) {
                      return start().catch(onRejected)
                    }
                  }
                  return function (onFinally) {
                    return start().finally(onFinally)
                  }
                }
                const current = Reflect.get(target, prop, receiver)
                if (typeof current === 'function') {
                  return wrappedCalls.has(current) ? current : wrapCall(current, target)
                }
                wrapValue(current)
                return current
              }
            })
          }
          leaveStack()
          wrapValue(result)
          return result
          }
          wrappedCalls.add(wrapped)
          return wrapped
        }
        const wrapGetter = (host, key, desc) => {
          if (!desc.configurable || typeof desc.get !== 'function') return
          const original = desc.get
          Object.defineProperty(host, key, {
            ...desc,
            get () {
              const member = original.call(this)
              if (typeof member === 'function') {
                return wrappedCalls.has(member) ? member : wrapCall(member, this)
              }
              wrapValue(member)
              return member
            }
          })
        }
        const wrapPrototype = value => {
          if (!value || (typeof value !== 'object' && typeof value !== 'function')) return
          let proto = Object.getPrototypeOf(value)
          while (proto && !builtinProtos.has(proto) && !builtinValues.has(proto)) {
            if (!wrappedProtos.has(proto)) {
              wrappedProtos.add(proto)
              for (const key of Reflect.ownKeys(proto)) {
                if (key === 'constructor') continue
                const desc = Object.getOwnPropertyDescriptor(proto, key)
                if (desc?.get) {
                  wrapGetter(proto, key, desc)
                  continue
                }
                if (!desc || typeof desc.value !== 'function') continue
                if (!desc.writable && !desc.configurable) continue
                Object.defineProperty(proto, key, { ...desc, value: wrapCall(desc.value) })
              }
            }
            proto = Object.getPrototypeOf(proto)
          }
        }
        const wrapOwn = value => {
          if (!value || (typeof value !== 'object' && typeof value !== 'function')) return
          for (const key of Reflect.ownKeys(value)) {
            if (key === 'constructor') continue
            if (Array.isArray(value) && typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key)) continue
            const desc = Object.getOwnPropertyDescriptor(value, key)
            if (desc?.get) {
              wrapGetter(value, key, desc)
              continue
            }
            if (!desc || typeof desc.value !== 'function') continue
            if (!desc.writable && !desc.configurable) continue
            Object.defineProperty(value, key, { ...desc, value: wrapCall(desc.value) })
          }
        }
        const wrappedValues = new WeakSet()
        const wrapValue = value => {
          if (!value || (typeof value !== 'object' && typeof value !== 'function')) return
          if (builtinValues.has(value) || builtinProtos.has(value)) return
          if (wrappedValues.has(value)) return
          wrappedValues.add(value)
          if (Array.isArray(value)) {
            wrapOwn(value)
            wrapPrototype(value)
            for (const item of value) wrapValue(item)
            return
          }
          wrapOwn(value)
          wrapPrototype(value)
        }
        const stackedPage = page && typeof page === 'object'
          ? new Proxy(page, {
            get (target, prop) {
              const member = Reflect.get(target, prop, target)
              if (typeof member !== 'function') {
                wrapValue(member)
                return member
              }
              return wrapCall(member, target)
            }
          })
          : page`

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
  const { _response: _r, pageValues, targetId: _t, strictTarget: _s, args, ...rest } = opts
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
  const fullBuild = Boolean(
    usesPageOrOpts && typeof usesPageOrOpts === 'object' && usesPageOrOpts.fullBuild
  )
  const prelude = exposedHost(hostPage, extendPage)
    ? `${withResponse}
    ;(${receiveProtocolNames})()
    ${markUserFunctionSource(fullBuild)}`
    : `${withResponse}
    ${markUserFunctionSource(fullBuild)}`

  if (!usesPage) {
    return `async (url, _, opts) => {
    ${prelude}
    return (markUserFunction(${code}))(toInput({ response }))
  }`
  }

  if (!withBrowser) {
    return `async (url, _, opts) => {
    ${prelude}
    const page = {}
    ${extensions}
    ${REMEMBER_BUILTINS}
    ${KEEP_PAGE_STACKS}
    return (markUserFunction(${code}))(toInput({ page: stackedPage, response }))
  }`
  }

  return `
    async (url, browserWSEndpoint, opts) => {
      ${prelude}
      ${REMEMBER_BUILTINS}
      const earlyBuiltins = rememberBuiltins()
      const timed = globalThis.__isolated_time
      const puppeteer = await timed('require', () => require('@cloudflare/puppeteer'))
      const browser = await timed('connect', () => puppeteer.connect({ browserWSEndpoint }))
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
        ${extensions}
        ${KEEP_PAGE_STACKS}
        return await (markUserFunction(${code}))(toInput({ page: stackedPage, response }))
      } finally {
        await timed('disconnect', () => browser.disconnect())
      }
    }`
}

module.exports = template
module.exports.isUsingPage = isUsingPage
module.exports.needsBrowser = needsBrowser
module.exports.needsFullBuild = needsFullBuild
module.exports.needsBrowserFor = needsBrowserFor
module.exports.pageAccessOf = pageAccessOf
module.exports.exposedHost = exposedHost
module.exports.inspect = inspect
module.exports.PAGE_NOT_FOUND = PAGE_NOT_FOUND
module.exports.RESOLVE_PAGE = RESOLVE_PAGE
module.exports.PAGE_OF_TARGET = PAGE_OF_TARGET
