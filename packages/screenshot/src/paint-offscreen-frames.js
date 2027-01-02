'use strict'

const debug = require('debug-logfmt')('browserless:screenshot')
const sharp = require('sharp')

const captureUnlessNavigated = require('./capture-unless-navigated')
const reapplyMediaType = require('./reapply-media-type')
const { evaluateIsolated } = require('./evaluate-isolated')
const timeSpan = require('./time-span')

const MAX_PAINT_MS = 5000
const MAX_FRAME_PAINT_MS = 1000
const RESTORE_CALLS = 2
const RASTER_PIXELS = 40000000

const fullPageScale = (width, height, dpr) => {
  const pixels = Math.ceil(width * dpr) * Math.ceil(height * dpr)
  return Math.min(1, Math.sqrt(RASTER_PIXELS / pixels))
}

const scaleWithinRaster = (width, height, dpr) => {
  const scale = fullPageScale(width, height, dpr)
  const deviceWidth = Math.ceil(width * dpr)
  const deviceHeight = Math.ceil(height * dpr)
  if (Math.ceil(deviceWidth * scale) * Math.ceil(deviceHeight * scale) <= RASTER_PIXELS) {
    return scale
  }
  const precision = 1 / Math.max(deviceWidth, deviceHeight)
  let low = 0
  let high = scale
  while (high - low > precision) {
    const mid = (low + high) / 2
    const used = Math.ceil(deviceWidth * mid) * Math.ceil(deviceHeight * mid)
    if (used <= RASTER_PIXELS) low = mid
    else high = mid
  }
  return low
}

const deviceScaleFactor = page => {
  if (typeof page.viewport !== 'function') return 1
  return page.viewport()?.deviceScaleFactor || 1
}

