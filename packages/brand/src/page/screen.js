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
  {
    candidatesKey,
    documentKey,
    top,
    track = [],
    masked = [],
    wiped = [],
    settled = false,
    readsScreen = true
  },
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
  const SHARE_EPSILON = 0.01
  const AREA_EPSILON = 1
  const ANIMATION_END_MARGIN_MS = 1
  const MAX_SEEK_AHEAD_MS = 5000
  const layers = globalThis[`${candidatesKey}:layers`] ?? []
  const placed = globalThis[`${candidatesKey}:placed`] ?? []
  const MOVED_TOLERANCE_PX = 2
  const differs = (a, b) => a.some((edge, side) => Math.abs(edge - b[side]) > MOVED_TOLERANCE_PX)
  const hasMoved = (index, rect) => {
    if (!placed[index]) return false
    const [left, top, right, bottom, scrollY] = placed[index]
    const inPage = [rect.left, rect.top + window.scrollY, rect.right, rect.bottom + window.scrollY]
    const inViewport = [rect.left, rect.top, rect.right, rect.bottom]
    return (
      differs(inPage, [left, top, right, bottom]) &&
      differs(inViewport, [left, top - scrollY, right, bottom - scrollY])
    )
  }
  const maskedIndices = new Set(masked)
  const wipedIndices = new Set(wiped)
  const isInViewport = rect =>
    rect.bottom > 0 &&
    rect.top < window.innerHeight &&
    rect.right > 0 &&
    rect.left < window.innerWidth
  const isNearViewport = rect =>
    rect.bottom > -window.innerHeight && rect.top < 2 * window.innerHeight
  const placesNow = () => {
    let clip = null
    const places = new Map()
    const clipNow = () => (clip ??= createClip({ documentKey }, paint))
    const placeAt = (element, rect) => {
      if (!places.has(element)) {
        places.set(element, clipNow().placeOf(element, window.getComputedStyle(element), rect))
      }
      return places.get(element)
    }
    const shownBox = (index, element, rect) => {
      if (!maskedIndices.has(index)) return [rect.left, rect.top, rect.right, rect.bottom, 1]
      const { box, share } = placeAt(element, rect)
      return share > 0 ? [box.left, box.top, box.right, box.bottom, share] : [0, 0, 0, 0, 0]
    }
    const isClippedInView = element =>
      isInViewport(clipNow().clipAround(element, window.getComputedStyle(element)))
    return { shownBox, placeAt, isClippedInView }
  }
  const endsSoon = animation => {
    const { delay, activeDuration } = animation.effect.getComputedTiming()
    const remaining = delay + activeDuration - (animation.currentTime ?? 0)
    return remaining / animation.playbackRate <= MAX_SEEK_AHEAD_MS
  }
  const isSeekable = animation =>
    animation.playState === 'running' &&
    animation.timeline === document.timeline &&
    animation.playbackRate > 0 &&
    animation.effect?.target instanceof window.Element &&
    endsSoon(animation)
  const isClipping = style =>
    [style.overflowX, style.overflowY].some(overflow => overflow !== 'visible') ||
    style.clipPath !== 'none'
  const measureTargets = (clip, targets) =>
    new Map(
      targets.map(target => {
        const style = window.getComputedStyle(target)
        const rect = target.getBoundingClientRect()
        return [
          target,
          {
            share: clip.placeOf(target, style, rect).share,
            area: clip.visibleArea(clip.paintBoxOf(style, rect))
          }
        ]
      })
    )
  const measureShares = (clip, elements) =>
    new Map(
      [...elements].map(element => [
        element,
        clip.placeOf(element, window.getComputedStyle(element), element.getBoundingClientRect())
          .share
      ])
    )
  const MAX_SIBLINGS_PER_LEVEL = 20
  const siblingsOnPath = (target, element) => {
    const siblings = []
    for (let node = element; node !== target; node = node.parentElement) {
      const nearest = Array.prototype.slice.call(
        node.parentElement.children,
        0,
        MAX_SIBLINGS_PER_LEVEL
      )
      for (const sibling of nearest) {
        if (sibling !== node) siblings.push(sibling)
      }
    }
    return siblings
  }
  const seekToEnd = animations => {
    const saved = animations.map(animation => animation.currentTime)
    for (const animation of animations) {
      const { delay, activeDuration } = animation.effect.getComputedTiming()
      animation.currentTime = delay + activeDuration - ANIMATION_END_MARGIN_MS
    }
    return () =>
      animations.forEach((animation, position) => {
        animation.currentTime = saved[position]
      })
  }
  const grows = (target, before, after) =>
    isClipping(window.getComputedStyle(target)) &&
    after.get(target).area - before.get(target).area > AREA_EPSILON
  const seekEnds = candidates => {
    const animations = pageAnimations().filter(isSeekable)
    if (!animations.length) return new Map()
    const targets = [...new Set(animations.map(animation => animation.effect.target))]
    const startClip = createClip({ documentKey }, paint)
    const clipperOfTarget = new Map(targets.map(target => [target, startClip.clipperOf(target)]))
    const carriers = new Map(
      candidates.map(([, element]) => [
        element,
        targets.filter(target => target !== element && target.contains(element))
      ])
    )
    const siblingsUnder = new Map()
    for (const [element, carriedBy] of carriers) {
      for (const target of carriedBy) {
        if (!siblingsUnder.has(target)) siblingsUnder.set(target, new Set())
        siblingsOnPath(target, element).forEach(sibling => siblingsUnder.get(target).add(sibling))
      }
    }
    const watched = new Set([
      ...[...carriers.keys()].filter(element => carriers.get(element).length),
      ...[...siblingsUnder.values()].flatMap(siblings => [...siblings])
    ])
    const before = measureTargets(startClip, targets)
    const sharesBefore = measureShares(startClip, watched)
    const restore = seekToEnd(animations)
    let after
    let sharesAfter
    let ends
    try {
      const endClip = createClip({ documentKey }, paint)
      after = measureTargets(endClip, targets)
      sharesAfter = measureShares(endClip, watched)
      const endOpacity = opacityChain()
      ends = candidates.map(([index, element]) => [
        index,
        element,
        {
          ...endClip.placeOf(
            element,
            window.getComputedStyle(element),
            element.getBoundingClientRect()
          ),
          opacity: shownOpacity(endOpacity, element)
        }
      ])
    } finally {
      restore()
    }
    const shareChange = target => after.get(target).share - before.get(target).share
    const watchedChange = element => sharesAfter.get(element) - sharesBefore.get(element)
    const rises = target => shareChange(target) > SHARE_EPSILON || grows(target, before, after)
    const swaps = target =>
      [...(siblingsUnder.get(target) ?? [])].some(
        sibling => watchedChange(sibling) < -SHARE_EPSILON
      )
    const leaving = new Set(
      targets
        .filter(target => shareChange(target) < -SHARE_EPSILON || swaps(target))
        .map(target => clipperOfTarget.get(target))
        .filter(Boolean)
    )
    const isLeaving = target => leaving.has(clipperOfTarget.get(target))
    const entering = targets.filter(target => !isLeaving(target) && rises(target))
    const carriesIn = element =>
      carriers.get(element).some(target => !isLeaving(target)) &&
      watchedChange(element) > SHARE_EPSILON
    const isEntering = element =>
      entering.some(target => target === element || target.contains(element)) || carriesIn(element)
    return new Map(
      ends.filter(([, element]) => isEntering(element)).map(([index, , place]) => [index, place])
    )
  }
  const trackedOpacity = opacityChain()
  const beforeScroll = placesNow()
  const tracked = track.flatMap(index => {
    const element = layers[index]
    if (!element?.isConnected) return []
    const rect = element.getBoundingClientRect()
    const isMasked = maskedIndices.has(index)
    if (isMasked && !wipedIndices.has(index) && !isInViewport(rect)) return []
    const [left, boxTop, right, bottom, share] = beforeScroll.shownBox(index, element, rect)
    const opacity = shownOpacity(trackedOpacity, element)
    return [[index, left, boxTop, right, bottom, opacity, share]]
  })
  const before = window.scrollY
  if (top === null) return { before, tracked }
  if (!settled) await settleScroll(top)
  if (!readsScreen) return { before, tracked }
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
  const rects = []
  const moved = []
  const unsettled = []
  const maskedInView = []
  const maskedOutOfView = []
  layers.forEach((element, index) => {
    if (!element.isConnected) return
    const rect = element.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const isMasked = maskedIndices.has(index)
    if (!isInViewport(rect)) {
      if (isMasked && isNearViewport(rect) && afterScroll.isClippedInView(element)) {
        maskedOutOfView.push([index, element])
      }
      return
    }
    const [left, boxTop, right, bottom, share] = afterScroll.shownBox(index, element, rect)
    rects.push([index, left, boxTop, right, bottom, ...livePaint(element), share])
    if (isMasked) maskedInView.push([index, element, rects.at(-1)])
    else if (hasMoved(index, rect)) {
      const { box, share } = afterScroll.placeAt(element, rect)
      if (share > 0) moved.push([index, box.left, box.top, box.right, box.bottom, share])
    }
    if (isAnimated(element) === 0) unsettled.push(index)
  })
  const endCandidates = [
    ...maskedInView.map(([index, element]) => [index, element]),
    ...maskedOutOfView
  ]
  const ends = endCandidates.length ? seekEnds(endCandidates) : new Map()
  const endOf = index => {
    const end = ends.get(index)
    return end
      ? [end.box.left, end.box.top, end.box.right, end.box.bottom, end.share, end.opacity]
      : null
  }
  for (const [index, , entry] of maskedInView) {
    const end = endOf(index)
    if (end) entry.push(...end)
  }
  for (const [index, element] of maskedOutOfView) {
    rects.push([index, 0, 0, 0, 0, ...livePaint(element), 0, ...(endOf(index) ?? [])])
  }
  return {
    before,
    tracked,
    scrollY: window.scrollY,
    width,
    height,
    rects,
    moved,
    unsettled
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
