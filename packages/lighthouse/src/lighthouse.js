'use strict'

const errors = require('@browserless/errors')
const { createRequire } = require('module')
const lighthouse = require('lighthouse/core/index.cjs')

const { createAuditThread, getHeapLimitMb } = require('./audit-thread')
const { isAbandoned, onceAbandoned } = require('./abandonment')
const withTraceElements = require('./trace-elements')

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
  const stopListening = onceAbandoned(page, signal, () => {
    timer ??= setTimeout(release, ABANDONED_RUN_GRACE_MS)
    timer.unref()
  })
  const cancel = () => {
    clearTimeout(timer)
    stopListening()
  }
  return { promise, cancel }
}

const waitTurn = async queue => {
  const previousTurn = queue[LAST_TURN]
  let endTurn
  queue[LAST_TURN] = new Promise(resolve => (endTurn = resolve))
  await previousTurn
  return endTurn
}

const takeTurn = async (queue, page, signal, run) => {
  const endTurn = await waitTurn(queue)
  if (isAbandoned(page, signal)) {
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

const gatherThenAuditOnWorker = async ({ url, config, flags, page, signal, auditWorker, Log }) => {
  const heapLimitMb = getHeapLimitMb(auditWorker)
  const { navigationGather } = await import('lighthouse/core/gather/navigation-runner.js')
  const thread = createAuditThread({ config, flags, page, signal, heapLimitMb })
  const gatherConfig = await withTraceElements(config, thread.analyzeTrace)
  try {
    const { artifacts } = await takeTurn(Log, page, signal, async () => {
      const gathered = await navigationGather(page, url, { config: gatherConfig, flags })
      Log.takeTimeEntries()
      return gathered
    })
    return await thread.audit(artifacts)
  } finally {
    thread.end()
  }
}

module.exports = async ({ url, config, flags, page, signal, auditWorker }) => {
  const Log = await patchLogger()
  try {
    const { lhr, report } = auditWorker
      ? await gatherThenAuditOnWorker({ url, config, flags, page, signal, auditWorker, Log })
      : await takeTurn(Log, page, signal, () => lighthouse(url, flags, config, page))
    return config.settings.output === 'json' ? lhr : report
  } catch (error) {
    if (isPerfMarkError(error)) throw errors.contextDisconnected()
    throw error
  }
}

// `initializeConfig` loads every audit and gatherer, and logs a timing entry
// the next report would carry: it takes a turn, so dropping that entry never
// clears the marks of a run in flight.
const warmup = async () => {
  const [{ initializeConfig }, { default: Log }] = await Promise.all([
    import('lighthouse/core/config/config.js'),
    import('lighthouse/core/lib/lighthouse-logger.js'),
    import('lighthouse/core/index.js')
  ])
  const endTurn = await waitTurn(Log)
  try {
    await initializeConfig('navigation')
  } finally {
    Log.takeTimeEntries()
    endTurn()
  }
}

module.exports.isPerfMarkError = isPerfMarkError
module.exports.warmup = warmup
