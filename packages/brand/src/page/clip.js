'use strict'

module.exports = ({ documentKey }, { ownTextNodes, ownTextLength }) => {
  const MIN_PAINTED_SHARE = 0.5

  const parentOf = element => element.parentElement ?? element.getRootNode().host ?? null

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
      if (contains(window.getComputedStyle(node))) return node
    }
    return null
  }

  const clipAround = (element, style) => {
    if (style.position !== 'fixed' && style.position !== 'absolute') {
      return clipRectOf(parentOf(element))
    }
    const containingBlock = containingBlockOf(element, style.position)
    return containingBlock === null && style.position === 'fixed'
      ? viewportRect()
      : clipRectOf(containingBlock)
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

  const lengthIn = (token, reference) => {
    if (token === '0') return 0
    if (token.endsWith('%')) return (parseFloat(token) / 100) * reference
    return token.endsWith('px') ? parseFloat(token) : NaN
  }

  const shapeCenter = (position, rect) => {
    const [x = '50%', y = '50%'] = position ? position.trim().split(/\s+/) : []
    return [rect.left + lengthIn(x, rect.width), rect.top + lengthIn(y, rect.height)]
  }

  const insetBox = (values, rect) => {
    const [top, right = top, bottom = top, left = right] = values
      .split(' round ')[0]
      .trim()
      .split(/\s+/)
    return {
      left: rect.left + lengthIn(left, rect.width),
      top: rect.top + lengthIn(top, rect.height),
      right: rect.right - lengthIn(right, rect.width),
      bottom: rect.bottom - lengthIn(bottom, rect.height)
    }
  }

  const ellipseBox = (values, rect, isCircle) => {
    const [radii, position] = values.split(' at ')
    const [first, second = first] = radii.trim().split(/\s+/)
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
      .map(point => point.trim().split(/\s+/))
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

  const contentsOf = element => {
    const range = document.createRange()
    range.selectNodeContents(element)
    return range
  }

  const paintedTextLength = element => {
    const nodes = ownTextNodes(element)
    if (!nodes.length) return 0
    const range = document.createRange()
    range.setStartBefore(nodes[0])
    range.setEndAfter(nodes.at(-1))
    return Math.round(ownTextLength(element) * canvasShare(range, element))
  }

  const hasPaintedText = element => canvasShare(contentsOf(element), element) >= MIN_PAINTED_SHARE

  return {
    CLIPPING,
    canvasWidth,
    clipAround,
    containingBlockOf,
    hasPaintedText,
    intersect,
    isClippedOut,
    paintBoxOf,
    paintedTextLength,
    parentOf,
    visibleArea
  }
}
