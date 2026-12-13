'use strict'

const { once } = require('node:events')
const WebSocket = require('ws')

const { contextDisconnected } = require('@browserless/errors')

const { createChannel } = require('./channel')

const MESSAGE_TOO_BIG = 'WS_ERR_UNSUPPORTED_MESSAGE_LENGTH'

const MAX_MESSAGE_BYTES = 16 * 1024 * 1024
const HANDSHAKE_TIMEOUT = 2000

const isOwnDetach = (message, sessionId) =>
  message.method === 'Target.detachedFromTarget' && message.params?.sessionId === sessionId

const openWebSocketSession = async (page, { budget, onExceeded }) => {
  const socket = new WebSocket(page.browser().wsEndpoint(), {
    maxPayload: MAX_MESSAGE_BYTES,
    perMessageDeflate: false,
    handshakeTimeout: HANDSHAKE_TIMEOUT
  })
  const browser = page.browser()
  const attachment = { sessionId: null }
  const onBrowserGone = () => channel.close(contextDisconnected())
  const channel = createChannel({
    budget,
    onExceeded,
    transmit: message =>
      socket.send(
        JSON.stringify(
          attachment.sessionId ? { ...message, sessionId: attachment.sessionId } : message
        )
      ),
    terminate: () => {
      browser.off('disconnected', onBrowserGone)
      socket.terminate()
    }
  })
  browser.on('disconnected', onBrowserGone)

  const deliver = data => {
    const message = JSON.parse(data)
    if (isOwnDetach(message, attachment.sessionId)) channel.close(contextDisconnected())
    else if (message.id !== undefined || message.sessionId === attachment.sessionId) {
      channel.dispatch(message)
    }
  }

  socket.on('message', data => {
    if (!channel.count(data.length)) return
    try {
      deliver(data)
    } catch {
      channel.exceed()
    }
  })
  socket.on('close', () => channel.close(contextDisconnected()))
  socket.on('error', error => {
    if (error.code === MESSAGE_TOO_BIG) channel.exceed()
  })

  try {
    await once(socket, 'open')
    Object.assign(
      attachment,
      await channel.request('Target.attachToTarget', {
        targetId: page.mainFrame()._id,
        flatten: true
      })
    )
  } catch (error) {
    channel.close()
    throw error
  }

  return channel.session
}

module.exports = { openWebSocketSession, MAX_MESSAGE_BYTES }