// Chromium does not render the part of a cross-origin iframe that falls
// outside the viewport, and a full page capture does not count as inside it.
const findOffscreenFrames = () => {
  const collectIframes = root => {
    const frames = Array.from(root.querySelectorAll('iframe'))
    for (const el of root.querySelectorAll('*')) {
      if (el.shadowRoot) frames.push(...collectIframes(el.shadowRoot))
    }
    return frames
  }
  const changed = value => Boolean(value) && value !== 'none'
  const named = (value, names) => (value || '').split(',').some(part => names.includes(part.trim()))
  const generatesBox = style => style.display !== 'contents'
  const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'
  const transformable = (node, style) =>
    style.display !== 'inline' || node.namespaceURI === SVG_NAMESPACE
  const sticks = style =>
    style.position === 'sticky' &&
    (style.top !== 'auto' ||
      style.right !== 'auto' ||
      style.bottom !== 'auto' ||
      style.left !== 'auto')
  const containingBlock = (node, style) => {
    if (!generatesBox(style)) return false
    const filters =
      node !== document.documentElement &&
      (changed(style.filter) ||
        changed(style.backdropFilter) ||
        named(style.willChange, ['filter', 'backdrop-filter']))
    if (!transformable(node, style)) return filters
    return (
      filters ||
      changed(style.transform) ||
      changed(style.translate) ||
      changed(style.rotate) ||
      changed(style.scale) ||
      changed(style.perspective) ||
      changed(style.offsetPath) ||
      style.contentVisibility === 'auto' ||
      style.transformStyle === 'preserve-3d' ||
      /\b(?:paint|strict|content|layout)\b/.test(style.contain || '') ||
      named(style.willChange, [
        'transform',
        'perspective',
        'translate',
        'rotate',
        'scale',
        'contain',
        'offset-path',
        'content-visibility',
        'transform-style'
      ])
    )
  }
  const nextNode = node => {
    if (node.assignedSlot) return node.assignedSlot
    if (node.parentElement) return node.parentElement
    const root = node.getRootNode()
    return root && root.host ? root.host : null
  }
  const movesWithDocument = start => {
    let node = start
    while (node && node.nodeType === 1) {
      const style = window.getComputedStyle(node)
      if (generatesBox(style) && style.position === 'fixed') {
        let ancestor = nextNode(node)
        let moves = false
        while (ancestor && ancestor.nodeType === 1) {
          const ancestorStyle = window.getComputedStyle(ancestor)
          if (!moves && containingBlock(ancestor, ancestorStyle)) {
            moves = true
          }
          if (moves && generatesBox(ancestorStyle) && sticks(ancestorStyle)) return false
          ancestor = nextNode(ancestor)
        }
        return moves
      }
      node = nextNode(node)
      if (!node) return true
    }
    return true
  }
  const pinned = el => {
    for (let node = el; node && node.nodeType === 1; node = nextNode(node)) {
      if (window.getComputedStyle(node).position === 'fixed' && !movesWithDocument(node)) {
        return true
      }
    }
    return false
  }
  return collectIframes(document).filter(el => {
    if (el.contentDocument !== null || pinned(el)) return false
    const { right, bottom, width, height } = el.getBoundingClientRect()
    return (
      width > 1 &&
      height > 1 &&
      bottom > window.innerHeight &&
      right > 0 &&
      el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
  })
}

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

const scrollToTop = () => window.scrollTo({ top: 0, left: 0, behavior: 'instant' })

const clampClip = clip => {
  const x = Math.max(0, clip.x)
  const y = Math.max(0, clip.y)
  const width = clip.x + clip.width - x
  const height = clip.y + clip.height - y
  if (width < 1 || height < 1) return null
  return { x, y, width, height }
}

const sameClip = (left, right) =>
  left.x === right.x &&
  left.y === right.y &&
  left.width === right.width &&
  left.height === right.height

const releaseHandle = handle => {
  if (handle && typeof handle.dispose === 'function') handle.dispose().catch(() => {})
}

const releaseHandles = map => {
  if (!map || typeof map.values !== 'function') return
  for (const handle of map.values()) releaseHandle(handle)
}

const roundClip = clip => {
  const x = Math.round(clip.x)
  const y = Math.round(clip.y)
  return {
    x,
    y,
    width: Math.round(clip.width + clip.x - x),
    height: Math.round(clip.height + clip.y - y)
  }
}

const CLIP_BACKGROUND = { r: 0, g: 0, b: 0, a: 0 }

const settleWithin = (work, budget) => {
  let timer
  const limit = new Promise(resolve => {
    timer = setTimeout(resolve, budget)
  })
  return Promise.race([work, limit]).finally(() => clearTimeout(timer))
}

const releaseClipSession = async (page, slot, budget = MAX_FRAME_PAINT_MS) => {
  slot.cancelled = true
  const session = slot.session
  if (session === undefined || slot.released) return
  slot.released = true
  const primary = typeof page._client === 'function' ? page._client() : null
  const clear =
    slot.transparent && primary && typeof primary.send === 'function'
      ? primary.send('Emulation.setDefaultBackgroundColorOverride', {}).catch(() => {})
      : undefined
  const detach = session
    .detach()
    .catch(() => {})
    .then(() => reapplyMediaType(page, slot.mediaType))
  const cleanup = clear === undefined ? detach : Promise.all([detach, clear])
  await settleWithin(cleanup, budget)
}

const captureClip = async (page, clip, omitBackground, slot, cleanupBudget) => {
  const scale = scaleWithinRaster(clip.width, clip.height, deviceScaleFactor(page))
  const session = await page.createCDPSession()
  slot.session = session
  if (slot.cancelled) return releaseClipSession(page, slot, cleanupBudget())
  if (omitBackground) {
    slot.transparent = true
    await session.send('Emulation.setDefaultBackgroundColorOverride', { color: CLIP_BACKGROUND })
    if (slot.cancelled) return releaseClipSession(page, slot, cleanupBudget())
  }
  await reapplyMediaType(page, slot.mediaType)
  if (slot.cancelled) return releaseClipSession(page, slot, cleanupBudget())
  return captureUnlessNavigated(page, session, {
    format: 'png',
    optimizeForSpeed: false,
    fromSurface: true,
    captureBeyondViewport: true,
    clip: { x: clip.x, y: clip.y, width: clip.width, height: clip.height, scale }
  })
}

const paintFrame = async (page, element, { bounded, omitBackground, mediaType, cleanupBudget }) => {
  const target = await bounded(() => element.evaluate(readContentBox))
  if (!target || target.width < 1 || target.height < 1) return null
  if (!(await bounded(() => element.evaluate(scrollToFirstRow, target.x, target.y)))) return null
  const frame = await bounded(() => element.contentFrame())
  const isPainted =
    frame && (await bounded(() => frame.isolatedRealm().evaluate(nextPaint), MAX_FRAME_PAINT_MS))
  if (!isPainted) return null
  const clip = await bounded(() => element.evaluate(readContentBox))
  const clamped = clip && clampClip(clip)
  const visible = clamped && roundClip(clamped)
  if (!visible) return null
  const slot = {
    session: undefined,
    cancelled: false,
    released: false,
    transparent: false,
    mediaType
  }
  let attempt
  let image
  try {
    image = await bounded(() => {
      attempt = captureClip(page, visible, omitBackground, slot, cleanupBudget)
      return attempt
    })
  } finally {
    if (attempt) attempt.catch(() => {})
    await releaseClipSession(page, slot, cleanupBudget())
  }
  if (!image) return null
  return { image, clip: visible }
}

const paintOffscreenFrames = async (
  page,
  { goto, timeout, omitBackground, mediaType, clock = timeSpan }
) => {
  const duration = clock()
  const budget = Math.min(MAX_PAINT_MS, timeout)
  const restoreTimeout = Math.min(
    MAX_FRAME_PAINT_MS,
    Math.max(1, Math.floor(budget / (RESTORE_CALLS + 1)))
  )
  const captureBudget = Math.max(1, budget - RESTORE_CALLS * restoreTimeout)
  const remaining = () => captureBudget - duration()
  const bounded = async (start, limit = budget) => {
    const slice = Math.min(limit, remaining())
    if (slice < 1) return
    return (await goto.run({ fn: Promise.resolve().then(start), timeout: slice })).value
  }

  let discovery
  const list = await bounded(() => {
    discovery = page.mainFrame().isolatedRealm().evaluateHandle(findOffscreenFrames)
    return discovery
  })
  if (!list) {
    if (discovery) discovery.then(releaseHandle).catch(() => {})
    return []
  }
  let properties
  const listed = await bounded(() => {
    properties = list.getProperties()
    return properties
  })
  if (!listed && properties) properties.then(releaseHandles).catch(() => {})
  const handles = listed ? [...listed.values()] : []
  const elements = handles.map(handle => handle.asElement()).filter(Boolean)

  const shots = []
  try {
    for (const element of elements) {
      const frame = await paintFrame(page, element, {
        bounded,
        omitBackground,
        mediaType,
        cleanupBudget: () => Math.max(1, Math.min(restoreTimeout, remaining()))
      })
      if (frame) shots.push({ element, frame })
    }
    if (elements.length > 0) {
      await Promise.resolve()
        .then(() => goto.run({ fn: evaluateIsolated(page, scrollToTop), timeout: restoreTimeout }))
        .then(() => goto.run({ fn: evaluateIsolated(page, nextPaint), timeout: restoreTimeout }))
        .catch(() => {})
    }
    const snapshots = []
    for (const { element, frame } of shots) {
      const slice = Math.min(budget, remaining())
      if (slice < 1) {
        snapshots.push(frame)
        continue
      }
      const measured = await goto.run({
        fn: Promise.resolve().then(() => element.evaluate(readContentBox)),
        timeout: slice
      })
      if (measured.isRejected) {
        const message = measured.reason && measured.reason.message
        if (typeof message === 'string' && message.includes('timed out')) snapshots.push(frame)
        continue
      }
      const box = measured.value
      const clamped = box && clampClip(box)
      const visible = clamped && roundClip(clamped)
      if (visible && sameClip(visible, frame.clip)) snapshots.push(frame)
    }
    if (elements.length > 0) {
      debug('paintOffscreenFrames', {
        frames: elements.length,
        snapshots: snapshots.length,
        duration: duration()
      })
    }
    return snapshots
  } finally {
    const dispose = Promise.all([list, ...handles].map(handle => handle.dispose().catch(() => {})))
    const slice = Math.min(restoreTimeout, budget - duration())
    if (slice >= 1) await goto.run({ fn: dispose, timeout: slice })
  }
}

const outputEdges = (clip, factor) => {
  const left = Math.round(clip.x * factor)
  const right = Math.round((clip.x + clip.width) * factor)
  const top = Math.round(clip.y * factor)
  const bottom = Math.round((clip.y + clip.height) * factor)
  return { left, top, width: right - left, height: bottom - top }
}

const frameOverlay = async (frame, { dpr, scale, width, height }) => {
  const edges = outputEdges(frame.clip, dpr * scale)
  const rawLeft = edges.left
  const rawTop = edges.top
  const rawWidth = edges.width
  const rawHeight = edges.height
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
  return { input, left, top, width: cropWidth, height: cropHeight }
}

const placeSnapshots = async (shot, frames, { dpr, scale, quality }) => {
  const { width, height, format, hasAlpha } = await sharp(shot).metadata()
  const overlays = []
  for (const frame of frames) {
    const overlay = await frameOverlay(frame, { dpr, scale, width, height })
    if (!overlay) continue
    if (hasAlpha) {
      const hole = await sharp({
        create: {
          width: overlay.width,
          height: overlay.height,
          channels: 4,
          background: { r: 0, g: 0, b: 0, alpha: 1 }
        }
      })
        .png()
        .toBuffer()
      overlays.push({ input: hole, left: overlay.left, top: overlay.top, blend: 'dest-out' })
    }
    overlays.push({ input: overlay.input, left: overlay.left, top: overlay.top })
  }
  if (overlays.length === 0) return shot
  const pipeline = sharp(shot).composite(overlays)
  const lossyQuality = quality === undefined ? undefined : Math.max(1, Math.round(quality))
  if (lossyQuality !== undefined && format === 'jpeg') pipeline.jpeg({ quality: lossyQuality })
  if (lossyQuality !== undefined && format === 'webp') pipeline.webp({ quality: lossyQuality })
  return pipeline.toBuffer()
}

module.exports = paintOffscreenFrames
module.exports.findOffscreenFrames = findOffscreenFrames
module.exports.fullPageScale = fullPageScale
module.exports.scaleWithinRaster = scaleWithinRaster
module.exports.placeSnapshots = placeSnapshots
