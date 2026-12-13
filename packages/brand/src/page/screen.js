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
  { candidatesKey, documentKey, top, track = [], masked = [], alone = [] },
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
  const LOOPING_GROUP = -1
  const MAX_SEEK_AHEAD_MS = 5000
  const MAX_PEERS_PER_MOVER = 50
  const layers = globalThis[`${candidatesKey}:layers`] ?? []
  const maskedIndices = new Set(masked)
  const movingAlone = new Set(alone)
  const clippers = (globalThis[`${candidatesKey}:clippers`] ??= { ids: new WeakMap(), count: 0 })
  const peers = (globalThis[`${candidatesKey}:peers`] ??= { ids: new WeakMap(), count: 0 })
  const peerIdOf = element => {
    if (!peers.ids.has(element)) peers.ids.set(element, ++peers.count)
    return peers.ids.get(element)
  }
  const clipperIdOf = clipper => {
    if (!clipper) return 0
    if (!clippers.ids.has(clipper)) clippers.ids.set(clipper, ++clippers.count)
    return clippers.ids.get(clipper)
  }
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
    const groupOf = (element, leaving) => {
      const clipper = clipNow().clipperOf(element)
      return clipNow().isMovedByLoop(element) || leaving.has(clipper)
        ? LOOPING_GROUP
        : clipperIdOf(clipper)
    }
    const motionOf = (element, rect) => {
      const clip = clipNow().clipAround(element, window.getComputedStyle(element))
      const travel = Math.max(
        0,
        clip.left - rect.left,
        rect.right - clip.right,
        clip.top - rect.top,
        rect.bottom - clip.bottom
      )
      return [travel, rect.left + window.scrollX, rect.top + window.scrollY]
    }
    const isClippedInView = element =>
      isInViewport(clipNow().clipAround(element, window.getComputedStyle(element)))
    const siblingsOf = element => {
      const mover = clipNow().moverOf(element) ?? element
      const clipper = clipNow().clipperOf(mover)
      const parent = mover.parentElement
      if (!clipper || !parent || parent === clipper.parentElement) return []
      return [...parent.children]
        .filter(sibling => sibling !== mover)
        .slice(0, MAX_PEERS_PER_MOVER)
        .map(sibling => [sibling, clipper])
    }
    const peerOf = (sibling, clipper) => {
      const rect = sibling.getBoundingClientRect()
      const { share } = placeAt(sibling, rect)
      return [peerIdOf(sibling), share, clipperIdOf(clipper), ...motionOf(sibling, rect).slice(1)]
    }
    return { shownBox, groupOf, motionOf, isClippedInView, siblingsOf, peerOf }
  }
  const endsSoon = animation => {
    const { delay, activeDuration } = animation.effect.getComputedTiming()
    return delay + activeDuration - (animation.currentTime ?? 0) <= MAX_SEEK_AHEAD_MS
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
  const NOTHING_SEEKED = { ends: new Map(), leaving: new Set() }
  const seekEnds = candidates => {
    const animations = pageAnimations().filter(isSeekable)
    if (!animations.length) return NOTHING_SEEKED
    const targets = [...new Set(animations.map(animation => animation.effect.target))]
    const startClip = createClip({ documentKey }, paint)
    const clipperOfTarget = new Map(targets.map(target => [target, startClip.clipperOf(target)]))
    const before = measureTargets(startClip, targets)
    const restore = seekToEnd(animations)
    let after
    let ends
    try {
      const endClip = createClip({ documentKey }, paint)
      after = measureTargets(endClip, targets)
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
    const leaving = new Set(
      targets
        .filter(target => shareChange(target) < -SHARE_EPSILON)
        .map(target => clipperOfTarget.get(target))
        .filter(Boolean)
    )
    const entering = targets.filter(
      target =>
        !leaving.has(clipperOfTarget.get(target)) &&
        (shareChange(target) > SHARE_EPSILON || grows(target, before, after))
    )
    const isEntering = element =>
      entering.some(target => target === element || target.contains(element))
    return {
      ends: new Map(
        ends.filter(([, element]) => isEntering(element)).map(([index, , place]) => [index, place])
      ),
      leaving
    }
  }
  const trackedOpacity = opacityChain()
  const beforeScroll = placesNow()
  const { leaving } = track.some(index => maskedIndices.has(index)) ? seekEnds([]) : NOTHING_SEEKED
  const tracked = track.flatMap(index => {
    const element = layers[index]
    if (!element?.isConnected) return []
    const rect = element.getBoundingClientRect()
    const isMasked = maskedIndices.has(index)
    if (isMasked && !movingAlone.has(index) && !isInViewport(rect)) return []
    const [left, boxTop, right, bottom, share] = beforeScroll.shownBox(index, element, rect)
    const opacity = shownOpacity(trackedOpacity, element)
    const entry = [index, left, boxTop, right, bottom, opacity, share]
    return [
      isMasked
        ? [
            ...entry,
            beforeScroll.groupOf(element, leaving),
            ...beforeScroll.motionOf(element, rect)
          ]
        : entry
    ]
  })
  const peersOfTracked = () => {
    const siblings = new Map()
    for (const index of track) {
      const element = layers[index]
      if (!maskedIndices.has(index) || !element?.isConnected) continue
      for (const [sibling, clipper] of beforeScroll.siblingsOf(element)) { siblings.set(sibling, clipper) }
    }
    return [...siblings].map(([sibling, clipper]) => beforeScroll.peerOf(sibling, clipper))
  }
  const before = window.scrollY
  const trackedAt = document.timeline.currentTime
  if (top === null) return { before, tracked, trackedAt, peers: peersOfTracked() }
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
  const rects = []
  const unsettled = []
  const maskedInView = []
  const maskedOutOfView = []
  const motions = []
  layers.forEach((element, index) => {
    if (!element.isConnected) return
    const rect = element.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const isMasked = maskedIndices.has(index)
    if (!isInViewport(rect)) {
      if (isMasked && isNearViewport(rect) && afterScroll.isClippedInView(element)) {
        maskedOutOfView.push([index, element])
        motions.push([index, ...afterScroll.motionOf(element, rect)])
      }
      return
    }
    const [left, boxTop, right, bottom, share] = afterScroll.shownBox(index, element, rect)
    rects.push([index, left, boxTop, right, bottom, ...livePaint(element), share])
    if (isMasked) {
      maskedInView.push([index, element, rects.at(-1)])
      motions.push([index, ...afterScroll.motionOf(element, rect)])
    }
    if (isAnimated(element) === 0) unsettled.push(index)
  })
  const endCandidates = [
    ...maskedInView.map(([index, element]) => [index, element]),
    ...maskedOutOfView
  ]
  const { ends } = endCandidates.length ? seekEnds(endCandidates) : NOTHING_SEEKED
  const endOf = (index, share) => {
    const end = ends.get(index)
    return end && end.share > share
      ? [end.box.left, end.box.top, end.box.right, end.box.bottom, end.share, end.opacity]
      : null
  }
  for (const [index, , entry] of maskedInView) {
    const end = endOf(index, entry[8])
    if (end) entry.push(...end)
  }
  for (const [index, element] of maskedOutOfView) {
    rects.push([index, 0, 0, 0, 0, ...livePaint(element), 0, ...(endOf(index, 0) ?? [])])
  }
  return {
    before,
    tracked,
    trackedAt,
    frameAt: document.timeline.currentTime,
    scrollY: window.scrollY,
    width,
    height,
    rects,
    motions,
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
