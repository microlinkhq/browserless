'use strict'

const debug = require('debug-logfmt')('browserless:error')
const { serializeError } = require('serialize-error')
const ensureError = require('ensure-error')
const whoops = require('whoops')

const ERROR_NAME = 'BrowserlessError'

const createErrorFactory = opts => whoops(ERROR_NAME, opts)

const markAsProcessed = error => {
  Object.defineProperty(error, '__parsed', {
    value: true,
    writable: false,
    enumerable: false,
    configurable: false
  })
  return error
}

const createBrowserlessError = opts => {
  const createError = createErrorFactory(opts)
  return (...args) => markAsProcessed(createError(...args))
}

const isObject = value => value !== null && typeof value === 'object'

const browserlessError = {}

browserlessError.browserTimeout = createBrowserlessError({
  code: 'EBRWSRTIMEOUT',
  message: ({ timeout }) => `Promise timed out after ${timeout} milliseconds`
})

browserlessError.protocolError = createBrowserlessError({ code: 'EPROTOCOL' })

browserlessError.evaluationFailed = createBrowserlessError({
  code: 'EINVALEVAL',
  message: 'Evaluation failed'
})

browserlessError.contextDisconnected = createBrowserlessError({
  code: 'EBRWSRCONTEXTCONNRESET',
  message: 'The browser context is not connected.'
})

browserlessError.pageRange = createBrowserlessError({
  code: 'EPAGERANGE',
  message: 'Page range exceeds page count'
})

browserlessError.imageSize = createBrowserlessError({
  code: 'EIMAGESIZE',
  message: ({ width, height, limit, type, measure = 'side limit' }) =>
    `Screenshot is ${width}x${height} pixels, over the ${limit} pixel ${measure} of ${type}`
})

const getErrorMessage = rawError => {
  const error = isObject(rawError) && 'error' in rawError ? rawError.error : rawError
  if (typeof error === 'string') return error
  return isObject(error) && typeof error.message === 'string' ? error.message : ''
}

// A navigation or detach replaced the frame an operation was running in. Waiting
// for the navigation to settle and retrying in place typically succeeds.
const FRAME_GONE_MESSAGES = [
  'execution context was destroyed',
  'execution context is not available in detached frame',
  'frame was detached',
  'attempted to use detached frame',
  'not attached to an active page',
  'cannot find context with specified id'
]

const DETACHED_WAIT_PREFIXES = [
  'waitforfunction failed: frame got detached',
  'waiting failed: frame detached'
]

const isFrameGone = rawError => {
  const errorMessage = getErrorMessage(rawError).toLowerCase()
  return (
    FRAME_GONE_MESSAGES.some(message => errorMessage.includes(message)) ||
    DETACHED_WAIT_PREFIXES.some(prefix => errorMessage.startsWith(prefix))
  )
}

// Whether the page was not in a usable state for the operation: its frame is
// gone, its target or session closed, or its main frame is not attached yet.
const isContextDestroyed = rawError => {
  const errorMessage = getErrorMessage(rawError)
  return (
    isFrameGone(errorMessage) ||
    errorMessage.startsWith(
      'Protocol error (Target.createTarget): Failed to find browser context with id'
    ) ||
    // Page or browser target gone mid-CDP (Runtime.evaluate, callFunctionOn,
    // createTarget, createBrowserContext, createIsolatedWorld). Require the
    // protocol prefix so a page exception `Evaluation failed: Target closed`
    // still maps to EINVALEVAL.
    (errorMessage.includes('Protocol error') && errorMessage.includes('Target closed')) ||
    errorMessage.includes('Session closed') ||
    // The inverse race: an operation ran before the page's main frame attached.
    // The frame arrives once navigation commits, so a settle-and-retry resolves
    // it; a page that never navigates falls through when the retry budget ends.
    errorMessage.includes('Requesting main frame too early')
  )
}

// CDP socket gone (browser crash, idle timeout, Target.closeTarget). This is
// not a navigation race: the page cannot settle. Map it for withPage to retry
// on a fresh context, but keep it out of `isContextDestroyed` so screenshot/PDF
// do not wait in place on a dead connection.
const isConnectionClosed = rawError => getErrorMessage(rawError).startsWith('Connection closed')

// Chrome clamps a page range's end but rejects an out-of-range start.
const isPageRangeOvershoot = rawError =>
  getErrorMessage(rawError).includes('Page range exceeds page count')

const isPageGone = rawError => isConnectionClosed(rawError) || isContextDestroyed(rawError)

browserlessError.ensureError = rawError => {
  if (isObject(rawError) && rawError.__parsed) return rawError

  debug('ensureError', serializeError(rawError))

  const error = isObject(rawError) && 'error' in rawError ? rawError.error : rawError

  const errorMessage = getErrorMessage(error)

  if (isPageGone(error)) {
    return browserlessError.contextDisconnected()
  }

  if (errorMessage.startsWith('Protocol error')) {
    if (isPageRangeOvershoot(errorMessage)) return browserlessError.pageRange()
    return browserlessError.protocolError({
      message: errorMessage.split(': ')[1]
    })
  }

  if (
    ['Evaluation failed', 'Cannot read properties of undefined'].some(message =>
      errorMessage.startsWith(message)
    ) ||
    errorMessage.endsWith('is not defined')
  ) {
    const messages = errorMessage.split(': ')
    return browserlessError.evaluationFailed({
      message: messages[messages.length - 1]
    })
  }

  return ensureError(error)
}

const isBrowserlessError = error => error.name === ERROR_NAME

// EBRWSRCONTEXTCONNRESET covers a closed page, a detached frame and a destroyed
// execution context, which a fresh page recovers from.
const RETRYABLE_CODES = new Set(['EBRWSRCONTEXTCONNRESET', 'EPROTOCOL'])

const isRetryable = error => RETRYABLE_CODES.has(error?.code)

module.exports = browserlessError
module.exports.isBrowserlessError = isBrowserlessError
module.exports.markAsProcessed = markAsProcessed
module.exports.isRetryable = isRetryable
module.exports.isPageGone = isPageGone
module.exports.isContextDestroyed = isContextDestroyed
module.exports.isFrameGone = isFrameGone
module.exports.isPageRangeOvershoot = isPageRangeOvershoot
module.exports.getErrorMessage = getErrorMessage
