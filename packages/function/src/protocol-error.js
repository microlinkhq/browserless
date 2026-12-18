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

const sendProtocolNames = host =>
  Object.fromEntries(
    Object.entries(host).map(([name, method]) => [
      name,
      async (...args) => {
        try {
          return await method.apply(host, args)
        } catch (error) {
          if (!PUPPETEER_PROTOCOL_ERRORS.has(error?.name)) throw error
          throw new Error(`puppeteer-error:${error.name}:${error.message}`)
        }
      }
    ])
  )

const receiveProtocolName = answer => {
  const named = answer.catch(error => {
    const [, name, message] = /^puppeteer-error:(\w+):([^]*)$/.exec(error.message) ?? []
    throw name ? Object.assign(new Error(message), { name }) : error
  })
  named.catch(() => {})
  return named
}

module.exports = { isLookalikeProtocolError, sendProtocolNames, receiveProtocolName }
