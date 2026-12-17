'use strict'

const debug = require('debug-logfmt')('browserless:screenshot')
const sharp = require('sharp')

const { evaluateIsolated } = require('./evaluate-isolated')
const timeSpan = require('./time-span')

const MAX_PAINT_MS = 5000
const MAX_FRAME_PAINT_MS = 1000

// Chromium does not render the part of a cross-origin iframe that falls
// outside the viewport, and a full page capture does not count as inside it.
const findOffscreenFrames = () =>
  Array.from(document.querySelectorAll('iframe')).filter(el => {
    if (el.contentDocument !== null) return false
    const { right, bottom, width, height } = el.getBoundingClientRect()
    return (
      width > 1 &&
      height > 1 &&
      bottom > window.innerHeight &&
      right > 0 &&
      el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
  })

const readContentBox = el => {
  const { top, left, width, height } = el.getBoundingClientRect()
  const style = window.getComputedStyle(el)
  const px = property => parseFloat(style[property])
  const scaleX = width / el.offsetWidth
  const scaleY = height / el.offsetHeight
  return {
    x: left + window.scrollX + (px('borderLeftWidth') + px('paddingLeft')) * scaleX,
    y: top + window.scrollY + (px('borderTopWidth') + px('paddingTop')) * scaleY,
    width: (el.clientWidth - px('paddingLeft') - px('paddingRight')) * scaleX,
    height: (el.clientHeight - px('paddingTop') - px('paddingBottom')) * scaleY
  }
}

// One visible row is enough to render the whole frame, and at the bottom edge
// no fixed header of the page can cover it.
const scrollToFirstRow = (el, x, y) =>
  new Promise(resolve => {
    const contentLeft = x - window.scrollX
    let left = window.scrollX
    if (contentLeft >= window.innerWidth) left += contentLeft - window.innerWidth + 1
    window.scrollTo({ top: y - window.innerHeight + 1, left, behavior: 'instant' })
    const observer = new window.IntersectionObserver(([{ isIntersecting }]) => {
      observer.disconnect()
      resolve(isIntersecting)
    })
    observer.observe(el)
  })

const nextPaint = () =>
  new Promise(resolve =>
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve(true)))
  )

const showAsBackground = (el, image) =>
  new Promise(resolve => {
    const url = `data:image/png;base64,${image}`
    const probe = new window.Image()
    probe.onload = () => resolve(true)
    probe.onerror = () => resolve(false)
    el.style.setProperty(
      'background',
      `url(${url}) 0 0 / 100% 100% no-repeat content-box`,
      'important'
    )
    probe.src = url
  })

const scrollToTop = () => window.scrollTo({ top: 0, left: 0, behavior: 'instant' })

const paintFrame = async (page, element, { bounded, omitBackground }) => {
  const target = await bounded(element.evaluate(readContentBox))
  if (!target || target.width < 1 || target.height < 1) return null
  if (!(await bounded(element.evaluate(scrollToFirstRow, target.x, target.y)))) return null
  const frame = await bounded(element.contentFrame())
  const isPainted =
    frame && (await bounded(frame.isolatedRealm().evaluate(nextPaint), MAX_FRAME_PAINT_MS))
  if (!isPainted) return null
  const clip = await bounded(element.evaluate(readContentBox))
  if (!clip) return null
  const image = await bounded(
    page.screenshot({
      captureBeyondViewport: true,
      clip,
      encoding: 'base64',
      omitBackground,
      type: 'png'
    })
  )
  if (!image) return null
  const shown = (await bounded(element.evaluate(showAsBackground, image))) === true
  return shown ? null : { image, clip }
}

/**
 * Gives every cross-origin iframe outside the viewport a picture of itself as its
 * background, which is what a full page capture shows where Chromium left the
 * frame unrendered.
 */
const paintOffscreenFrames = async (page, { goto, timeout, omitBackground }) => {
  const duration = timeSpan()
  const budget = Math.min(MAX_PAINT_MS, timeout)
  const remaining = () => budget - duration()
  const bounded = async (promise, limit = budget) =>
    (await goto.run({ fn: promise, timeout: Math.max(1, Math.min(limit, remaining())) })).value

  const list = await bounded(page.mainFrame().isolatedRealm().evaluateHandle(findOffscreenFrames))
  if (!list) return []
  const properties = await bounded(list.getProperties())
  const handles = properties ? [...properties.values()] : []
  const elements = handles.map(handle => handle.asElement()).filter(Boolean)

  const refused = []
  try {
    if (elements.length === 0) return []
    for (const element of elements) {
      if (remaining() <= 0) break
      const frame = await paintFrame(page, element, { bounded, omitBackground })
      if (frame) refused.push(frame)
    }
    return refused
  } finally {
    if (elements.length > 0) {
      await Promise.resolve()
        .then(() => goto.run({ fn: evaluateIsolated(page, scrollToTop), timeout }))
        .then(() => goto.run({ fn: evaluateIsolated(page, nextPaint), timeout }))
        .catch(() => {})
      debug('paintOffscreenFrames', {
        frames: elements.length,
        refused: refused.length,
        duration: duration()
      })
    }
    await Promise.all([list, ...handles].map(handle => handle.dispose().catch(() => {})))
  }
}

const frameOverlay = async (frame, { dpr, scale, width, height }) => {
  const rawLeft = Math.round(frame.clip.x * dpr * scale)
  const rawTop = Math.round(frame.clip.y * dpr * scale)
  const rawWidth = Math.max(1, Math.round(frame.clip.width * dpr * scale))
  const rawHeight = Math.max(1, Math.round(frame.clip.height * dpr * scale))
  const cropLeft = Math.max(0, -rawLeft)
  const cropTop = Math.max(0, -rawTop)
  const left = Math.max(0, rawLeft)
  const top = Math.max(0, rawTop)
  const cropWidth = Math.min(rawWidth - cropLeft, width - left)
  const cropHeight = Math.min(rawHeight - cropTop, height - top)
  if (cropWidth < 1 || cropHeight < 1) return null
  let input = await sharp(Buffer.from(frame.image, 'base64'))
    .resize(rawWidth, rawHeight, { fit: 'fill' })
    .toBuffer()
  if (cropLeft !== 0 || cropTop !== 0 || cropWidth !== rawWidth || cropHeight !== rawHeight) {
    input = await sharp(input)
      .extract({ left: cropLeft, top: cropTop, width: cropWidth, height: cropHeight })
      .toBuffer()
  }
  return { input, left, top }
}

const placeRefusedFrames = async (shot, frames, { dpr, scale }) => {
  const { width, height } = await sharp(shot).metadata()
  const overlays = []
  for (const frame of frames) {
    const overlay = await frameOverlay(frame, { dpr, scale, width, height })
    if (overlay) overlays.push(overlay)
  }
  if (overlays.length === 0) return shot
  return sharp(shot).composite(overlays).toBuffer()
}

module.exports = paintOffscreenFrames
module.exports.placeRefusedFrames = placeRefusedFrames
