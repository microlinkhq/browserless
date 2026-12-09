'use strict'

const { setTimeout: delay } = require('node:timers/promises')
const sharp = require('sharp')

const CONTEXT_DESTROYED = 'Execution context was destroyed, most likely because of a navigation.'

const solidPng = background =>
  sharp({ create: { width: 64, height: 64, channels: 3, background } })
    .png()
    .toBuffer()

const loadImages = async () => {
  const [white, red, green, blue] = await Promise.all(
    ['#ffffff', '#ff0000', '#00ff00', '#0000ff'].map(solidPng)
  )
  return { white, red, green, blue, notWhite: red }
}

const imagesPromise = loadImages()
const images = () => imagesPromise

const QUIET_VIEWPORT = {
  coverage: 1,
  pendingImages: 0,
  loadingVideos: 0,
  finiteAnimations: 0,
  skeletons: 0,
  shifting: false,
  fadingSignature: '',
  pendingReveals: 0,
  pendingFrames: 0,
  unsizedCanvases: 0,
  canvasClip: null,
  sinceMutation: 1000
}

const EMPTY_VIEWPORT = { ...QUIET_VIEWPORT, coverage: 0, sinceMutation: 0 }

const VISUAL_VIEWPORT = { x: 0, y: 0, width: 1280, height: 800 }

const createPage = ({
  screenshot,
  pdf = async () => Buffer.from('pdf'),
  settles = true,
  pageFunctions = {},
  ...methods
} = {}) => {
  const listeners = new Map()
  const evaluated = []
  const handlers = {
    readViewport: () => (settles ? QUIET_VIEWPORT : EMPTY_VIEWPORT),
    readVisualViewport: () => VISUAL_VIEWPORT,
    ...pageFunctions
  }

  const evaluate = async (pageFunction, ...args) => {
    const name = typeof pageFunction === 'function' ? pageFunction.name : pageFunction
    evaluated.push(name)
    const handler = handlers[name]
    return handler ? handler(...args) : undefined
  }

  const frame = { isolatedRealm: () => ({ evaluate }) }

  return {
    evaluated,
    listeners,
    on: (event, fn) => listeners.set(event, fn),
    off: (event, fn) => listeners.get(event) === fn && listeners.delete(event),
    isClosed: () => false,
    url: () => 'https://example.com',
    viewport: () => null,
    mainFrame: () => frame,
    evaluate,
    waitForNetworkIdle: async () => {},
    setContent: async () => {},
    screenshot: screenshot || (async () => (await images()).notWhite),
    pdf,
    ...methods
  }
}

const createGoto = ({
  action = 1000,
  loadTimeout,
  response = { headers: () => ({}) },
  waitUntilAutoDelay = 0
} = {}) => {
  const goto = async (page, { waitUntilAuto } = {}) => {
    goto.navigations += 1
    if (waitUntilAuto) await waitUntilAuto(page, { response, timeout: loadTimeout })
    return { response }
  }
  goto.navigations = 0
  goto.waits = []
  goto.consents = []
  goto.run = async ({ fn, timeout }) => {
    let timer
    const expired = new Promise((resolve, reject) => {
      if (timeout) timer = setTimeout(() => reject(new Error('Promise timed out')), timeout)
    })
    return Promise.race([fn, expired])
      .then(
        value => ({ isRejected: false, value }),
        reason => ({ isRejected: true, reason })
      )
      .finally(() => clearTimeout(timer))
  }
  goto.timeouts = { action: () => action, goto: () => action }
  goto.waitUntilAuto = async (page, opts = {}) => {
    goto.waits.push(opts)
    if (waitUntilAutoDelay) await delay(waitUntilAutoDelay)
  }
  goto.waitForConsent = async (page, opts) => {
    goto.consents.push(opts)
  }
  return goto
}

const withNavigation = (goto, onNavigated) =>
  Object.assign(async (page, opts) => {
    const result = await goto(page, opts)
    onNavigated(opts)
    return result
  }, goto)

module.exports = { CONTEXT_DESTROYED, createGoto, createPage, images, withNavigation }
