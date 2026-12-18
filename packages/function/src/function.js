'use strict'

const { SLOT } = require('isolated-function')
const net = require('node:net')

const template = require('./template')
const { keepProtocolNames } = require('./protocol-error')

// `new URL()` drops a scheme's default port, so `ws://127.0.0.1:80` has an
// empty `url.port`. The port is still in the raw authority. An endpoint that
// names no port stays ungranted.
const portOf = (endpoint, url) => {
  if (url.port !== '') return url.port
  const scheme = endpoint.indexOf('://')
  if (scheme === -1) return ''
  const authority = endpoint.slice(scheme + 3).split(/[/?#]/, 1)[0]
  const colon = authority.lastIndexOf(':')
  if (colon === -1) return ''
  const port = authority.slice(colon + 1)
  // `080` is port 80. The dial uses the number, so the grant has to as well.
  return /^\d+$/.test(port) ? String(Number(port)) : ''
}

const pair = (address, port) => {
  const value = String(port)
  return net.isIP(address) === 6 ? `[${address}]:${value}` : `${address}:${value}`
}

const egressOf = endpoint => {
  if (typeof endpoint !== 'string') return []
  let url
  try {
    url = new URL(endpoint)
  } catch {
    return []
  }
  const port = portOf(endpoint, url)
  if (port === '') return []
  const host =
    url.hostname.startsWith('[') && url.hostname.endsWith(']')
      ? url.hostname.slice(1, -1)
      : url.hostname
  if (net.isIP(host) === 0) return []
  return [{ host, port }]
}

const [nodeMajor] = process.version.slice(1).split('.').map(Number)

const buildTemplate = (...args) => module.exports.buildTemplate(...args)

module.exports =
  isolatedFunction =>
    async ({
      url,
      code,
      vmOpts,
      browserWSEndpoint,
      extendPage,
      hostPage,
      usesPage,
      needsNetwork = template.needsBrowser(code, { ...extendPage, ...hostPage }, usesPage),
      source = buildTemplate(SLOT, {
        usesPage: usesPage ?? template.isUsingPage(code),
        needsBrowser: needsNetwork,
        extendPage,
        hostPage
      }),
      ...opts
    }) => {
      const permissions = needsNetwork && nodeMajor >= 25 ? ['net'] : []
      const { ssrf: policy, allow: vmOptsAllow = {}, ...vmOptsRest } = vmOpts ?? {}
      const socketHosts = egressOf(browserWSEndpoint)
      const granted = new Set(socketHosts.map(({ host, port }) => pair(host, port)))
      const ssrf =
      typeof policy === 'function'
        ? (address, port) => granted.has(pair(address, port)) || policy(address, port) === true
        : undefined
      // `isolated-function` rejects `slot` unless the sentinel appears once.
      // A second copy means an extendPage method mentioned it; inline the user
      // code and take a full build so that call still runs.
      const copies = source.split(SLOT).length - 1
      const program =
      copies > 1
        ? buildTemplate(code, {
          usesPage: usesPage ?? template.isUsingPage(code),
          needsBrowser: needsNetwork,
          extendPage,
          hostPage
        })
        : source
      const host = template.exposedHost(hostPage, extendPage)
      const bridge = host && keepProtocolNames(host)
      const fn = isolatedFunction(program, {
        ...vmOptsRest,
        ...(Array.isArray(vmOptsRest.hosts) && {
          hosts: [...vmOptsRest.hosts, ...socketHosts]
        }),
        ...(ssrf && { ssrf }),
        ...(copies === 1 && { slot: code }),
        ...(bridge && { host: bridge.methods }),
        allow: {
          ...vmOptsAllow,
          permissions: [...(vmOptsAllow.permissions || []), ...permissions]
        },
        throwError: false
      })
      const result = fn(url, browserWSEndpoint, opts)
      return bridge ? result.then(bridge.restore) : result
    }

module.exports.buildTemplate = template
