'use strict'

const { evaluateIsolated } = require('./evaluate-isolated')
const captureUnlessNavigated = require('./capture-unless-navigated')

const TRANSPARENT = { r: 0, g: 0, b: 0, a: 0 }
const LOSSY_TYPES = new Set(['jpeg', 'webp'])
const ALPHA_TYPES = new Set(['png', 'webp'])

const roundClip = clip => {
  const x = Math.round(clip.x)
  const y = Math.round(clip.y)
  return {
    x,
    y,
    width: Math.round(clip.width + clip.x - x),
    height: Math.round(clip.height + clip.y - y),
    scale: clip.scale
  }
}

const readVisualViewport = () => {
  const { height, pageLeft: x, pageTop: y, width } = window.visualViewport
  return { x, y, height, width }
}

const readDocumentScrollSize = () => ({
  width: document.documentElement.scrollWidth,
  height: document.documentElement.scrollHeight
})

const intersectClip = (clip, viewport) => {
  const x = Math.max(clip.x, viewport.x)
  const y = Math.max(clip.y, viewport.y)
  return {
    x,
    y,
    width: Math.max(Math.min(clip.x + clip.width, viewport.x + viewport.width) - x, 0),
    height: Math.max(Math.min(clip.y + clip.height, viewport.y + viewport.height) - y, 0)
  }
}

const assertScreenshotOpts = ({ type, quality, clip, fullPage }) => {
  if (quality !== undefined) {
    if (quality < 0 || quality > 100) {
      throw new Error(`Expected 'quality' (${quality}) to be between 0 and 100, inclusive.`)
    }
    if (!LOSSY_TYPES.has(type)) {
      throw new Error(`${type} screenshots do not support 'quality'.`)
    }
  }
  if (!clip) return
  if (clip.width <= 0) throw new Error("'width' in 'clip' must be positive.")
  if (clip.height <= 0) throw new Error("'height' in 'clip' must be positive.")
  if (fullPage) throw new Error("'clip' and 'fullPage' are mutually exclusive")
}

const captureClip = async (page, clip, captureBeyondViewport) => {
  const rounded = roundClip(clip)
  const visible = captureBeyondViewport
    ? rounded
    : intersectClip(rounded, await evaluateIsolated(page, readVisualViewport))
  return { ...visible, scale: visible.scale ?? 1 }
}

const withDocumentViewport = async (page, fn) => {
  const viewport = page.viewport()
  await page.setViewport({ ...viewport, ...(await evaluateIsolated(page, readDocumentScrollSize)) })
  try {
    return await fn()
  } finally {
    await page.setViewport(viewport).catch(() => {})
  }
}

const withTransparentBackground = async (client, fn) => {
  await client.send('Emulation.setDefaultBackgroundColorOverride', { color: TRANSPARENT })
  try {
    return await fn()
  } finally {
    await client.send('Emulation.setDefaultBackgroundColorOverride', {}).catch(() => {})
  }
}

const noop = () => {}

const lastCapture = new WeakMap()

const afterLastCapture = (page, capture) => {
  const captured = Promise.resolve(lastCapture.get(page)).then(capture)
  lastCapture.set(page, captured.then(noop, noop))
  return captured
}

const takeScreenshot = async (page, opts = {}) => {
  const { quality, clip, fullPage, omitBackground } = opts
  const type = opts.type ?? 'png'
  assertScreenshotOpts({ type, quality, clip, fullPage })
  const captureBeyondViewport = clip || fullPage ? opts.captureBeyondViewport ?? true : false

  const send = async client => {
    const data = await captureUnlessNavigated(page, client, {
      format: type,
      optimizeForSpeed: opts.optimizeForSpeed ?? false,
      fromSurface: opts.fromSurface ?? true,
      ...(quality !== undefined ? { quality: Math.round(quality) } : {}),
      ...(clip ? { clip: await captureClip(page, clip, captureBeyondViewport) } : {}),
      captureBeyondViewport
    })
    return Buffer.from(data, 'base64')
  }

  const capture = () => {
    const client = page._client()
    return omitBackground && ALPHA_TYPES.has(type)
      ? withTransparentBackground(client, () => send(client))
      : send(client)
  }

  return afterLastCapture(page, () =>
    fullPage && !captureBeyondViewport ? withDocumentViewport(page, capture) : capture()
  )
}

module.exports = {
  takeScreenshot,
  intersectClip,
  roundClip,
  readVisualViewport,
  readDocumentScrollSize
}
