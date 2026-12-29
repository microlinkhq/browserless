'use strict'

const { parentPort, workerData } = require('worker_threads')

const { artifacts, artifactErrors, config, flags } = workerData

const resolveConfigUntimed = async Log => {
  const { initializeConfig } = await import('lighthouse/core/config/config.js')
  const { resolvedConfig } = await initializeConfig('navigation', config, flags)
  Log.takeTimeEntries()
  return resolvedConfig
}

const reviveErrors = async () => {
  const { LighthouseError } = await import('lighthouse/core/lib/lh-error.js')
  return JSON.parse(artifactErrors, LighthouseError.parseReviver)
}

const audit = async () => {
  const { default: Log } = await import('lighthouse/core/lib/lighthouse-logger.js')
  const { Runner } = await import('lighthouse/core/runner.js')
  Log.setLevel(flags?.logLevel || 'error')
  const resolvedConfig = await resolveConfigUntimed(Log)
  const { lhr, report } = await Runner.audit(Object.assign(artifacts, await reviveErrors()), {
    resolvedConfig,
    computedCache: new Map()
  })
  parentPort.postMessage(config.settings.output === 'json' ? { lhr } : { report })
}

audit().catch(error =>
  process.nextTick(() => {
    throw error
  })
)
