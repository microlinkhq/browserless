'use strict'

const { CDPSessionEvent } = require('puppeteer')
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

const CHILD_FRAMES = {
  autoAttach: true,
  waitForDebuggerOnStart: true,
  flatten: true,
  filter: [{ type: 'iframe' }]
}

const reportFailure = error => debug('session:failed', { error: error.message })

const intercept = (session, sent) =>
  sent.origin === undefined
    ? session.send('Fetch.disable')
    : session.send('Fetch.enable', { patterns: patternsOf(sent.origin) })

const watchSession = (session, sent) => {
  sent.sessions.add(session)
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
  session.on(CDPSessionEvent.SessionAttached, child => {
    watchSession(child, sent)
    Promise.all([
      intercept(child, sent),
      child.send('Target.setAutoAttach', CHILD_FRAMES),
      child.send('Runtime.runIfWaitingForDebugger')
    ]).catch(reportFailure)
  })
  session.on(CDPSessionEvent.SessionDetached, child => sent.sessions.delete(child))
}

const openSession = async (page, sent) => {
  const session = await page.createCDPSession()
  watchSession(session, sent)
  await session.send('Target.setAutoAttach', CHILD_FRAMES)
}

const trackPage = page => {
  const sent = { origin: undefined, headers: {}, sessions: new Set(), updates: 0 }
  sent.opening = openSession(page, sent)
  sent.opening.catch(() => sentHeaders.delete(page))
  sentHeaders.set(page, sent)
  return sent
}

/* Chromium does not carry the headers set here to a redirect, so each hop is matched on its own. */
const setOriginHeaders = async (page, url, headers) => {
  const origin = httpOriginOf(url)
  const isDisabled = origin === undefined || isEmpty(headers)
  if (isDisabled && sentHeaders.get(page)?.wasBypassed === undefined) return

  const sent = sentHeaders.get(page) ?? trackPage(page)
  sent.wasBypassed ??= page.isServiceWorkerBypassed()
  Object.assign(sent, { origin: isDisabled ? undefined : origin, headers })

  const update = ++sent.updates

  await sent.opening
  await Promise.all([
    page.setBypassServiceWorker(!isDisabled || sent.wasBypassed),
    ...[...sent.sessions].map(session => intercept(session, sent))
  ])
  if (isDisabled && update === sent.updates) sent.wasBypassed = undefined
}

module.exports = setOriginHeaders
