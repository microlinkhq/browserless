'use strict'

const closedError = () => new Error('Brand session closed')

const createChannel = ({ budget, onExceeded, transmit, terminate }) => {
  const pending = new Map()
  const listeners = new Map()
  let lastId = 0
  let received = 0
  let closed = false

  const close = (reason = closedError()) => {
    if (closed) return false
    closed = true
    terminate()
    for (const request of pending.values()) request.reject(reason)
    pending.clear()
    return true
  }

  const exceed = () => {
    if (close()) onExceeded()
  }

  const count = bytes => {
    if (closed) return false
    received += bytes
    if (received <= budget) return true
    exceed()
    return false
  }

  const settle = message => {
    const request = pending.get(message.id)
    if (!request) return
    pending.delete(message.id)
    if (message.error) { request.reject(new Error(`Protocol error (${request.method}): ${message.error.message}`)) } else request.resolve(message.result)
  }

  const emit = ({ method, params }) => {
    for (const listener of [...(listeners.get(method) ?? [])]) listener(params)
  }

  const dispatch = message => {
    if (closed) return
    if (message.id !== undefined) settle(message)
    else emit(message)
  }

  const request = (method, params = {}) => {
    if (closed) return Promise.reject(closedError())
    const id = ++lastId
    return new Promise((resolve, reject) => {
      pending.set(id, { method, resolve, reject })
      Promise.resolve()
        .then(() => transmit({ id, method, params }))
        .catch(error => {
          if (pending.delete(id)) reject(error)
        })
    })
  }

  const session = {
    send: request,
    on: (event, listener) => listeners.set(event, [...(listeners.get(event) ?? []), listener]),
    off: (event, listener) =>
      listeners.set(
        event,
        (listeners.get(event) ?? []).filter(other => other !== listener)
      ),
    get receivedBytes () {
      return received
    },
    get detached () {
      return closed
    },
    detach: async () => {
      close()
    }
  }

  return { count, dispatch, request, close, exceed, session }
}

module.exports = { createChannel }
