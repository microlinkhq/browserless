'use strict'

const { openWebSocketSession, MAX_MESSAGE_BYTES } = require('./websocket')
const { openPipeSession } = require('./pipe')

const PIPE_FLAG = '--remote-debugging-pipe'
const PIPE_READ_FD = 4

const pipeOf = browser => {
  const child = browser.process()
  return child?.spawnargs?.includes(PIPE_FLAG) ? child.stdio[PIPE_READ_FD] : null
}

const openSession = async (page, limits) => {
  const browser = page.browser()
  const pipe = pipeOf(browser)
  if (pipe) return openPipeSession(page, pipe, limits)
  if (browser.wsEndpoint()) return openWebSocketSession(page, limits)
  throw new TypeError(
    'Brand needs a browser launched over a pipe or reachable through a WebSocket endpoint'
  )
}

module.exports = { openSession, MAX_MESSAGE_BYTES }
