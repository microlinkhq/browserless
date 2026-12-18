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

const frameRejection = error => {
  const protocolName = PUPPETEER_PROTOCOL_ERRORS.has(error?.name) ? error.name : ''
  try {
    const message = error instanceof Error ? error.message : String(error)
    return new Error(`host-error:${protocolName}:${message}`)
  } catch {
    return error
  }
}

const sendProtocolNames = host =>
  Object.fromEntries(
    Object.entries(host).map(([name, method]) => [
      name,
      async (...args) => {
        try {
          return await method.apply(host, args)
        } catch (error) {
          throw frameRejection(error)
        }
      }
    ])
  )

const receiveProtocolName = answer => {
  const named = answer.catch(error => {
    const [, name, message] = /^host-error:(\w*):([^]*)$/.exec(error.message) ?? []
    if (message === undefined) throw error
    throw Object.assign(new Error(message), name && { name })
  })
  named.catch(() => {})
  return named
}

module.exports = { isLookalikeProtocolError, sendProtocolNames, receiveProtocolName }
