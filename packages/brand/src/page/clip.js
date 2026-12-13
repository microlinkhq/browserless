'use strict'

module.exports = (
  { documentKey, unmasked = new Set() },
  { ownTextNodes, ownTextLength, lengthIn, lengthTokens, parentOf, isBoxless }
) => {
  const MIN_PAINTED_SHARE = 0.5
  const MAX_PAINTED_TEXT_NODES = 50
  const PEERS_PER_SIDE = 25
  const UNBOUNDED = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity }

  const CLIPPING = new Set(['hidden', 'clip'])
  const SCROLLING = new Set(['auto', 'scroll'])
  const MIN_PAGE_SCROLLER_SHARE = 0.5

  const intersect = (a, b) => ({
    left: Math.max(a.left, b.left),
    top: Math.max(a.top, b.top),
    right: Math.min(a.right, b.right),
    bottom: Math.min(a.bottom, b.bottom)
  })

  const canvasWidth = window.visualViewport?.width ?? document.documentElement.clientWidth

  const canvasRect = () => ({
    left: 0,
    top: -window.scrollY,
    right: canvasWidth,
    bottom: Infinity
  })

  const viewportRect = () => ({ left: 0, top: 0, right: canvasWidth, bottom: window.innerHeight })

  const VISIBLE_OVERFLOW = 'visible'

  const isViewportScroller = element =>
    element === document.documentElement ||
    (element === document.body &&
      window.getComputedStyle(document.documentElement).overflowX === VISIBLE_OVERFLOW &&
      window.getComputedStyle(document.documentElement).overflowY === VISIBLE_OVERFLOW)

  const CONTAINING_CONTAIN = /paint|layout|strict|content/
  const CLIPPING_CONTAIN = /paint|strict|content/

  const containsFixed = style =>
    style.transform !== 'none' ||
    style.translate !== 'none' ||
    style.rotate !== 'none' ||
    style.scale !== 'none' ||
    style.perspective !== 'none' ||
    (style.offsetPath ?? 'none') !== 'none' ||
    style.filter !== 'none' ||
    (style.backdropFilter ?? 'none') !== 'none' ||
    /transform|perspective|filter/.test(style.willChange) ||
    CONTAINING_CONTAIN.test(style.contain)

  const containsAbsolute = style => style.position !== 'static' || containsFixed(style)

  const containingBlockOf = (element, position) => {
    const contains = position === 'fixed' ? containsFixed : containsAbsolute
    for (
      let node = parentOf(element);
      node && node !== document.documentElement;
      node = parentOf(node)
    ) {
      const style = window.getComputedStyle(node)
      if (!isBoxless(style) && contains(style)) return node
    }
    return null
  }

  const isPositionedOut = style =>
    !isBoxless(style) && (style.position === 'fixed' || style.position === 'absolute')

  const clippingParentOf = (element, style) =>
    isPositionedOut(style) ? containingBlockOf(element, style.position) : parentOf(element)

  const clipAround = (element, style) => {
    if (unmasked.has(element)) return UNBOUNDED
    const clippingParent = clippingParentOf(element, style)
    return clippingParent === null && style.position === 'fixed' && isPositionedOut(style)
      ? viewportRect()
      : clipRectOf(clippingParent)
  }

  const clipsThrough = (element, ancestor) => {
    let node = element
    while (node && node !== document.documentElement) {
      if (node === ancestor) return true
      node = clippingParentOf(node, window.getComputedStyle(node))
    }
    return false
  }

  const clipperOf = element => {
    let node = clippingParentOf(element, window.getComputedStyle(element))
    while (node && node !== document.documentElement) {
      const style = window.getComputedStyle(node)
      if (ownClip(node, style, node.getBoundingClientRect())) return node
      node = clippingParentOf(node, style)
    }
    return null
  }

  const isIdentity = value => value === 'none' || new window.DOMMatrixReadOnly(value).isIdentity

  const isTranslated = ({ transform, translate }) =>
    !isIdentity(transform) || (translate !== 'none' && !/^(?:0px\s*)+$/.test(`${translate} `))

  const isLooping = node =>
    node.getAnimations().some(animation => animation.effect?.getTiming().iterations === Infinity)

  const isMovedByLoop = element => {
    const clipper = clipperOf(element)
    for (let node = element; node && node !== clipper; node = parentOf(node)) {
      if (isLooping(node)) return true
    }
    return false
  }

  const moverOf = element => {
    const clipper = clipperOf(element)
    for (let node = element; node && node !== clipper; node = parentOf(node)) {
      if (isTranslated(window.getComputedStyle(node)) && !isLooping(node)) return node
    }
    return null
  }

  const unitOf = (mover, clipper) => {
    const path = []
    let unit = mover
    while (
      unit.parentElement &&
      unit.parentElement !== clipper &&
      unit.parentElement.childElementCount === 1
    ) {
      path.unshift(0)
      unit = unit.parentElement
    }
    return { unit, path }
  }

  const followPath = (node, path) => {
    for (const position of path) node = node?.children[position]
    return node
  }

  const nearbyOf = unit => {
    const nearby = []
    for (const step of ['previousElementSibling', 'nextElementSibling']) {
      let sibling = unit[step]
      for (let count = 0; sibling && count < PEERS_PER_SIDE; count++) {
        nearby.push(sibling)
        sibling = sibling[step]
      }
    }
    return nearby
  }

  const peersOf = (mover, clipper) => {
    if (mover === clipper) return []
    const { unit, path } = unitOf(mover, clipper)
    if (unit.parentElement === clipper.parentElement) return []
    return nearbyOf(unit).flatMap(sibling => followPath(sibling, path) ?? [])
  }

  const scrollingLayers = globalThis[`${documentKey}:scrolling-layers`]

  const isScrollingLayer = (element, style) =>
    style.position === 'fixed' && Boolean(scrollingLayers?.has(element))

  const isPageScroller = (element, style, rect) =>
    !isViewportScroller(element) &&
    rect.height >= window.innerHeight * MIN_PAGE_SCROLLER_SHARE &&
    (SCROLLING.has(style.overflowY) || isScrollingLayer(element, style))

  const scrolledClip = (outer, rect) => {
    const bounded = intersect(outer, rect)
    return visibleArea(bounded) > 0 ? { ...bounded, top: -Infinity, bottom: Infinity } : bounded
  }

  const shapeCenter = (position, rect) => {
    const [x = '50%', y = '50%'] = position ? lengthTokens(position) : []
    return [rect.left + lengthIn(x, rect.width), rect.top + lengthIn(y, rect.height)]
  }

  const insetBox = (values, rect) => {
    const [top, right = top, bottom = top, left = right] = lengthTokens(values.split(' round ')[0])
    return {
      left: rect.left + lengthIn(left, rect.width),
      top: rect.top + lengthIn(top, rect.height),
      right: rect.right - lengthIn(right, rect.width),
      bottom: rect.bottom - lengthIn(bottom, rect.height)
    }
  }

  const ellipseBox = (values, rect, isCircle) => {
    const [radii, position] = values.split(' at ')
    const [first, second = first] = lengthTokens(radii)
    const circleReference = Math.hypot(rect.width, rect.height) / Math.SQRT2
    const radiusX = lengthIn(first, isCircle ? circleReference : rect.width)
    const radiusY = isCircle ? radiusX : lengthIn(second, rect.height)
    const [x, y] = shapeCenter(position, rect)
    return { left: x - radiusX, top: y - radiusY, right: x + radiusX, bottom: y + radiusY }
  }

  const polygonBox = (values, rect) => {
    const points = values
      .replace(/^(nonzero|evenodd),/, '')
      .split(',')
      .map(lengthTokens)
      .map(([x, y]) => [rect.left + lengthIn(x, rect.width), rect.top + lengthIn(y, rect.height)])
    const xs = points.map(([x]) => x)
    const ys = points.map(([, y]) => y)
    return {
      left: Math.min(...xs),
      top: Math.min(...ys),
      right: Math.max(...xs),
      bottom: Math.max(...ys)
    }
  }

  const CLIP_SHAPES = {
    inset: insetBox,
    circle: (values, rect) => ellipseBox(values, rect, true),
    ellipse: (values, rect) => ellipseBox(values, rect, false),
    polygon: polygonBox
  }

  const paintBoxOf = (style, rect) => {
    const shape = /^(inset|circle|ellipse|polygon)\((.*)\)/.exec(style.clipPath)
    if (!shape) return rect
    const box = CLIP_SHAPES[shape[1]](shape[2], rect)
    return Object.values(box).some(Number.isNaN) ? rect : intersect(box, rect)
  }

  const clipsOverflow = overflow => CLIPPING.has(overflow) || SCROLLING.has(overflow)

  const ownClip = (element, style, box) => {
    if (isBoxless(style)) return null
    if (CLIPPING_CONTAIN.test(style.contain) || style.clipPath !== 'none') return box
    if (isViewportScroller(element)) return null
    const clipsX = clipsOverflow(style.overflowX)
    const clipsY = clipsOverflow(style.overflowY)
    if (!clipsX && !clipsY) return null
    return {
      left: clipsX ? box.left : -Infinity,
      right: clipsX ? box.right : Infinity,
      top: clipsY ? box.top : -Infinity,
      bottom: clipsY ? box.bottom : Infinity
    }
  }

  const clipRects = new Map()
  const remember = (element, clip) => {
    clipRects.set(element, clip)
    return clip
  }
  const clipRectOf = element => {
    if (!element || element === document.documentElement) return canvasRect()
    if (clipRects.has(element)) return clipRects.get(element)
    const style = window.getComputedStyle(element)
    const outer = clipAround(element, style)
    const rect = element.getBoundingClientRect()
    const box = paintBoxOf(style, rect)
    if (isPageScroller(element, style, rect)) return remember(element, scrolledClip(outer, box))
    const own = ownClip(element, style, box)
    return remember(element, own ? intersect(outer, own) : outer)
  }

  const PLACE_STEP = 2
  const SHARE_STEP = 100
  const finiteOr = value => (Number.isFinite(value) ? value : 0)
  const step = (value, size) => Math.round(value * size) / size

  const placeOf = (element, style, rect) => {
    const clip = clipAround(element, style)
    const box = intersect(paintBoxOf(style, rect), clip)
    const area = rect.width * rect.height
    const share = area > 0 ? visibleArea(box) / area : 0
    return {
      box,
      share,
      offset: [
        step(rect.left - finiteOr(clip.left), PLACE_STEP),
        step(rect.top - finiteOr(clip.top), PLACE_STEP),
        step(share, SHARE_STEP)
      ]
    }
  }

  const isClippedOut = (element, style, rect) => {
    const area = rect.width * rect.height
    return (
      area > 0 &&
      visibleArea(intersect(rect, clipAround(element, style))) / area < MIN_PAINTED_SHARE
    )
  }

  const visibleArea = rect =>
    Math.max(0, rect.right - rect.left) * Math.max(0, rect.bottom - rect.top)

  const canvasShare = (range, element) => {
    const clip = clipRectOf(element)
    let total = 0
    let shown = 0
    for (const line of range.getClientRects()) {
      total += line.width * line.height
      shown += visibleArea(intersect(line, clip))
    }
    return total ? shown / total : 0
  }

  const paintedTextLength = element => {
    const nodes = ownTextNodes(element)
    if (!nodes.length) return 0
    const range = document.createRange()
    range.setStartBefore(nodes[0])
    range.setEndAfter(nodes.at(-1))
    return Math.round(ownTextLength(element) * canvasShare(range, element))
  }

  const hasPaintedText = element => {
    const clip = clipRectOf(element)
    const walker = document.createTreeWalker(element, window.NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    let total = 0
    let shown = 0
    for (
      let index = 0, node = walker.nextNode();
      node && index < MAX_PAINTED_TEXT_NODES;
      index++, node = walker.nextNode()
    ) {
      if (!node.nodeValue.trim()) continue
      range.selectNodeContents(node)
      for (const line of range.getClientRects()) {
        total += line.width * line.height
        shown += visibleArea(intersect(line, clip))
      }
    }
    return total > 0 && shown / total >= MIN_PAINTED_SHARE
  }

  return {
    CLIPPING,
    canvasWidth,
    clipAround,
    clipperOf,
    clipsThrough,
    containingBlockOf,
    hasPaintedText,
    intersect,
    isClippedOut,
    isMovedByLoop,
    moverOf,
    paintBoxOf,
    paintedTextLength,
    peersOf,
    placeOf,
    visibleArea
  }
}
