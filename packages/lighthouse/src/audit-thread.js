'use strict'

const errors = require('@browserless/errors')
const { Worker } = require('worker_threads')
const { types } = require('util')
const path = require('path')

const { serializeErrors, reviveErrors } = require('./serialize-errors')

const isAbandoned = (page, signal) => page.isClosed() || signal.aborted

const onceAbandoned = (page, signal, onAbandoned) => {
  page.once('close', onAbandoned)
  signal.addEventListener('abort', onAbandoned, { once: true })
  return () => {
    page.off('close', onAbandoned)
    signal.removeEventListener('abort', onAbandoned)
  }
}

const AUDIT_WORKER = path.join(__dirname, 'audit-worker.js')

const AUDIT_HEAP_LIMIT_MB = 1024

const HEAP_CHECK_MS = 100

// A thread that allocates past `resourceLimits` before Node.js can stop it
// aborts the whole process, so the host stops the worker well below them.
const HEAP_HEADROOM_MB = 1024

const MB = 2 ** 20

const getHeapLimitMb = ({ heapLimitMb = AUDIT_HEAP_LIMIT_MB }) => {
  if (!Number.isFinite(heapLimitMb) || heapLimitMb <= 0) {
    throw new TypeError(`\`heapLimitMb\` must be a positive number, got ${String(heapLimitMb)}`)
  }
  return heapLimitMb
}

// `--max-old-space-size` overrides `resourceLimits`, so the room above the
// limit is measured from the cap the worker really has.
const getStopAtMb = (worker, heap, limitMb) => {
  const { maxYoungGenerationSizeMb } = worker.resourceLimits
  const capMb = Math.floor(heap.heap_size_limit / MB - maxYoungGenerationSizeMb)
  return Math.min(limitMb, Math.max(capMb - HEAP_HEADROOM_MB, Math.floor(capMb / 2)))
}

const watchHeap = (worker, limitMb, onExceeded) => {
  const timer = setInterval(async () => {
    const heap = await worker.getHeapStatistics().catch(() => {})
    if (!heap) return
    const stopAtMb = getStopAtMb(worker, heap, limitMb)
    if (heap.used_heap_size > stopAtMb * MB) onExceeded(stopAtMb)
  }, HEAP_CHECK_MS)
  return () => clearInterval(timer)
}

const outOfMemory = limitMb =>
  Object.assign(new Error(`The audit worker needs more than ${limitMb} MB of heap`), {
    code: 'ERR_WORKER_OUT_OF_MEMORY'
  })

const splitErrors = async artifacts => {
  const failed = Object.entries(artifacts).filter(([, artifact]) => artifact instanceof Error)
  return {
    artifacts: { ...artifacts, ...Object.fromEntries(failed.map(([name]) => [name, undefined])) },
    artifactErrors: await serializeErrors(Object.fromEntries(failed))
  }
}

const toNativeError = error => {
  if (types.isNativeError(error)) return error
  if (error === null || typeof error !== 'object') return new Error(String(error))
  return Object.defineProperties(new Error(), Object.getOwnPropertyDescriptors(error))
}

const startWorker = ({ config, flags, page, signal, heapLimitMb }) => {
  if (isAbandoned(page, signal)) throw errors.contextDisconnected()
  const worker = new Worker(AUDIT_WORKER, {
    workerData: { config, flags },
    resourceLimits: { maxOldGenerationSizeMb: heapLimitMb + HEAP_HEADROOM_MB }
  })
  let fail
  const ended = new Promise((resolve, reject) => (fail = reject))
  ended.catch(() => {})
  const stop = error => {
    fail(error)
    worker.terminate()
  }
  const stopListening = onceAbandoned(page, signal, () => stop(errors.contextDisconnected()))
  const stopWatching = watchHeap(worker, heapLimitMb, limitMb => stop(outOfMemory(limitMb)))
  worker.once('error', error => fail(toNativeError(error)))
  worker.once('exit', code => {
    stopListening()
    stopWatching()
    fail(new Error(`The audit worker exited with code ${code} before its report`))
  })
  return {
    run: (task, input) => {
      const answer = new Promise(resolve => worker.once('message', resolve))
      worker.postMessage({ task, input })
      return Promise.race([answer, ended])
    },
    terminate: () => worker.terminate()
  }
}

// One worker serves both phases of a run, so the trace is copied and analyzed
// once: `TraceElements` needs the analysis while the page is still there.
const createAuditThread = opts => {
  let worker
  let analyzed = {}
  const run = async (task, input) => {
    worker ??= startWorker(opts)
    return worker.run(task, input)
  }
  const withoutAnalyzed = artifacts =>
    Object.fromEntries(
      Object.entries(artifacts).filter(([name, artifact]) => artifact !== analyzed[name])
    )
  return {
    analyzeTrace: async input => {
      analyzed = { Trace: input.trace, SourceMaps: input.SourceMaps }
      const { computed, errors } = await run('analyzeTrace', input)
      if (errors) throw (await reviveErrors(errors)).error
      return computed
    },
    audit: async artifacts => {
      const { artifacts: gathered, artifactErrors } = await splitErrors(artifacts)
      return run('audit', { artifacts: withoutAnalyzed(gathered), artifactErrors })
    },
    end: () => worker?.terminate()
  }
}

module.exports = { createAuditThread, getHeapLimitMb, isAbandoned, onceAbandoned }
