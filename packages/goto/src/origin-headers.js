'use strict'

const debug = require('debug-logfmt')('browserless:goto:origin')

const PAUSED_REQUEST = 'Fetch.requestPaused'

const sentHeaders = new WeakMap()

const httpOriginOf = url => {
  const { origin, protocol } = URL.parse(url) ?? {}
  return protocol === 'http:' || protocol === 'https:' ? origin : undefined
}

const patternsOf = origin => {
  const withLogin = origin.replace('://', '://*@')
  return [origin, withLogin].map(prefix => ({ urlPattern: `${prefix}/*` }))
}

const isEmpty = headers => Object.keys(headers).length === 0

const mergeHeaders = (requestHeaders, headers) => {
  const names = new Set(Object.keys(headers).map(name => name.toLowerCase()))
  const kept = Object.entries(requestHeaders).filter(([name]) => !names.has(name.toLowerCase()))
  return [...kept, ...Object.entries(headers)].map(([name, value]) => ({
    name,
    value: String(value)
  }))
}

const openSession = async (page, sent) => {
  const session = await page.createCDPSession()
  session.on(PAUSED_REQUEST, ({ requestId, request }) => {
    const isOnOrigin = httpOriginOf(request.url) === sent.origin
    session
      .send('Fetch.continueRequest', {
        requestId,
        ...(isOnOrigin && { headers: mergeHeaders(request.headers, sent.headers) })
      })
      .catch(error => {
        debug('continueRequest:failed', { error: error.message })
        return session.send('Fetch.continueRequest', { requestId })
      })
      .catch(() => {})
  })
  return session
}

const trackPage = page => {
  const sent = { origin: undefined, headers: {} }
  sent.session = openSession(page, sent)
  sent.session.catch(() => sentHeaders.delete(page))
  sentHeaders.set(page, sent)
  return sent
}

/**
 * Sends `headers` only with the requests to the origin of `url`, which
 * `page.setExtraHTTPHeaders` cannot do: it adds them to every request of the
 * page. Chromium does not carry the headers set here to a redirect, so each hop
 * is matched on its own.
 */
const setOriginHeaders = async (page, url, headers) => {
  const origin = httpOriginOf(url)
  const isDisabled = origin === undefined || isEmpty(headers)
  if (isDisabled && !sentHeaders.has(page)) return

  const sent = sentHeaders.get(page) ?? trackPage(page)
  Object.assign(sent, { origin, headers })

  const session = await sent.session
  await Promise.all([
    page.setBypassServiceWorker(!isDisabled),
    isDisabled
      ? session.send('Fetch.disable')
      : session.send('Fetch.enable', { patterns: patternsOf(origin) })
  ])
}

module.exports = setOriginHeaders
