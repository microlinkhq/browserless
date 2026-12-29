'use strict'

const errors = require('@browserless/errors')
const { createRequire } = require('module')
const lighthouse = require('lighthouse/core/index.cjs')
const { Worker } = require('worker_threads')
const { types } = require('util')
const path = require('path')
const v8 = require('v8')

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

const isAbandoned = (page, signal) => page.isClosed() || signal.aborted

const onceAbandoned = (page, signal, onAbandoned) => {
  page.once('close', onAbandoned)
  signal.addEventListener('abort', onAbandoned, { once: true })
  return () => {
    page.off('close', onAbandoned)
    signal.removeEventListener('abort', onAbandoned)
  }
}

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

const takeTurn = async (queue, page, signal, run) => {
  const previousTurn = queue[LAST_TURN]
  let endTurn
  queue[LAST_TURN] = new Promise(resolve => (endTurn = resolve))
  await previousTurn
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

const AUDIT_WORKER = path.join(__dirname, 'audit-worker.js')

const AUDIT_HEAP_LIMIT_MB = 1024

const MB = 2 ** 20

const HEAP_CHECK_MS = 100

const MIN_HEAP_CHECK_MS = 5

const HEAP_GROWTH_MB_PER_MS = 10

// A thread that allocates past `resourceLimits` before Node.js can stop it
// aborts the whole process, so the host stops the worker well below them.
const HEAP_HEADROOM_MB = 1024

const getHeapLimitMb = ({ heapLimitMb = AUDIT_HEAP_LIMIT_MB }) => {
  if (!Number.isFinite(heapLimitMb) || heapLimitMb <= 0) {
    throw new TypeError(`\`heapLimitMb\` must be a positive number, got ${String(heapLimitMb)}`)
  }
  return heapLimitMb
}

const getHeapCeilingMb = (worker, heap) => {
  if (heap.heap_size_limit !== v8.getHeapStatistics().heap_size_limit) return Infinity
  return heap.heap_size_limit / MB - worker.resourceLimits.maxYoungGenerationSizeMb
}

const watchHeap = (worker, limitMb, onExceeded) => {
  let stopped = false
  let timer
  let effectiveMb
  let delay = MIN_HEAP_CHECK_MS
  const check = async () => {
    const heap = await worker.getHeapStatistics().catch(() => {})
    if (stopped) return
    if (heap) {
      if (effectiveMb === undefined) {
        const ceilingMb = getHeapCeilingMb(worker, heap)
        effectiveMb = Math.min(limitMb, ceilingMb - Math.min(HEAP_HEADROOM_MB, ceilingMb / 2))
        delay = Math.min(
          HEAP_CHECK_MS,
          Math.max(MIN_HEAP_CHECK_MS, (ceilingMb - effectiveMb) / HEAP_GROWTH_MB_PER_MS)
        )
      }
      if (heap.used_heap_size > effectiveMb * MB) return onExceeded(effectiveMb)
    }
    timer = setTimeout(check, delay)
  }
  timer = setTimeout(check, delay)
  return () => {
    stopped = true
    clearTimeout(timer)
  }
}

const outOfMemory = limitMb =>
  Object.assign(new Error(`The audit worker needs more than ${limitMb} MB of heap`), {
    code: 'ERR_WORKER_OUT_OF_MEMORY'
  })

const splitErrors = async artifacts => {
  const { LighthouseError } = await import('lighthouse/core/lib/lh-error.js')
  const failed = Object.entries(artifacts).filter(([, artifact]) => artifact instanceof Error)
  return {
    artifacts: { ...artifacts, ...Object.fromEntries(failed.map(([name]) => [name, undefined])) },
    artifactErrors: JSON.stringify(Object.fromEntries(failed), (_, value) =>
      value instanceof Error ? LighthouseError.stringifyReplacer(value) : value
    )
  }
}

const toNativeError = error => {
  if (types.isNativeError(error)) return error
  if (error === null || typeof error !== 'object') return new Error(String(error))
  return Object.defineProperties(new Error(), Object.getOwnPropertyDescriptors(error))
}

const auditOnWorker = ({ heapLimitMb, page, signal, ...input }) =>
  new Promise((resolve, reject) => {
    if (isAbandoned(page, signal)) throw errors.contextDisconnected()
    const worker = new Worker(AUDIT_WORKER, {
      workerData: input,
      resourceLimits: { maxOldGenerationSizeMb: heapLimitMb + HEAP_HEADROOM_MB }
    })
    const stop = (settle, outcome) => {
      settle(outcome)
      worker.terminate()
    }
    const stopListening = onceAbandoned(page, signal, () =>
      stop(reject, errors.contextDisconnected())
    )
    const stopWatching = watchHeap(worker, heapLimitMb, limitMb =>
      stop(reject, outOfMemory(limitMb))
    )
    worker.once('message', result => stop(resolve, result))
    worker.once('error', error => reject(toNativeError(error)))
    worker.once('exit', code => {
      stopListening()
      stopWatching()
      reject(new Error(`The audit worker exited with code ${code} before its report`))
    })
  })

const gatherThenAuditOnWorker = async ({ url, config, flags, page, signal, auditWorker, Log }) => {
  const heapLimitMb = getHeapLimitMb(auditWorker)
  const { navigationGather } = await import('lighthouse/core/gather/navigation-runner.js')
  const { artifacts } = await takeTurn(Log, page, signal, async () => {
    const gathered = await navigationGather(page, url, { config, flags })
    Log.takeTimeEntries()
    return gathered
  })
  const input = { ...(await splitErrors(artifacts)), config, flags }
  return auditOnWorker({ ...input, page, signal, heapLimitMb })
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

module.exports.isPerfMarkError = isPerfMarkError
