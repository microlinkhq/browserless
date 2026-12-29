'use strict'

// A structured clone drops the `code` and `friendlyMessage` of a
// `LighthouseError`, so errors cross threads as JSON.
const importLighthouseError = async () => {
  const { LighthouseError } = await import('lighthouse/core/lib/lh-error.js')
  return LighthouseError
}

const serializeErrors = async errors => {
  const LighthouseError = await importLighthouseError()
  return JSON.stringify(errors, (_, value) =>
    value instanceof Error ? LighthouseError.stringifyReplacer(value) : value
  )
}

const reviveErrors = async serialized => {
  const LighthouseError = await importLighthouseError()
  return JSON.parse(serialized, LighthouseError.parseReviver)
}

module.exports = { serializeErrors, reviveErrors }
