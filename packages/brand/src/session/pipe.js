'use strict'

const { contextDisconnected } = require('@browserless/errors')

const { createChannel } = require('./channel')
const { demuxPipe } = require('./demux')

const noop = () => {}

const openPipeSession = async (page, stream, { budget, onExceeded }) => {
  const demux = demuxPipe(stream)
  const browser = page.browser()
  const browserSession = await browser.target().createCDPSession()
  const closeBrowserSession = () => browserSession.detach().catch(noop)
  let sessionId
  try {
    ;({ sessionId } = await browserSession.send('Target.attachToTarget', {
      targetId: page.mainFrame()._id,
      flatten: false
    }))
  } catch (error) {
    await closeBrowserSession()
    throw error
  }
  const onDetached = event => {
    if (event.sessionId === sessionId) channel.close(contextDisconnected())
  }
  const onBrowserGone = () => channel.close(contextDisconnected())
  const unlisten = () => {
    browserSession.off('Target.detachedFromTarget', onDetached)
    browser.off('disconnected', onBrowserGone)
  }
  const channel = createChannel({
    budget,
    onExceeded,
    transmit: message =>
      browserSession.send('Target.sendMessageToTarget', {
        sessionId,
        message: JSON.stringify(message)
      }),
    terminate: () => {
      unlisten()
      browserSession
        .send('Target.detachFromTarget', { sessionId })
        .catch(noop)
        .finally(() => {
          demux.unroute(sessionId)
          return closeBrowserSession()
        })
    }
  })
  browserSession.on('Target.detachedFromTarget', onDetached)
  browser.on('disconnected', onBrowserGone)
  demux.route(sessionId, {
    count: channel.count,
    deliver: raw => channel.dispatch(JSON.parse(JSON.parse(raw).params.message)),
    fail: channel.exceed
  })
  return channel.session
}

module.exports = { openPipeSession }
