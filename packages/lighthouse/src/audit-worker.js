'use strict'

const { parentPort, workerData } = require('worker_threads')

const { serializeErrors, reviveErrors } = require('./serialize-errors')
const computeForTraceElements = require('./trace-analysis')

const { config, flags } = workerData

const computedCache = new Map()

let analyzed = {}

const resolveConfigUntimed = async () => {
  const { default: Log } = await import('lighthouse/core/lib/lighthouse-logger.js')
  const { initializeConfig } = await import('lighthouse/core/config/config.js')
  Log.setLevel(flags?.logLevel || 'error')
  const { resolvedConfig } = await initializeConfig('navigation', config, flags)
  Log.takeTimeEntries()
  return resolvedConfig
}

const analyzeTrace = async input => {
  analyzed = { Trace: input.trace, SourceMaps: input.SourceMaps }
  try {
    return { computed: await computeForTraceElements(input, computedCache) }
  } catch (error) {
    return { serializedError: await serializeErrors({ error }) }
  }
}

const audit = async ({ artifacts, artifactErrors }, resolvedConfig) => {
  const { Runner } = await import('lighthouse/core/runner.js')
  const { lhr, report } = await Runner.audit(
    { ...analyzed, ...artifacts, ...(await reviveErrors(artifactErrors)) },
    { resolvedConfig, computedCache }
  )
  return config.settings.output === 'json' ? { lhr } : { report }
}

const tasks = { analyzeTrace, audit }

const configured = resolveConfigUntimed()

const run = async ({ task, input }) => tasks[task](input, await configured)

parentPort.on('message', message =>
  run(message).then(
    answer => parentPort.postMessage(answer),
    error =>
      process.nextTick(() => {
        throw error
      })
  )
)
