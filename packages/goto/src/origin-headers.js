'use strict'

const { CDPSessionEvent } = require('puppeteer')
const debug = require('debug-logfmt')('browserless:goto:origin')

const PAUSED_REQUEST = 'Fetch.requestPaused'
const USER_AGENT_OVERRIDE = Symbol.for('browserless.userAgentOverride')

const sentHeaders = new WeakMap()
const platforms = new WeakMap()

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

const NO_CHILD_FRAMES = { autoAttach: false, waitForDebuggerOnStart: false, flatten: true }

const reportFailure = error => debug('session:failed', { error: error?.message })

const settleAll = async promises => {
  const results = await Promise.allSettled(promises)
  const failure = results.find(({ status }) => status === 'rejected')
  if (failure) throw failure.reason
}

/** A session with no platform of its own resets the one the others set. */
const sharePlatform = (session, page) => {
  const platform = platforms.get(page)
  return (
    platform !== undefined &&
    session.send('Emulation.setUserAgentOverride', { userAgent: '', platform }).catch(reportFailure)
  )
}

const intercept = (session, sent) => {
  const isDisabled = sent.origin === undefined
  return settleAll([
    session.send('Target.setAutoAttach', isDisabled ? NO_CHILD_FRAMES : CHILD_FRAMES),
    isDisabled
      ? session.send('Fetch.disable')
      : session.send('Fetch.enable', { patterns: patternsOf(sent.origin) }),
    sharePlatform(session, sent.page)
  ])
}

const continueRequest = async (session, sent, { requestId, request }) => {
  const isOnOrigin = httpOriginOf(request.url) === sent.origin
  await session.send('Fetch.continueRequest', {
    requestId,
    ...(isOnOrigin && { headers: mergeHeaders(request.headers, sent.headers) })
  })
}

const watchSession = (session, sent) => {
  sent.sessions.add(session)
  session.on(PAUSED_REQUEST, event => {
    continueRequest(session, sent, event)
      .catch(error => {
        debug('continueRequest:failed', { error: error?.message })
        return session.send('Fetch.continueRequest', { requestId: event.requestId })
      })
      .catch(() => {})
  })
  session.on(CDPSessionEvent.SessionAttached, child => {
    watchSession(child, sent)
    settleAll([intercept(child, sent), child.send('Runtime.runIfWaitingForDebugger')]).catch(
      reportFailure
    )
  })
  session.on(CDPSessionEvent.SessionDetached, child => sent.sessions.delete(child))
}

const openSession = async (page, sent) => {
  const session = await page.createCDPSession()
  watchSession(session, sent)
  return session
}

const trackPage = page => {
  const sent = { page, origin: undefined, headers: {}, sessions: new Set(), updates: 0 }
  sent.opening = openSession(page, sent)
  sent.opening.catch(() => sentHeaders.delete(page))
  sentHeaders.set(page, sent)
  return sent
}

const watchPlatform = page => {
  if (platforms.has(page)) return
  const { setUserAgent } = page
  platforms.set(page, undefined)
  page.setUserAgent = async (userAgent, userAgentMetadata) => {
    const override = structuredClone(
      typeof userAgent === 'string' ? { userAgent, userAgentMetadata } : userAgent
    )
    override.userAgent ??= await page.browser().userAgent()
    await setUserAgent.call(page, override)
    page[USER_AGENT_OVERRIDE] = override
    platforms.set(page, override.platform ?? '')
    const sessions = [...(sentHeaders.get(page)?.sessions ?? [])]
    await Promise.all(sessions.map(session => sharePlatform(session, page)))
  }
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

  const pageSession = await sent.opening
  const sessions = isDisabled ? [pageSession] : [...sent.sessions]
  await settleAll([
    page.setBypassServiceWorker(!isDisabled || sent.wasBypassed),
    ...sessions.map(session => intercept(session, sent))
  ])
  if (isDisabled && update === sent.updates) sent.wasBypassed = undefined
}

module.exports = setOriginHeaders
module.exports.watchPlatform = watchPlatform
