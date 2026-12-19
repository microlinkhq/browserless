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

const FUNCTION_CODE_FRAME = '(eval at '
const HOST_REBUILT_STACK = 'serialize-error'

const topFrameOf = stack => stack.split('\n').find(line => line.trimStart().startsWith('at '))

const isThrownByFunction = error => {
  const thrown = Object(error.error ?? error)
  if (thrown.name === 'NonError') return true
  const { stack } = thrown
  if (typeof stack !== 'string') return false
  const top = topFrameOf(stack)
  if (!top) return true
  return top.includes(FUNCTION_CODE_FRAME) || top.includes(HOST_REBUILT_STACK)
}

const INDESCRIBABLE = 'the host failed with a value that cannot be described'

const readOr = (read, fallback) => {
  try {
    return read()
  } catch {
    return fallback
  }
}

const protocolNameOf = error => {
  const { name } = Object(error)
  return PUPPETEER_PROTOCOL_ERRORS.has(name) ? name : ''
}

const frameRejection = error => {
  const name = readOr(() => protocolNameOf(error), '')
  const message = readOr(
    () => (error instanceof Error ? `${error.message}` : String(error)),
    INDESCRIBABLE
  )
  return new Error(`host-error:${name}:${message}`)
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

const receiveProtocolNames = () => {
  const call = globalThis.__isolated_host
  globalThis.__isolated_host = Object.assign((method, args) => {
    const answer = call(method, args).catch(error => {
      const [, name, message] = /^host-error:(\w*):([^]*)$/.exec(error.message) ?? []
      if (message === undefined) throw error
      const stackState =
        globalThis.__functionStack || (globalThis.__functionStack = { depth: 0, saved: 0 })
      if (stackState.depth === 0) stackState.saved = Error.stackTraceLimit
      if (Error.stackTraceLimit < 10) Error.stackTraceLimit = 10
      stackState.depth++
      try {
        throw Object.assign(new Error(message), name && { name })
      } finally {
        stackState.depth--
        if (stackState.depth === 0) Error.stackTraceLimit = stackState.saved
      }
    })
    answer.catch(() => {})
    return answer
  }, call)
}

module.exports = {
  isLookalikeProtocolError,
  isThrownByFunction,
  sendProtocolNames,
  receiveProtocolNames
}
