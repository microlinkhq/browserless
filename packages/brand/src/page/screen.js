'use strict'

const settleScroll = async top => {
  const FRAME_FALLBACK_MS = 100
  const frame = () =>
    new Promise(resolve => {
      window.requestAnimationFrame(() => resolve())
      setTimeout(resolve, FRAME_FALLBACK_MS)
    })
  window.scrollTo({ top, behavior: 'instant' })
  await frame()
  await new Promise(resolve => setTimeout(resolve, 0))
  await frame()
}

const measureScreen = async (
  { candidatesKey, documentKey, top, track = [], masked = [] },
  { createPaint, createClip, settleScroll }
) => {
  const paint = createPaint()
  const {
    toHex,
    filterOpacity,
    opacityChain,
    shownOpacity,
    isClippedAway,
    isBoxless,
    pageAnimations
  } = paint
  const layers = globalThis[`${candidatesKey}:layers`] ?? []
  const maskedIndices = new Set(masked)
  const HIDDEN_BOX = [0, 0, 0, 0, 0]
  const placesNow = () => {
    let clip = null
    const places = new Map()
    const placeAt = (element, rect) => {
      if (!places.has(element)) {
        clip ??= createClip({ documentKey }, paint)
        places.set(element, clip.placeOf(element, window.getComputedStyle(element), rect))
      }
      return places.get(element)
    }
    const shownBox = (index, element, rect) => {
      if (!maskedIndices.has(index)) return [rect.left, rect.top, rect.right, rect.bottom, 1]
      const { box, share } = placeAt(element, rect)
      return share > 0 ? [box.left, box.top, box.right, box.bottom, share] : HIDDEN_BOX
    }
    const motion = () =>
      masked.flatMap(index => {
        const element = layers[index]
        if (!element?.isConnected) return []
        return [[index, ...placeAt(element, element.getBoundingClientRect()).offset]]
      })
    return { shownBox, motion }
  }
  const beforeScroll = placesNow()
  const trackedBox = beforeScroll.shownBox
  const trackedOpacity = opacityChain()
  const tracked = track.flatMap(index => {
    const element = layers[index]
    if (!element?.isConnected) return []
    const rect = element.getBoundingClientRect()
    const [left, boxTop, right, bottom, share] = trackedBox(index, element, rect)
    return [[index, left, boxTop, right, bottom, shownOpacity(trackedOpacity, element), share]]
  })
  const before = window.scrollY
  if (top === null) return { before, tracked, motion: beforeScroll.motion() }
  await settleScroll(top)
  const width = window.innerWidth
  const height = window.innerHeight
  const animatedTargets = new Set(
    pageAnimations()
      .filter(animation => animation.playState === 'running')
      .map(animation => animation.effect?.target)
      .filter(Boolean)
  )
  const isAnimated = opacityChain(element => (animatedTargets.has(element) ? 0 : 1))
  const opacityOf = opacityChain()
  const isOpacityAnimation = animation =>
    ['running', 'pending'].includes(animation.playState) &&
    (animation instanceof window.CSSTransition
      ? animation.transitionProperty === 'opacity'
      : animation.effect?.getKeyframes().some(frame => 'opacity' in frame))
  const endsAt = animation => {
    const frames = animation.effect.getKeyframes().filter(frame => 'opacity' in frame)
    return frames.length ? parseFloat(frames.at(-1).opacity) : null
  }
  const endOpacityOf = opacityChain((element, style) => {
    if (isBoxless(style)) return 1
    if (isClippedAway(element, style)) return 0
    const ending = element
      .getAnimations()
      .filter(isOpacityAnimation)
      .map(endsAt)
      .filter(opacity => opacity !== null)
    return (ending.length ? ending.at(-1) : parseFloat(style.opacity)) * filterOpacity(style.filter)
  })
  const livePaint = element => [
    toHex(window.getComputedStyle(element).backgroundColor),
    shownOpacity(opacityOf, element),
    shownOpacity(endOpacityOf, element)
  ]
  const afterScroll = placesNow()
  const shownBox = afterScroll.shownBox
  const rects = []
  const unsettled = []
  layers.forEach((element, index) => {
    if (!element.isConnected) return
    const rect = element.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    if (rect.bottom <= 0 || rect.top >= height || rect.right <= 0 || rect.left >= width) return
    const [left, boxTop, right, bottom, share] = shownBox(index, element, rect)
    rects.push([index, left, boxTop, right, bottom, ...livePaint(element), share])
    if (isAnimated(element) === 0) unsettled.push(index)
  })
  return {
    before,
    tracked,
    scrollY: window.scrollY,
    width,
    height,
    rects,
    unsettled,
    motion: afterScroll.motion()
  }
}

