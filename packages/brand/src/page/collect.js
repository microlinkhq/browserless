'use strict'

module.exports = (
  {
    candidatesKey,
    documentKey,
    maxElements,
    maxVariables,
    maxVariableLength,
    maxTallyEntries,
    maxFamilyLength,
    maxFontFaces,
    scope = 'page',
    revealed = [],
    roots = []
  },
  createPaint
) => {
  if (!document.documentElement) return null

  const MIN_OPACITY = 0.05
  const OVERLAY_MAX_ALPHA = 0.9
  const OVERLAY_MIN_VIEWPORT_SHARE = 0.5
  const NORMAL_FONT_WEIGHT = 400
  const CARD_MIN_WIDTH = 160
  const CARD_MIN_HEIGHT = 80
  const MIN_READABLE_SIZE = 3
  const CONTROL_HEIGHT = [20, 120]
  const CONTROL_WIDTH = [32, 800]
  const CONTROL_MIN_PADDING_X = 8
  const MAX_CONTROL_LABEL_LENGTH = 48
  const MAX_UNICODE_RANGE_LENGTH = 2000
  const MAX_CONTROL_STYLES = 200
  const MAX_STATE_CANDIDATES = 12
  const CARD_MIN_PADDING = 12
  const NAV_MAX_TOP = 120
  const NAV_MAX_HEIGHT = 240
  const WIDE_CONTAINER_SHARE = 0.6
  const DEFAULT_CANVAS = '#FFFFFF'
  const DARK_CANVAS = '#121212'
  const FALLBACK_LINE_HEIGHT = 1.2
  const SKIP_TAGS = new Set([
    'SCRIPT',
    'STYLE',
    'NOSCRIPT',
    'TEMPLATE',
    'LINK',
    'META',
    'BR',
    'WBR',
    'IFRAME'
  ])
  const MAX_FADED_ROOTS = 1000
  const MIN_PAINTED_SHARE = 0.5
  const KIND_WIDTH_STEP = 10
  const MAX_TILE_SCAN = 50
  const REVEALED_SCOPE = 'revealed'
  const PROSE_PARENTS = 'p, li, td, dd, blockquote, figcaption'
  const TEXT_INPUTS =
    'input:not([type]), input[type=text], input[type=email], input[type=search], input[type=password], input[type=url], input[type=tel], textarea'

  const {
    toHex,
    shadow,
    ownTextNodes,
    ownTextLength,
    controlFill,
    labelColor,
    settledStyle,
    textPaint,
    isClippedAway: isPaintClippedAway,
    paintedOpacity,
    opacityChain,
    shownOpacity: shownThrough
  } = createPaint()
  const alphaOf = hex => (hex.length === 9 ? parseInt(hex.slice(7), 16) / 255 : 1)
  const viewportWidth = window.innerWidth
  const viewportHeight = window.innerHeight
  const candidates = []

  const px = value => {
    const number = parseFloat(value)
    return Number.isFinite(number) ? Math.round(number * 100) / 100 : 0
  }

  const parentOf = element => element.parentElement ?? element.getRootNode().host ?? null

  const isEntranceAnimated = (element, style) => style.animationName !== 'none'

  const layerAt = index => globalThis[`${candidatesKey}:layers`]?.[index]
  const revealedRoots = new Set(revealed.map(layerAt).filter(Boolean))
  const otherRoots = new Set(roots.map(layerAt).filter(Boolean))
  const ownOpacity = (element, style) =>
    revealedRoots.has(element) || isEntranceAnimated(element, style)
      ? 1
      : paintedOpacity(element, style)

  const effectiveOpacity = opacityChain(ownOpacity)

  const isOpaqueEnough = element => effectiveOpacity(element) >= MIN_OPACITY

  const paintedChain = opacityChain()
  const shownOpacity = element => shownThrough(paintedChain, element)

  const isVisible = (element, rect) =>
    rect.width > 0 &&
    rect.height > 0 &&
    rect.right > 0 &&
    rect.bottom + window.scrollY > 0 &&
    element.checkVisibility({ visibilityProperty: true }) &&
    isOpaqueEnough(element)

  const isFadedOut = (element, rect) =>
    rect.width > 0 &&
    rect.height > 0 &&
    element.checkVisibility() &&
    shownOpacity(element) < MIN_OPACITY

  const isReadable = rect => rect.width >= MIN_READABLE_SIZE && rect.height >= MIN_READABLE_SIZE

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
    if (style.position !== 'fixed' && style.position !== 'absolute') { return clipRectOf(parentOf(element)) }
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

  const tally = () => new Map()
  const add = (map, key, weight = 1) => {
    if (key === null || key === undefined || key === '') return
    map.set(key, (map.get(key) || 0) + weight)
  }
  const byWeightThenKey = (a, b) => b[1] - a[1] || (String(a[0]) < String(b[0]) ? -1 : 1)
  const entries = map => [...map.entries()].sort(byWeightThenKey).slice(0, maxTallyEntries)

  const normalLineHeight = (element, style) => {
    const [node] = ownTextNodes(element)
    if (node) {
      const range = document.createRange()
      range.selectNodeContents(node)
      const [line] = range.getClientRects()
      if (line?.height > 0) return px(line.height)
    }
    return px(parseFloat(style.fontSize) * FALLBACK_LINE_HEIGHT)
  }

  const capFamily = family => {
    if (family.length <= maxFamilyLength) return family
    const lastSeparator = family.lastIndexOf(',', maxFamilyLength)
    return family.slice(0, lastSeparator > 0 ? lastSeparator : maxFamilyLength)
  }

  const textStyle = (element, style) => ({
    family: capFamily(style.fontFamily),
    size: px(style.fontSize),
    weight: Number(style.fontWeight) || NORMAL_FONT_WEIGHT,
    lineHeight:
      style.lineHeight === 'normal' ? normalLineHeight(element, style) : px(style.lineHeight),
    letterSpacing: style.letterSpacing === 'normal' ? 0 : px(style.letterSpacing)
  })

  const box = style => [
    px(style.paddingTop),
    px(style.paddingRight),
    px(style.paddingBottom),
    px(style.paddingLeft)
  ]

  const border = style => {
    const width = px(style.borderTopWidth)
    if (width === 0 || style.borderTopStyle === 'none') return null
    const color = toHex(style.borderTopColor)
    return color ? `${width}px ${style.borderTopStyle} ${color}` : null
  }

  const radiusOf = (style, rect) => {
    const radius = px(style.borderTopLeftRadius.split(' ')[0])
    if (radius <= 0) return null
    if (style.borderTopLeftRadius.endsWith('%') || radius >= Math.min(rect.width, rect.height) / 2) { return 'full' }
    return radius
  }

  const hasLabel = element =>
    Boolean(
      element.textContent.trim() ||
        element.getAttribute('aria-label')?.trim() ||
        element.getAttribute('title')?.trim() ||
        element.querySelector('svg, img')
    )

  const isPaddedStyle = style => px(style.paddingLeft) >= CONTROL_MIN_PADDING_X

  const MAX_PADDING_DESCENDANTS = 8
  const COVERAGE = 0.8

  const covers = (inner, rect) => {
    const innerRect = inner.getBoundingClientRect()
    return innerRect.width * innerRect.height >= rect.width * rect.height * COVERAGE
  }

  const hasControlChrome = (element, style) =>
    element.tagName !== 'A' ||
    px(style.borderTopLeftRadius) > 0 ||
    Boolean(border(style)) ||
    style.boxShadow !== 'none'

  const labelInsets = (element, style, rect) => {
    if (!element.textContent.trim() || !hasControlChrome(element, style)) return null
    const range = document.createRange()
    range.selectNodeContents(element)
    const label = range.getBoundingClientRect()
    if (label.width === 0 || label.height === 0) return null
    const insets = [
      label.top - rect.top,
      rect.right - label.right,
      rect.bottom - label.bottom,
      label.left - rect.left
    ]
    return insets[1] >= CONTROL_MIN_PADDING_X && insets[3] >= CONTROL_MIN_PADDING_X
      ? insets.map(inset => Math.round(Math.max(0, inset) * 100) / 100)
      : null
  }

  const paddingOf = (element, style, rect) => {
    const padded = paddedStyle(element, style, rect)
    return padded ? box(padded) : labelInsets(element, style, rect)
  }

  const paddedStyle = (element, style, rect) => {
    if (isPaddedStyle(style)) return style
    const descendants = element.getElementsByTagName('*')
    for (let index = 0; index < MAX_PADDING_DESCENDANTS; index++) {
      const descendant = descendants[index]
      if (!descendant) break
      const descendantStyle = window.getComputedStyle(descendant)
      if (isPaddedStyle(descendantStyle) && covers(descendant, rect)) return descendantStyle
    }
    return null
  }

  const NATIVE_CONTROLS = 'button, input[type="submit"], input[type="button"]'

  const isBehindInvisibleControl = (element, rect) => {
    const overlay = element.querySelector(NATIVE_CONTROLS)
    return Boolean(
      overlay &&
        parseFloat(window.getComputedStyle(overlay).opacity) < MIN_OPACITY &&
        covers(overlay, rect)
    )
  }

  const isMedia = element => {
    switch (element.tagName) {
      case 'IMG':
        return Boolean(
          element.currentSrc || element.getAttribute('src') || element.getAttribute('srcset')
        )
      case 'VIDEO':
        return Boolean(
          element.currentSrc || element.getAttribute('src') || element.getAttribute('poster')
        )
      default:
        return false
    }
  }

  const CODE_TAGS = /^(CODE|PRE|KBD|SAMP)$/
  const CODE_SELECTOR = 'code, pre, kbd, samp'
  const MONOSPACE = /mono|courier|consolas|menlo|monaco/i

  const isIconOnly = element => !element.textContent.trim() && hasLabel(element)

  const isControl = element =>
    element.tagName === 'BUTTON' ||
    element.tagName === 'A' ||
    element.getAttribute('role') === 'button' ||
    (element.tagName === 'INPUT' && ['submit', 'button'].includes(element.type))

  const hasShortLabel = element => element.textContent.trim().length <= MAX_CONTROL_LABEL_LENGTH

  const isControlSized = rect =>
    rect.height >= CONTROL_HEIGHT[0] &&
    rect.height <= CONTROL_HEIGHT[1] &&
    rect.width >= CONTROL_WIDTH[0] &&
    rect.width <= CONTROL_WIDTH[1]

  const isOverlay = (style, rect, background) =>
    (style.position === 'fixed' || style.position === 'sticky') &&
    rect.width * rect.height > viewportWidth * viewportHeight * OVERLAY_MIN_VIEWPORT_SHARE &&
    alphaOf(background) < OVERLAY_MAX_ALPHA

  const MAX_PUSH_NODES = 2000
  const MAX_PUSH_BYTES = 1536 * 1024
  const MAX_ESCAPED_CHARACTER_BYTES = 6
  const MAX_INLINED_TEXT = 10000

  const nodeBytes = node => {
    if (node.nodeType !== 1) return (node.nodeValue?.length ?? 0) * MAX_ESCAPED_CHARACTER_BYTES
    let characters = node.tagName.length
    for (const attribute of node.attributes) { characters += attribute.name.length + attribute.value.length }
    const only = node.firstChild
    if (only && only === node.lastChild && only.nodeType === 3) {
      characters += Math.min(only.nodeValue.length, MAX_INLINED_TEXT)
    }
    return characters * MAX_ESCAPED_CHARACTER_BYTES
  }

  const isCheapToPush = element => {
    let nodes = 0
    let bytes = 0
    for (
      let parent = element.parentNode;
      parent;
      parent = parent.parentNode ?? parent.host ?? null
    ) {
      for (const child of parent.childNodes) {
        nodes++
        bytes += nodeBytes(child)
        if (nodes > MAX_PUSH_NODES || bytes > MAX_PUSH_BYTES) return false
      }
    }
    return true
  }

  const isRevealedScope = scope === REVEALED_SCOPE

  const candidate = element => {
    if (isRevealedScope) return null
    if (candidates.length >= MAX_STATE_CANDIDATES + 2 || !isCheapToPush(element)) return null
    candidates.push(element)
    return candidates.length - 1
  }

  const hasNoBox = node =>
    !node.checkVisibility() && window.getComputedStyle(node).display !== 'contents'

  const MAX_CLIPPED_SIZE = 1
  const MAX_ESCAPE_SCAN = 500
  const ESCAPE_SCAN_BUDGET = 5000
  let escapeScanBudget = ESCAPE_SCAN_BUDGET

  const isOverflowClipper = node => {
    const style = window.getComputedStyle(node)
    if (!CLIPPING.has(style.overflowX) && !CLIPPING.has(style.overflowY)) return false
    const rect = node.getBoundingClientRect()
    return (
      (CLIPPING.has(style.overflowX) && rect.width <= MAX_CLIPPED_SIZE) ||
      (CLIPPING.has(style.overflowY) && rect.height <= MAX_CLIPPED_SIZE)
    )
  }

  const escapesClipper = (element, clipper) => {
    const { position } = window.getComputedStyle(element)
    if (position !== 'fixed' && position !== 'absolute') return false
    const containingBlock = containingBlockOf(element, position)
    return containingBlock === null || !clipper.contains(containingBlock)
  }

  const escapedFrom = clipper => {
    const escaped = []
    const descendants = clipper.getElementsByTagName('*')
    const scanned = Math.min(descendants.length, MAX_ESCAPE_SCAN, escapeScanBudget)
    escapeScanBudget -= scanned
    for (let index = 0; index < scanned; index++) {
      const element = descendants[index]
      if (escaped.some(root => root.contains(element))) continue
      if (escapesClipper(element, clipper)) escaped.push(element)
    }
    return escaped
  }

  const isClippedAway = node => isPaintClippedAway(node, window.getComputedStyle(node))

  const isSkipped = node =>
    SKIP_TAGS.has(node.tagName) ||
    node.parentElement?.namespaceURI === 'http://www.w3.org/2000/svg' ||
    hasNoBox(node) ||
    isClippedAway(node)

  function * walk (root) {
    const clippers = []
    const acceptNode = node => {
      if (isRevealedScope && otherRoots.has(node)) return window.NodeFilter.FILTER_REJECT
      if (isSkipped(node)) {
        if (!isRevealedScope && isClippedAway(node)) recordFaded(node, node.getBoundingClientRect())
        return window.NodeFilter.FILTER_REJECT
      }
      if (!isOverflowClipper(node)) return window.NodeFilter.FILTER_ACCEPT
      clippers.push(node)
      return window.NodeFilter.FILTER_REJECT
    }
    const walker = document.createTreeWalker(root, window.NodeFilter.SHOW_ELEMENT, { acceptNode })
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      yield node
      if (node.shadowRoot) yield * walk(node.shadowRoot)
    }
    for (const clipper of clippers) {
      for (const escaped of escapedFrom(clipper)) yield * walkSubtree(escaped)
    }
  }

  function * walkSubtree (element) {
    if (isSkipped(element)) return
    if (isOverflowClipper(element)) {
      for (const escaped of escapedFrom(element)) yield * walkSubtree(escaped)
      return
    }
    yield element
    if (element.shadowRoot) yield * walk(element.shadowRoot)
    yield * walk(element)
  }

  const layers = []
  const layerElements = []
  const texts = tally()
  const linkTexts = tally()
  const links = tally()
  const borders = tally()
  const radius = tally()
  const shadows = tally()
  const spacing = tally()
  const maxWidths = tally()
  const families = tally()
  const textStyles = tally()
  const controls = new Map()
  const cards = new Map()
  const headings = {}
  let code = null
  let link = null
  let input = null
  let nav = null
  let examined = 0

  const FLOATING_POSITION = /^(?:absolute|fixed)$/
  const isFloating = element => FLOATING_POSITION.test(window.getComputedStyle(element).position)

  const kindOf = (element, rect, floating) =>
    `${element.tagName}:${Math.round(rect.width / KIND_WIDTH_STEP)}${floating ? ':floating' : ''}`

  const overlaps = (a, b) =>
    a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

  const isTiled = element => {
    const own = element.getBoundingClientRect()
    const siblings = parentOf(element)?.children ?? []
    for (let index = 0; index < Math.min(siblings.length, MAX_TILE_SCAN); index++) {
      const sibling = siblings[index]
      if (
        sibling.tagName !== element.tagName ||
        !isFloating(sibling) ||
        shownOpacity(sibling) >= MIN_OPACITY
      ) { continue }
      if (!overlaps(own, sibling.getBoundingClientRect())) return true
    }
    return false
  }

  const fadedTraits = (element, rect) => {
    const floating = isFloating(element)
    return { kind: kindOf(element, rect, floating), floating, tiled: floating && isTiled(element) }
  }

  const paintedBoxOf = (element, rect) => {
    const style = window.getComputedStyle(element)
    return intersect(paintBoxOf(style, rect), clipAround(element, style))
  }

  const addLayer = (rect, hex, element, { veil = false, root = false } = {}) => {
    const shown = shownOpacity(element)
    const dormant = (hex !== null || root) && shown < MIN_OPACITY
    const painted = dormant ? rect : paintedBoxOf(element, rect)
    if (visibleArea(painted) === 0) return
    const layer = {
      left: painted.left,
      top: painted.top + window.scrollY,
      right: painted.right,
      bottom: painted.bottom + window.scrollY,
      hex,
      alpha: (hex ? alphaOf(hex) : 1) * (dormant ? 1 : effectiveOpacity(element))
    }
    const clipped = [
      painted.left - rect.left,
      painted.top - rect.top,
      rect.right - painted.right,
      rect.bottom - painted.bottom
    ]
    if (clipped.some(inset => inset > 0)) layer.clipped = clipped
    if (veil) layer.veil = true
    if (dormant) { Object.assign(layer, { dormant: true, faded: shown, ...fadedTraits(element, rect) }) }
    if (root) layer.root = true
    layers.push(layer)
    layerElements.push(element)
  }

  const isFadedByItself = element => {
    const parent = parentOf(element)
    if (!parent || shownOpacity(parent) >= MIN_OPACITY) return true
    const style = settledStyle(element)
    return (
      paintedOpacity(element, style) < MIN_OPACITY ||
      (style.visibility !== 'visible' && settledStyle(parent).visibility === 'visible')
    )
  }

  let fadedRoots = 0
  const recordFaded = (element, rect) => {
    if (!isFadedOut(element, rect)) return
    const background = toHex(settledStyle(element).backgroundColor)
    const root = fadedRoots < MAX_FADED_ROOTS && isFadedByItself(element)
    if (root) fadedRoots++
    if (background || root) addLayer(rect, background, element, { root })
  }

  function * revealedElements () {
    for (const root of revealedRoots) {
      if (root.isConnected) yield * walkSubtree(root)
    }
  }

  const bodyBackground =
    document.body && toHex(window.getComputedStyle(document.body).backgroundColor)
  if (
    !isRevealedScope &&
    bodyBackground &&
    toHex(window.getComputedStyle(document.documentElement).backgroundColor)
  ) {
    addLayer(document.body.getBoundingClientRect(), bodyBackground, document.body)
  }

  const elements = isRevealedScope ? revealedElements() : document.body ? walk(document.body) : []
  for (const element of elements) {
    if (examined++ >= maxElements) break
    const rect = element.getBoundingClientRect()
    if (!isVisible(element, rect)) {
      if (!isRevealedScope) recordFaded(element, rect)
      continue
    }
    const style = settledStyle(element)
    const area = rect.width * rect.height
    const tag = element.tagName.toUpperCase()
    const readable = isReadable(rect)

    const background = toHex(style.backgroundColor)
    if (background) { addLayer(rect, background, element, { veil: isOverlay(style, rect, background) }) }
    if (isMedia(element)) addLayer(rect, null, element)
    const clippedOut = isClippedOut(element, style, rect)

    const glyphs = textPaint(style)
    const characters = readable && glyphs ? paintedTextLength(element) : 0
    if (characters > 0) {
      const heading = /^H[1-6]$/.test(tag)
      add(element.closest('a') ? linkTexts : texts, glyphs, characters * (heading ? 4 : 1))
      add(families, capFamily(style.fontFamily), characters)
      if (!heading && !element.closest(CODE_SELECTOR)) { add(textStyles, JSON.stringify(textStyle(element, style)), characters) }
      if (tag === 'A') add(links, glyphs)
    }

    if (
      readable &&
      glyphs &&
      /^H[1-4]$/.test(tag) &&
      !headings[tag] &&
      element.textContent.trim() &&
      hasPaintedText(element)
    ) {
      headings[tag] = textStyle(element, style)
    }
    if (
      readable &&
      !code &&
      CODE_TAGS.test(tag) &&
      MONOSPACE.test(style.fontFamily) &&
      element.textContent.trim() &&
      hasPaintedText(element)
    ) {
      code = textStyle(element, style)
    }
    if (clippedOut) continue

    const borderWidth = px(style.borderTopWidth)
    if (borderWidth > 0 && borderWidth <= 2 && style.borderTopStyle !== 'none') {
      add(borders, toHex(style.borderTopColor))
    }

    add(radius, radiusOf(style, rect))
    add(shadows, shadow(style.boxShadow))

    for (const value of [
      style.paddingTop,
      style.paddingRight,
      style.paddingBottom,
      style.paddingLeft,
      style.marginTop,
      style.marginBottom,
      style.rowGap,
      style.columnGap
    ]) {
      const amount = px(value)
      if (amount > 0) add(spacing, amount)
    }

    const maxWidth = px(style.maxWidth)
    if (style.maxWidth.endsWith('px') && maxWidth >= viewportWidth * WIDE_CONTAINER_SHARE) {
      add(maxWidths, maxWidth, area)
    }

    const isControlLike =
      readable &&
      isControlSized(rect) &&
      hasShortLabel(element) &&
      (isControl(element) || (background && isBehindInvisibleControl(element, rect)))
    const controlPadding = isControlLike ? paddingOf(element, style, rect) : null
    if (isControlLike && (controlPadding || isIconOnly(element))) {
      const fill = controlFill(element, style, rect)
      if (fill && hasLabel(element)) {
        const control = {
          background: fill,
          color: labelColor(element, style),
          radius: radiusOf(style, rect),
          padding: controlPadding ?? box(style),
          size: px(style.fontSize),
          weight: Number(style.fontWeight) || NORMAL_FONT_WEIGHT,
          border: border(style)
        }
        const key = JSON.stringify(control)
        const seen = controls.get(key)
        if (seen) seen.count++
        else if (controls.size < MAX_CONTROL_STYLES) {
          controls.set(key, { ...control, count: 1, top: rect.top + window.scrollY, element })
        }
      }
    }

    if (!link && tag === 'A' && characters > 0 && element.closest(PROSE_PARENTS)) {
      link = {
        color: toHex(style.color),
        decoration: style.textDecorationLine,
        candidate: candidate(element)
      }
    }

    if (
      !input &&
      readable &&
      element.matches(TEXT_INPUTS) &&
      (toHex(style.backgroundColor) || border(style) || style.boxShadow !== 'none')
    ) {
      input = {
        background: toHex(style.backgroundColor),
        color: toHex(style.color),
        radius: radiusOf(style, rect),
        padding: box(style),
        size: px(style.fontSize),
        border: border(style),
        candidate: candidate(element)
      }
    }

    if (
      !nav &&
      (tag === 'HEADER' || tag === 'NAV') &&
      rect.top + window.scrollY < NAV_MAX_TOP &&
      rect.height <= NAV_MAX_HEIGHT
    ) {
      nav = {
        height: px(rect.height),
        background: toHex(style.backgroundColor),
        sticky: style.position === 'sticky' || style.position === 'fixed'
      }
    }

    const padding = box(style)
    const cardBorder = border(style)
    const cardShadow = shadow(style.boxShadow)
    if (
      (cardBorder || cardShadow) &&
      padding.every(value => value >= CARD_MIN_PADDING) &&
      rect.width >= CARD_MIN_WIDTH &&
      rect.width <= viewportWidth * WIDE_CONTAINER_SHARE &&
      rect.height >= CARD_MIN_HEIGHT
    ) {
      const card = {
        background: background || null,
        radius: radiusOf(style, rect),
        padding,
        border: cardBorder,
        shadow: cardShadow
      }
      const key = JSON.stringify(card)
      cards.set(key, { ...card, count: (cards.get(key)?.count || 0) + 1 })
    }
  }

  const rootStyle = window.getComputedStyle(document.documentElement)
  const bodyStyle = document.body ? window.getComputedStyle(document.body) : rootStyle
  const isDarkScheme = () => {
    const scheme =
      rootStyle.colorScheme !== 'normal'
        ? rootStyle.colorScheme
        : document.querySelector('meta[name="color-scheme"]')?.content ?? ''
    const allowsDark = /\bdark\b/.test(scheme)
    if (!allowsDark) return false
    return !/\blight\b/.test(scheme) || window.matchMedia('(prefers-color-scheme: dark)').matches
  }
  const darkScheme = isDarkScheme()

  const declaredCanvas =
    toHex(rootStyle.backgroundColor) ||
    toHex(bodyStyle.backgroundColor) ||
    (darkScheme ? DARK_CANVAS : null)
  const canvasColor = declaredCanvas || DEFAULT_CANVAS
  const documentWidth = Math.max(canvasWidth, 1)
  const documentHeight = Math.max(document.documentElement.scrollHeight, 1)

  const variables = {}
  let variableCount = 0

  const LIGHT_DARK = 'light-dark('
  const resolveLightDark = value => {
    if (!value.startsWith(LIGHT_DARK) || !value.endsWith(')')) return value
    const inner = value.slice(LIGHT_DARK.length, -1)
    let depth = 0
    for (let index = 0; index < inner.length; index++) {
      const character = inner[index]
      if (character === '(') depth++
      else if (character === ')') depth--
      else if (character === ',' && depth === 0) {
        return (darkScheme ? inner.slice(index + 1) : inner.slice(0, index)).trim()
      }
    }
    return value
  }

  for (const name of rootStyle) {
    if (variableCount >= maxVariables) break
    if (!name.startsWith('--') || name.length > maxVariableLength) continue
    const value = rootStyle.getPropertyValue(name).trim()
    if (!value || value.length > maxVariableLength) continue
    variables[name] = {
      value,
      color: window.CSS.supports('color', value) ? toHex(resolveLightDark(value)) : null
    }
    variableCount++
  }

  const fonts = [...document.fonts]
    .filter(({ family }) => family.length <= maxFamilyLength)
    .slice(0, maxFontFaces)
    .map(({ family, weight, style, status, unicodeRange }) => ({
      family: family.replace(/^["']|["']$/g, ''),
      weight,
      style,
      unicodeRange: unicodeRange.slice(0, MAX_UNICODE_RANGE_LENGTH),
      loaded: status === 'loaded'
    }))

  const controlList = [...controls.values()].sort((a, b) => b.count - a.count || a.top - b.top)
  const stateControls = controlList.slice(0, MAX_STATE_CANDIDATES)

  const walked = {
    texts: entries(texts),
    linkTexts: entries(linkTexts),
    links: entries(links),
    borders: entries(borders),
    radius: entries(radius),
    shadows: entries(shadows),
    spacing: entries(spacing),
    maxWidths: entries(maxWidths),
    families: entries(families),
    textStyles: entries(textStyles).map(([key, characters]) => [JSON.parse(key), characters]),
    headings,
    code,
    controls: controlList.map(({ element, ...control }) => ({
      ...control,
      candidate: stateControls.some(entry => entry.element === element) ? candidate(element) : null
    })),
    cards: [...cards.values()].sort((a, b) => b.count - a.count).slice(0, maxTallyEntries),
    link,
    input,
    nav
  }
  if (isRevealedScope) return walked

  globalThis[candidatesKey] = candidates
  globalThis[`${candidatesKey}:layers`] = layerElements

  return {
    viewport: { width: viewportWidth, height: viewportHeight },
    canvas: declaredCanvas,
    document: { width: documentWidth, height: documentHeight, canvas: canvasColor },
    layers,
    ...walked,
    variables,
    fonts
  }
}
