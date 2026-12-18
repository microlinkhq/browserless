'use strict'

const errors = require('@browserless/errors')
const { createRequire } = require('module')
const lighthouse = require('lighthouse/core/index.cjs')

const debug = createRequire(require.resolve('lighthouse/core/index.cjs'))('debug')

// Lighthouse keeps phase timing marks in one process-wide map that every run
// clears when it finishes, so an overlapping run (or a torn-down context)
// leaves `no known mark: lh:…`. It is transient: map it to a retryable error.
const isPerfMarkError = error => error?.message?.startsWith('no known mark: ') ?? false

// Every run calls `Log.setLevel`, which replaces the process-wide `debug`
// namespaces with its own, so every other `debug` logger of the host process
// goes silent from the first run on. Keep the host namespaces next to them.
const KEEPS_HOST_NAMESPACES = Symbol.for('@browserless/lighthouse/keeps-host-namespaces')

const keepHostNamespaces = Log => {
  if (Log[KEEPS_HOST_NAMESPACES]) return
  Log[KEEPS_HOST_NAMESPACES] = true
  const setLighthouseLevel = Log.setLevel.bind(Log)
  let hostNamespaces
  let appliedNamespaces
  Log.setLevel = level => {
    if (debug.namespaces !== appliedNamespaces) hostNamespaces = debug.namespaces
    setLighthouseLevel(level)
    appliedNamespaces = [hostNamespaces, debug.namespaces].filter(Boolean).join(',')
    debug.enable(appliedNamespaces)
  }
}

let loggerPatched

const patchLogger = () =>
  (loggerPatched ??= import('lighthouse/core/lib/lighthouse-logger.js').then(({ default: Log }) =>
    keepHostNamespaces(Log)
  ))

module.exports = async ({ url, config, flags, page }) => {
  await patchLogger()
  try {
    const { lhr, report } = await lighthouse(url, flags, config, page)
    return config.settings.output === 'json' ? lhr : report
  } catch (error) {
    if (isPerfMarkError(error)) throw errors.contextDisconnected()
    throw error
  }
}

module.exports.isPerfMarkError = isPerfMarkError