const candidateBoxes = ({ candidatesKey }) =>
  (globalThis[candidatesKey] ?? []).map(element => {
    if (!element.isConnected) return null
    const rect = element.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return null
    return { top: rect.top + window.scrollY, bottom: rect.bottom + window.scrollY }
  })

const probeCandidates = async ({ candidatesKey, top }, { createPaint, settleScroll }) => {
  const { parentOf, animationsUnder } = createPaint()
  const MIN_INSET = 4
  const AROUND_OFFSET = 3
  const MAX_TEXT_NODES = 20
  const MAX_GRAPHICS = 10
  await settleScroll(top)

  const unite = (box, rect) =>
    rect.width > 0 && rect.height > 0
      ? {
          left: Math.min(box.left, rect.left),
          top: Math.min(box.top, rect.top),
          right: Math.max(box.right, rect.right),
          bottom: Math.max(box.bottom, rect.bottom)
        }
      : box

  const contentBox = element => {
    let box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity }
    const walker = document.createTreeWalker(element, window.NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    for (
      let index = 0, node = walker.nextNode();
      node && index < MAX_TEXT_NODES;
      index++, node = walker.nextNode()
    ) {
      if (!node.textContent.trim()) continue
      range.selectNodeContents(node)
      box = unite(box, range.getBoundingClientRect())
    }
    for (const graphic of [...element.querySelectorAll('svg, img')].slice(0, MAX_GRAPHICS)) {
      box = unite(box, graphic.getBoundingClientRect())
    }
    return box.left === Infinity ? null : box
  }

  const isAnimating = animation => animation.playState === 'running'

  const isUnsettled = element => {
    if (animationsUnder(element).some(isAnimating)) return true
    for (let node = parentOf(element); node; node = parentOf(node)) {
      if (node.getAnimations().some(isAnimating)) return true
    }
    return false
  }

  const outsidePoint = (rect, y) => {
    if (rect.left - AROUND_OFFSET >= 0) return [rect.left - AROUND_OFFSET, y]
    if (rect.right + AROUND_OFFSET < window.innerWidth) return [rect.right + AROUND_OFFSET, y]
    return null
  }

  const isOnTop = (element, [x, y]) => {
    const hit = element.getRootNode().elementFromPoint(x, y)
    return Boolean(hit) && (hit === element || element.contains(hit))
  }

  const pointsOf = element => {
    if (!element.isConnected || isUnsettled(element)) return null
    const rect = element.getBoundingClientRect()
    if (
      rect.top < 0 ||
      rect.left < 0 ||
      rect.bottom > window.innerHeight ||
      rect.right > window.innerWidth
    ) {
      return null
    }
    const content = contentBox(element)
    const left = content ? content.left - rect.left : rect.width / 4
    const right = content ? rect.right - content.right : rect.width / 4
    if (left < MIN_INSET || right < MIN_INSET) return null
    const y = rect.top + rect.height / 2
    const points = [
      [rect.left + left / 2, y],
      [rect.right - right / 2, y]
    ]
    if (!points.every(point => isOnTop(element, point))) return null
    return { inside: points, around: outsidePoint(rect, y) }
  }

  return { scrollY: window.scrollY, points: (globalThis[candidatesKey] ?? []).map(pointsOf) }
}

module.exports = { settleScroll, measureScreen, candidateBoxes, probeCandidates }
