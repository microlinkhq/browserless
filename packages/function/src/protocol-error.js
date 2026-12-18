'use strict'

const { getErrorMessage } = require('@browserless/errors')

const PUPPETEER_PROTOCOL_ERRORS = new Set([
  'ProtocolError',
  'TargetCloseError',
  'ConnectionClosedError'
])

const isLookalikeProtocolError = error => {
  const thrown = error.error ?? error
  return (
    getErrorMessage(thrown).startsWith('Protocol error') &&
    !PUPPETEER_PROTOCOL_ERRORS.has(thrown.name)
  )
}

const keepProtocolNames = host => {
  const rejected = new Map()

  const methods = Object.fromEntries(
    Object.entries(host).map(([name, method]) => [
      name,
      async (...args) => {
        try {
          return await method(...args)
        } catch (error) {
          if (PUPPETEER_PROTOCOL_ERRORS.has(error?.name)) rejected.set(error.message, error.name)
          throw error
        }
      }
    ])
  )

  const restore = result => {
    const name = !result.isFulfilled && rejected.get(result.value.message)
    if (name) result.value.name = name
    return result
  }

  return { methods, restore }
}

module.exports = { isLookalikeProtocolError, keepProtocolNames }
