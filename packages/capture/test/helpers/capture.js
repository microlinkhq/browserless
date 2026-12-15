'use strict'

const vm = require('vm')
const { once } = require('events')
const { WebSocket } = require('ws')

const { EXTENSION_ID } = require('../../src/constants')

const VIEWPORT = Object.freeze({
  width: 1280,
  height: 800,
  deviceScaleFactor: 2,
  isMobile: false,
  hasTouch: false,
  isLandscape: false
})

const DEFAULT_DEVICE = Object.freeze({ userAgent: 'test-agent', viewport: VIEWPORT })

const createGoto = (onCall, { device = DEFAULT_DEVICE } = {}) => {
  const goto = async (page, opts) => {
    await onCall?.(page, opts)
    return { device }
  }
  goto.getDevice = () => device
  return goto
}

const createExtensionWorker = ({
  chunks,
  tabs,
  hasRecorder = true,
  closeAfter,
  onStart,
  onStop
}) => {
  const sockets = new Map()

  const START_RECORDING = async settings => {
    await onStart?.(settings)
    const socket = new WebSocket(`ws://127.0.0.1:${settings.port}/?index=${settings.index}`)
    sockets.set(settings.index, socket)
    await once(socket, 'open')
    for (const chunk of chunks) socket.send(chunk)
    const closeMs = closeAfter ?? settings.duration
    if (closeMs > 0) setTimeout(() => socket.close(), closeMs)
  }

  const STOP_RECORDING = async index => {
    await onStop?.(index)
    sockets.get(index)?.close()
  }

  const scope = vm.createContext({
    ...(hasRecorder && { START_RECORDING, STOP_RECORDING }),
    chrome: { debugger: { getTargets: async () => tabs } }
  })

  return {
    evaluate: async (fn, arg) => vm.runInContext(`(${fn})`, scope)(arg)
  }
}

const createBrowser = ({
  chunks = [Buffer.from('a'), Buffer.from('b')],
  tabs = [
    { id: 'target-1', tabId: 1 },
    { id: 'target-2', tabId: 2 }
  ],
  hasWorker = true,
  hasRecorder = true,
  closeAfter,
  onStart,
  onStop
} = {}) => {
  const stops = []
  const worker = createExtensionWorker({
    chunks,
    tabs,
    hasRecorder,
    closeAfter,
    onStart,
    onStop: index => {
      stops.push(index)
      return onStop?.(index)
    }
  })
  const target = {
    type: () => 'service_worker',
    url: () => `chrome-extension://${EXTENSION_ID}/background.js`,
    worker: async () => worker
  }
  return {
    stops,
    targets: () => (hasWorker ? [target] : []),
    waitForTarget: async () => {
      throw new Error('Waiting for target failed')
    }
  }
}

const createPage = ({ browser = createBrowser(), targetId = 'target-1' } = {}) => {
  let viewport = VIEWPORT
  return {
    browser: () => browser,
    viewport: () => viewport,
    setViewport: async next => {
      viewport = next
    },
    target: () => ({
      createCDPSession: async () => ({
        send: async method =>
          method === 'Target.getTargetInfo' ? { targetInfo: { targetId } } : null,
        detach: async () => {}
      })
    })
  }
}

const speedUpTimersLongerThan = (t, ms, speedup = 1000) => {
  const { setTimeout: realSetTimeout } = globalThis
  globalThis.setTimeout = (fn, delay, ...args) =>
    realSetTimeout(fn, delay > ms ? delay / speedup : delay, ...args)
  t.teardown(() => {
    globalThis.setTimeout = realSetTimeout
  })
}

const deferred = () => Promise.withResolvers()

module.exports = {
  DEFAULT_DEVICE,
  VIEWPORT,
  createBrowser,
  createGoto,
  createPage,
  deferred,
  speedUpTimersLongerThan
}
