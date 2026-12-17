'use strict'

const debug = require('debug-logfmt')('browserless:screenshot')

const { evaluateIsolated } = require('./evaluate-isolated')
const timeSpan = require('./time-span')

const MAX_PAINT_MS = 5000
const MAX_FRAME_PAINT_MS = 1000

// Chromium does not render a cross-origin iframe while it is outside the
// viewport, and a full page capture does not count as being inside it.
const findOffscreenFrames = () =>
  Array.from(document.querySelectorAll('iframe')).filter(el => {
    if (el.contentDocument !== null) return false
    const { top, left, right, width, height } = el.getBoundingClientRect()
    return (
      width > 1 &&
      height > 1 &&
      top >= window.innerHeight &&
      left < window.innerWidth &&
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
const scrollToFirstRow = (el, y) =>
  new Promise(resolve => {
    window.scrollTo({ top: y - window.innerHeight + 1, behavior: 'instant' })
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
  el.style.setProperty(
    'background',
    `url(data:image/png;base64,${image}) 0 0 / 100% 100% no-repeat content-box`,
    'important'
  )

const scrollToTop = () => window.scrollTo({ top: 0, left: 0, behavior: 'instant' })

const paintFrame = async (page, element, { bounded, omitBackground }) => {
  const target = await bounded(element.evaluate(readContentBox))
  if (!target || target.width < 1 || target.height < 1) return false
  if (!(await bounded(element.evaluate(scrollToFirstRow, target.y)))) return false
  const frame = await bounded(element.contentFrame())
  const isPainted =
    frame && (await bounded(frame.isolatedRealm().evaluate(nextPaint), MAX_FRAME_PAINT_MS))
  if (!isPainted) return false
  const clip = await bounded(element.evaluate(readContentBox))
  if (!clip) return false
  const image = await bounded(
    page.screenshot({
      captureBeyondViewport: true,
      clip,
      encoding: 'base64',
      omitBackground,
      type: 'png'
    })
  )
  if (!image) return false
  await bounded(element.evaluate(showAsBackground, image))
  return true
}

/**
 * Gives every cross-origin iframe below the viewport a picture of itself as its
 * background, which is what a full page capture shows where Chromium left the
 * frame unrendered. A page whose CSP refuses `data:` images keeps it blank.
 */
const paintOffscreenFrames = async (page, { goto, timeout, omitBackground }) => {
  const duration = timeSpan()
  const budget = Math.min(MAX_PAINT_MS, timeout)
  const remaining = () => budget - duration()
  const bounded = async (promise, limit = budget) =>
    (await goto.run({ fn: promise, timeout: Math.max(1, Math.min(limit, remaining())) })).value

  const list = await bounded(page.mainFrame().isolatedRealm().evaluateHandle(findOffscreenFrames))
  if (!list) return
  const elements = [...(await bounded(list.getProperties())).values()]
    .map(handle => handle.asElement())
    .filter(Boolean)
  if (elements.length === 0) return list.dispose()

  let painted = 0
  for (const element of elements) {
    if (remaining() <= 0) break
    if (await paintFrame(page, element, { bounded, omitBackground })) painted += 1
  }

  await goto.run({ fn: evaluateIsolated(page, scrollToTop), timeout })
  await goto.run({ fn: evaluateIsolated(page, nextPaint), timeout })
  debug('paintOffscreenFrames', { frames: elements.length, painted, duration: duration() })
  await Promise.all([list, ...elements].map(handle => handle.dispose().catch(() => {})))
}

module.exports = paintOffscreenFrames
