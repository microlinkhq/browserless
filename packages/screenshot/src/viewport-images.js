'use strict'

const { evaluateIsolated, withPageHelpers } = require('./evaluate-isolated')

const MIN_IMAGE_SIDE = 32

function isRendered (el) {
  return (
    (typeof el.checkVisibility !== 'function' ||
      el.checkVisibility({ visibilityProperty: true })) &&
    window.getComputedStyle(el).contentVisibility !== 'hidden'
  )
}

// A finished broken image is not pending: waiting will not load it. Opacity is
// ignored so a fade-in hero still counts.
function isPendingReadinessImage (el, rect, viewW, viewH, minSide) {
  const { top, left, bottom, right, width, height } = rect
  if (width < minSide || height < minSide) return false
  if (bottom <= 0 || right <= 0 || top >= viewH || left >= viewW) return false
  if (!isRendered(el)) return false
  const src = el.currentSrc || el.getAttribute('src') || ''
  const lazy =
    el.getAttribute('data-src') ||
    el.getAttribute('data-srcset') ||
    el.getAttribute('data-lazy-src')
  if ((src === '' || src.startsWith('data:')) && lazy) return true
  return !(el.naturalWidth > 0 && el.naturalHeight > 0) && !el.complete
}

function isPendingSettleImage (img, viewW, viewH, minSide) {
  if (img.complete) return false
  const r = img.getBoundingClientRect()
  return (
    r.width > minSide &&
    r.height > minSide &&
    r.bottom > 0 &&
    r.right > 0 &&
    r.top < viewH &&
    r.left < viewW &&
    isRendered(img)
  )
}

// Chrome never settles a decode while the load is unfinished.
async function scanViewportImages (shouldDecode, minSide) {
  const viewH = window.innerHeight || document.documentElement.clientHeight
  const viewW = window.innerWidth || document.documentElement.clientWidth
  const decodes = []
  let pending = false

  for (const el of document.querySelectorAll('img:not([aria-hidden="true"])')) {
    const rect = el.getBoundingClientRect()
    const { top, left, bottom, right, width, height } = rect
    if (
      shouldDecode &&
      el.naturalWidth > 0 &&
      el.naturalHeight > 0 &&
      width > 0 &&
      height > 0 &&
      top >= 0 &&
      left >= 0 &&
      bottom <= viewH &&
      right <= viewW &&
      isRendered(el)
    ) {
      decodes.push(el.decode())
    }
    if (!pending && isPendingReadinessImage(el, rect, viewW, viewH, minSide)) pending = true
  }

  if (shouldDecode) await Promise.all(decodes).catch(() => {})
  return pending
}

const withImageRules = fn =>
  withPageHelpers([isRendered, isPendingReadinessImage, isPendingSettleImage], fn)

const scanWithRules = withImageRules(scanViewportImages)

const waitForViewportImages = (page, { decode = true } = {}) =>
  evaluateIsolated(page, scanWithRules, decode, MIN_IMAGE_SIDE)

module.exports = { waitForViewportImages, withImageRules, isPendingSettleImage, MIN_IMAGE_SIDE }
