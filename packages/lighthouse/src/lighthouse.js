'use strict'

const errors = require('@browserless/errors')
const { createRequire } = require('module')
const lighthouse = require('lighthouse/core/index.cjs')

const debug = createRequire(require.resolve('lighthouse/core/index.cjs'))('debug')

// Lighthouse keeps phase timing marks in one process-wide map that every run
// clears when a phase ends, so two runs at once break the later one with
// `no known mark: lh:…`. Runs take turns; a mark lost to a torn-down context
// is still mapped to a retryable error.
const isPerfMarkError = error => error?.message?.startsWith('no known mark: ') ?? false

// Every run calls `Log.setLevel`, which replaces the process-wide `debug`
// namespaces with its own, so every other `debug` logger of the host process
// goes silent from the first run on. Keep the host namespaces next to them.
const KEEPS_HOST_NAMESPACES = Symbol.for('@browserless/lighthouse/keeps-host-namespaces')

const LIGHTHOUSE_NAMESPACE = /^-?LH:/

const getHostNamespaces = () =>
  (debug.namespaces ?? '').split(/[\s,]+/).filter(ns => !LIGHTHOUSE_NAMESPACE.test(ns))

const keepHostNamespaces = Log => {
  if (Log[KEEPS_HOST_NAMESPACES]) return
  Log[KEEPS_HOST_NAMESPACES] = true
  const setLighthouseLevel = Log.setLevel.bind(Log)
  Log.setLevel = level => {
    const hostNamespaces = getHostNamespaces()
    setLighthouseLevel(level)
    debug.enable([...hostNamespaces, debug.namespaces].join(','))
  }
}

const patchLogger = async () => {
  const { default: Log } = await import('lighthouse/core/lib/lighthouse-logger.js')
  keepHostNamespaces(Log)
  return Log
}

const ABANDONED_RUN_GRACE_MS = 5000

const LAST_TURN = Symbol.for('@browserless/lighthouse/last-turn')

const graceAfterAbandoned = (page, signal) => {
  let release
  const promise = new Promise(resolve => (release = resolve))
  let timer
  const onAbandoned = () => {
    timer ??= setTimeout(release, ABANDONED_RUN_GRACE_MS)
    timer.unref()
  }
  page.once('close', onAbandoned)
  signal.addEventListener('abort', onAbandoned, { once: true })
  const cancel = () => {
    clearTimeout(timer)
    page.off('close', onAbandoned)
    signal.removeEventListener('abort', onAbandoned)
  }
  return { promise, cancel }
}

const takeTurn = async (queue, page, signal, run) => {
  const previousTurn = queue[LAST_TURN]
  let endTurn
  queue[LAST_TURN] = new Promise(resolve => (endTurn = resolve))
  await previousTurn
  if (page.isClosed() || signal.aborted) {
    endTurn()
    throw errors.contextDisconnected()
  }
  const grace = graceAfterAbandoned(page, signal)
  const running = run()
  Promise.race([running.catch(() => {}), grace.promise]).then(() => {
    grace.cancel()
    endTurn()
  })
  return running
}

module.exports = async ({ url, config, flags, page, signal }) => {
  const Log = await patchLogger()
  try {
    const { lhr, report } = await takeTurn(Log, page, signal, () =>
      lighthouse(url, flags, config, page)
    )
    return config.settings.output === 'json' ? lhr : report
  } catch (error) {
    if (isPerfMarkError(error)) throw errors.contextDisconnected()
    throw error
  }
}

module.exports.isPerfMarkError = isPerfMarkError
