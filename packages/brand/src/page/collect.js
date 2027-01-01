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
    unmasked = [],
    roots = []
  },
  { createPaint, createClip, createClipText }
) => {
  if (!document.documentElement) return null

  const MIN_OPACITY = 0.05
  const SHOWN_EPSILON = 0.01
  const OVERLAY_MAX_ALPHA = 0.9
  const OVERLAY_MIN_VIEWPORT_SHARE = 0.5
  const NORMAL_FONT_WEIGHT = 400
  const CARD_MIN_WIDTH = 160
  const CARD_MIN_HEIGHT = 80
  const MIN_READABLE_SIZE = 3
  const MAX_READABLE_TEXT_SCAN = 500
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
  const MAX_COLLAPSED_BOXES = 50
  const MASKED_SHARE = 0.25
  const KIND_WIDTH_STEP = 10
  const MAX_TILE_SCAN = 50
  const REVEALED_SCOPE = 'revealed'
  const PARAGRAPH_MIN_LENGTH = 40
  const PAGE_CHROME =
    'nav, header, footer, button, [role=navigation], [role=banner], [role=contentinfo], [role=button]'
  const INLINE_DISPLAY = /^(?:inline|contents)$/
  const INLINE_LEVEL_DISPLAY = /^(?:inline|contents)/
  const PROSE_PARENTS = 'p, li, td, dd, blockquote, figcaption'
  const TEXT_INPUTS =
    'input:not([type]), input[type=text], input[type=email], input[type=search], input[type=password], input[type=url], input[type=tel], textarea'

  const layerAt = index => globalThis[`${candidatesKey}:layers`]?.[index]
  const revealedRoots = new Set(revealed.map(layerAt).filter(Boolean))
  const unmaskedRoots = new Set(unmasked.map(layerAt).filter(Boolean))
  const otherRoots = new Set(roots.map(layerAt).filter(Boolean))
  const SHOWN_KEY = `${candidatesKey}:shown`
  const shownFirst = scope === 'revealed' ? globalThis[SHOWN_KEY] : undefined
  const readAlready = new Set(shownFirst?.read ?? [])
  const textReadAlready = new Set(shownFirst?.textRead ?? [])

  const paint = createPaint()
  if (scope === 'revealed') paint.judgeShownMetrics()
  const {
    toHex,
    shadow,
    ownTextNodes,
    controlFill,
    backgroundFill,
    isCoveredByGradient,
    solid,
    labelColor,
    settledStyle,
    textPaint,
    textStyleOf,
    animationsUnder,
    isSeekable,
    seekToEnd,
    measureAtAnimationEnd,
    openShadowRoots,
    isClippedAway: isPaintClippedAway,
    removesPaint,
    isBoxless,
    paintedOpacity,
    filterOpacity,
    isMaskedOut,
    maskColors,
    isFilteredOut,
    isLegacyClippedToNothing,
    opacityChain,
    parentOf,
    shownOpacity: shownThrough
  } = paint
  const {
    CLIPPING,
    canvasWidth,
    clipAround,
    clipsThrough,
    containingBlockOf,
    forgetClipRects,
    hasPaintedOwnText,
    hasPaintedText,
    intersect,
    isClippedOut,
    paintBoxOf,
    paintedTextLength,
    paintsShare,
    placeOf,
    visibleArea
  } = createClip({ documentKey, unmasked: unmaskedRoots }, paint)
  const alphaOf = hex => (hex.length === 9 ? parseInt(hex.slice(7), 16) / 255 : 1)
  const viewportWidth = window.innerWidth
  const viewportHeight = window.innerHeight
  const candidates = []

  const px = value => {
    const number = parseFloat(value)
    return Number.isFinite(number) ? Math.round(number * 100) / 100 : 0
  }

  const isEntranceAnimated = style => style.animationName !== 'none'

  const ownOpacity = (element, style) =>
    revealedRoots.has(element) || isEntranceAnimated(style) || isWipedAway(element)
      ? 1
      : paintedOpacity(element, style)

  let effectiveOpacity = opacityChain(ownOpacity)

  const isOpaqueEnough = element => effectiveOpacity(element) >= MIN_OPACITY

  const paintedChain = opacityChain()
  const shownOpacity = element => shownThrough(paintedChain, element)

  const forgetSeekedState = () => {
    effectiveOpacity = opacityChain(ownOpacity)
    forgetClipRects()
  }

  let unmaskedRoot = null

  const isOnPage = rect =>
    unmaskedRoot !== null || (rect.right > 0 && rect.bottom + window.scrollY > 0)

  const isVisible = (element, rect) =>
    rect.width > 0 &&
    rect.height > 0 &&
    element.checkVisibility({ visibilityProperty: true }) &&
    isOpaqueEnough(element)

  const isFadedOut = (element, rect) =>
    rect.width > 0 &&
    rect.height > 0 &&
    element.checkVisibility() &&
    shownOpacity(element) < MIN_OPACITY

  const isReadable = rect => rect.width >= MIN_READABLE_SIZE && rect.height >= MIN_READABLE_SIZE

  function * textNodesOf (root) {
    if (root.shadowRoot) yield * textNodesOf(root.shadowRoot)
    const walker = document.createTreeWalker(
      root,
      window.NodeFilter.SHOW_ELEMENT | window.NodeFilter.SHOW_TEXT
    )
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeType === window.Node.TEXT_NODE) yield node
      else if (node.shadowRoot) yield * textNodesOf(node.shadowRoot)
    }
  }

  const flatParentOf = node => node.assignedSlot ?? node.parentElement ?? node.parentNode.host

  const boxedAncestorOf = element => {
    let boxed = element
    while (isBoxless(window.getComputedStyle(boxed))) boxed = flatParentOf(boxed)
    return boxed
  }

  const isTextShown = node => {
    const parent = flatParentOf(node)
    return (
      window.getComputedStyle(parent).visibility === 'visible' &&
      boxedAncestorOf(parent).checkVisibility({ opacityProperty: true })
    )
  }

  const hasReadableText = element => {
    const range = document.createRange()
    let scanned = 0
    for (const node of textNodesOf(element)) {
      if (++scanned > MAX_READABLE_TEXT_SCAN) return false
      if (!isTextShown(node)) continue
      range.selectNodeContents(node)
      if (Array.prototype.some.call(range.getClientRects(), isReadable)) return true
    }
    return false
  }

  const HEADING_TAGS = /^H[1-4]$/
  const ANY_HEADING = 'h1, h2, h3, h4, h5, h6, [role=heading]'
  const WORD_CHARACTER = /[\p{L}\p{N}]/gu
  const MIN_HEADLINE_CHARACTERS = 3

  const clipImagePaint = new Map()
  const clipImages = globalThis[`${candidatesKey}:clipImages`] ?? {}

  const imagePaints = url => {
    if (clipImagePaint.has(url)) return clipImagePaint.get(url)
    if (url in clipImages) return clipImages[url]
    const image = new window.Image()
    image.src = url
    const painted = !image.complete || paintsPixels(image)
    clipImagePaint.set(url, painted)
    return painted
  }

  const { paintsPixels, paintsClippedLayer } = createClipText({ toHex, maskColors, imagePaints })

  const wordCharacters = element =>
    ownTextNodes(element).reduce(
      (total, node) => total + (node.textContent.match(WORD_CHARACTER)?.length ?? 0),
      0
    )

  const closestAcrossRoots = (element, matches) => {
    for (let node = element; node; node = parentOf(node)) {
      if (matches(node)) return node
    }
    return null
  }

  const paintsClippedText = element =>
    closestAcrossRoots(element, node => {
      const style = settledStyle(node)
      return !isBoxless(style) && paintsClippedLayer(style)
    }) !== null

  const headingOf = element => closestAcrossRoots(element, node => HEADING_TAGS.test(node.tagName))

  const isInCode = element =>
    closestAcrossRoots(element, node => node.matches(CODE_SELECTOR)) !== null

  const UNCONTAINABLE_DISPLAYS = new Set([
    'contents',
    'inline',
    'inline-table',
    'ruby',
    'ruby-text',
    'table',
    'table-footer-group',
    'table-header-group',
    'table-row',
    'table-row-group'
  ])

  const hidesContentOf = style =>
    style.contentVisibility === 'hidden' && !UNCONTAINABLE_DISPLAYS.has(style.display)

  const hidesContent = element => hidesContentOf(settledStyle(element))

  const slotOfOwnText = element => ownTextNodes(element)[0]?.assignedSlot ?? null

  const isSlottedIntoHidden = element =>
    closestAcrossRoots(slotOfOwnText(element), hidesContent) !== null

  const isInked = (element, textual) => textPaint(textual) !== null || paintsClippedText(element)

  const tally = () => new Map()
  const add = (map, key, weight = 1) => {
    if (key === null) return
    map.set(key, (map.get(key) || 0) + weight)
  }
  const byWeightThenKey = (a, b) => b[1] - a[1] || (String(a[0]) < String(b[0]) ? -1 : 1)
  const entries = map => [...map.entries()].sort(byWeightThenKey).slice(0, maxTallyEntries)

  const normalLineHeight = (element, style) => {
    const measure = () => {
      const [node] = ownTextNodes(element)
      if (node) {
        const range = document.createRange()
        range.selectNodeContents(node)
        const [line] = range.getClientRects()
        if (line?.height > 0) return px(line.height)
      }
      return px(parseFloat(style.fontSize) * FALLBACK_LINE_HEIGHT)
    }
    if (px(style.fontSize) !== px(window.getComputedStyle(element).fontSize)) {
      return measureAtAnimationEnd(element, measure)
    }
    return measure()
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
    if (width === 0) return null
    const color = toHex(style.borderTopColor)
    return color ? `${width}px ${style.borderTopStyle} ${color}` : null
  }

  const radiusOf = (style, rect) => {
    const radius = px(style.borderTopLeftRadius.split(' ')[0])
    if (radius <= 0) return null
    if (
      style.borderTopLeftRadius.endsWith('%') ||
      radius >= Math.min(rect.width, rect.height) / 2
    ) {
      return 'full'
    }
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
    if (label.width * label.height === 0) return null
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
    for (const attribute of node.attributes) {
      characters += attribute.name.length + attribute.value.length
    }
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

  const hidesOverflow = overflow =>
    CLIPPING.has(overflow) || overflow === 'auto' || overflow === 'scroll'

  const isOverflowClipper = node => {
    const style = window.getComputedStyle(node)
    if (isBoxless(style)) return false
    const clipsX = hidesOverflow(style.overflowX)
    const clipsY = hidesOverflow(style.overflowY)
    if (!clipsX && !clipsY) return false
    const rect = node.getBoundingClientRect()
    return (clipsX && rect.width <= MAX_CLIPPED_SIZE) || (clipsY && rect.height <= MAX_CLIPPED_SIZE)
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

  const isClippedAway = node => isPaintClippedAway(node, settledStyle(node))

  const withoutLegacyClip = style => ({
    clipPath: style.clipPath,
    filter: style.filter,
    maskImage: style.maskImage
  })

  const isClipPathHiding = (node, style) => {
    if (isBoxless(style)) return false
    const rect = node.getBoundingClientRect()
    return removesPaint(withoutLegacyClip(style), rect.width, rect.height)
  }

  const isWipedAway = node => {
    const style = window.getComputedStyle(node)
    return (
      style.clipPath !== 'none' &&
      style.filter === 'none' &&
      (style.maskImage ?? 'none') === 'none' &&
      !SKIP_TAGS.has(node.tagName) &&
      !hasNoBox(node) &&
      isClipPathHiding(node, style)
    )
  }

  const isInHiddenContent = node =>
    node.assignedSlot
      ? closestAcrossRoots(node.assignedSlot, hidesContent) !== null
      : hidesContent(node.parentElement ?? parentOf(node))

  const isSkipped = node =>
    SKIP_TAGS.has(node.tagName) ||
    node.parentElement?.namespaceURI === 'http://www.w3.org/2000/svg' ||
    hasNoBox(node) ||
    isClippedAway(node) ||
    isInHiddenContent(node)

  function * walk (root) {
    const clippers = []
    const acceptNode = node => {
      if (isRevealedScope && isReadElsewhere(node)) {
        return window.NodeFilter.FILTER_REJECT
      }
      if (isWipedAway(node) && isClippedAway(node)) {
        clippers.push(node)
        if (!isRevealedScope) recordWiped(node)
        return window.NodeFilter.FILTER_REJECT
      }
      if (isSkipped(node)) {
        if (!isRevealedScope && isClippedAway(node)) recordFaded(node, node.getBoundingClientRect())
        return window.NodeFilter.FILTER_REJECT
      }
      if (!isOverflowClipper(node)) return window.NodeFilter.FILTER_ACCEPT
      clippers.push(node)
      if (!isRevealedScope) recordCollapsed(node)
      return window.NodeFilter.FILTER_REJECT
    }
    const walker = document.createTreeWalker(root, window.NodeFilter.SHOW_ELEMENT, { acceptNode })
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!readAlready.has(node)) yield node
      if (node.shadowRoot) yield * walk(node.shadowRoot)
    }
    for (const clipper of clippers) {
      for (const escaped of escapedFrom(clipper)) yield * walkSubtree(escaped)
    }
  }

  const escapesUnmaskedRoot = node => unmaskedRoot !== null && !clipsThrough(node, unmaskedRoot)

  const isReadElsewhere = node => otherRoots.has(node) || escapesUnmaskedRoot(node)

  function * walkSubtree (element) {
    if (otherRoots.has(element)) return
    yield * walkRoot(element)
  }

  function * walkRoot (element) {
    if (isSkipped(element) || escapesUnmaskedRoot(element)) return
    if (isOverflowClipper(element)) {
      for (const escaped of escapedFrom(element)) yield * walkSubtree(escaped)
      return
    }
    if (!readAlready.has(element)) yield element
    if (element.shadowRoot) yield * walk(element.shadowRoot)
    yield * walk(element)
  }

  const layers = []
  const layerElements = []
  const texts = tally()
  const linkTexts = tally()
  const blockTexts = new Map()
  const links = tally()
  const borders = tally()
  const radius = tally()
  const shadows = tally()
  const spacing = tally()
  const maxWidths = tally()
  const families = tally()
  const textStyles = tally()
  const linkStyles = tally()
  const controls = new Map()
  const controlStyleCounts = { false: 0, true: 0 }
  const cards = new Map()
  const boxHeadings = {}
  const textHeadings = {}
  const headingElements = { ...shownFirst?.headings }
  let headline = null
  let code = null
  let link = null
  let input = null
  let nav = null
  let examined = 0

  const isDisplayed = (element, display) => display.test(window.getComputedStyle(element).display)

  const paragraphOf = element => {
    const componentsWithBlock = new Set()
    for (let node = element; node; node = parentOf(node)) {
      if (node.matches('p')) return node
      const { host } = node.getRootNode()
      if (!host) continue
      if (!isDisplayed(node, INLINE_LEVEL_DISPLAY)) componentsWithBlock.add(host)
      if (parentOf(node) === host && componentsWithBlock.has(host)) return null
    }
    return null
  }

  const blockOf = element =>
    paragraphOf(element) ?? closestAcrossRoots(element, node => !isDisplayed(node, INLINE_DISPLAY))

  const NOT_BODY_COPY = `a, [role=link], ${ANY_HEADING}, ${CODE_SELECTOR}, ${PAGE_CHROME}`

  const bodyCopy = new Map()
  const isBodyCopy = element => {
    if (!element) return true
    if (!bodyCopy.has(element)) {
      bodyCopy.set(element, !element.matches(NOT_BODY_COPY) && isBodyCopy(parentOf(element)))
    }
    return bodyCopy.get(element)
  }

  const ARIA_HIDDEN = '[aria-hidden="true" i]'
  const IMAGE_ROLE = /^\s*(?:img|image)/i
  const HIDDEN_BY_A_DIALOG = 'body > *, [data-aria-hidden]'
  const MODAL = '[aria-modal="true" i], dialog'

  const renderedNodesOf = node => {
    const assigned = node.localName === 'slot' ? node.assignedNodes() : []
    return assigned.length ? assigned : [...(node.shadowRoot ?? node).childNodes]
  }

  const paintsTextAtEnd = (element, textNodes) => {
    if (paintHiddenAtEnd(element) || !isInked(element, settledStyle(element))) return false
    forgetClipRects()
    const painted = measureAtAnimationEnd(element, () => paintsShare(element, textNodes))
    forgetClipRects()
    return painted
  }

  const MODAL_SCAN_BUDGET = 5000
  let modalScanBudget = MODAL_SCAN_BUDGET

  const showsText = modal => {
    const pending = [modal]
    while (pending.length && modalScanBudget-- > 0) {
      const node = pending.pop()
      const nodes = renderedNodesOf(node)
      const textNodes = nodes.filter(({ nodeType }) => nodeType === window.Node.TEXT_NODE)
      if (textNodes.length && paintsTextAtEnd(node, textNodes)) return true
      for (const child of nodes.reverse()) pending.push(child)
    }
    return false
  }

  const findOpenModals = () => {
    const modals = [document, ...openShadowRoots()]
      .flatMap(root => [...root.querySelectorAll(MODAL)])
      .filter(showsText)
    const holders = new Set()
    for (const modal of modals) {
      for (let node = parentOf(modal); node; node = parentOf(node)) holders.add(node)
    }
    return { modals: new Set(modals), holders }
  }

  let openModals = null
  const isBesideOpenModal = element => {
    openModals ??= findOpenModals()
    const { modals, holders } = openModals
    const parent = element.parentElement ?? element.getRootNode().host
    return holders.has(parent) && !holders.has(element) && !modals.has(element)
  }

  const isMockup = element =>
    IMAGE_ROLE.test(element.getAttribute('role') ?? '') ||
    (element.matches(ARIA_HIDDEN) &&
      !element.matches(HIDDEN_BY_A_DIALOG) &&
      !isBesideOpenModal(element))

  const inExposedTree = new Map()
  const isInExposedTree = element => {
    if (!element) return true
    if (!inExposedTree.has(element)) {
      inExposedTree.set(element, !isMockup(element) && isInExposedTree(parentOf(element)))
    }
    return inExposedTree.get(element)
  }

  const selectable = new Map()
  const isSelectable = element => {
    if (!element) return true
    if (!selectable.has(element)) {
      const { userSelect } = window.getComputedStyle(element)
      selectable.set(
        element,
        userSelect === 'auto' ? isSelectable(parentOf(element)) : userSelect !== 'none'
      )
    }
    return selectable.get(element)
  }

  const isExposed = element => isInExposedTree(element) && isSelectable(element)

  const CURRENT_ITEM = '[aria-current]:not([aria-current=""], [aria-current="false" i])'

  const isCurrentItem = element => element.matches(CURRENT_ITEM)

  const isSetAsideControl = element =>
    isCurrentItem(element) ||
    (!isControl(element) && isCurrentItem(element.querySelector(NATIVE_CONTROLS))) ||
    !isInExposedTree(element)

  const styleKeyOf = (element, textual) => JSON.stringify(textStyle(element, textual))

  const addBlockText = (element, glyphs, styleKey, characters) => {
    const textParent = slotOfOwnText(element) ?? element
    const block = blockOf(textParent)
    if (!blockTexts.has(block)) {
      blockTexts.set(block, {
        length: 0,
        colors: tally(),
        styles: tally(),
        exposedColors: tally(),
        exposedStyles: tally()
      })
    }
    const text = blockTexts.get(block)
    text.length += characters
    if (!isBodyCopy(textParent)) return
    add(text.colors, glyphs, characters)
    add(text.styles, styleKey, characters)
    if (!isExposed(textParent)) return
    add(text.exposedColors, glyphs, characters)
    add(text.exposedStyles, styleKey, characters)
  }

  const paragraphsBy = trait => {
    const paragraphs = tally()
    const addTraits = traits => {
      for (const [value, characters] of traits) add(paragraphs, value, characters)
    }
    for (const [block, text] of blockTexts) {
      const shown = shownFirst?.blockTexts.get(block) ?? { length: 0, [trait]: [] }
      if (text.length + shown.length < PARAGRAPH_MIN_LENGTH) continue
      addTraits(text[trait])
      if (shown.length < PARAGRAPH_MIN_LENGTH) addTraits(shown[trait])
    }
    return entries(paragraphs)
  }

  const FLOATING_POSITION = /^(?:absolute|fixed)$/
  const isFloating = element => FLOATING_POSITION.test(window.getComputedStyle(element).position)

  const kindOf = (element, rect, floating) =>
    `${element.tagName}:${Math.round(rect.width / KIND_WIDTH_STEP)}${floating ? ':floating' : ''}`

  const overlaps = (a, b) =>
    a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

  const isTiled = element => {
    const own = element.getBoundingClientRect()
    const siblings = element.parentNode?.children ?? []
    for (let index = 0; index < Math.min(siblings.length, MAX_TILE_SCAN); index++) {
      const sibling = siblings[index]
      if (
        sibling.tagName !== element.tagName ||
        !isFloating(sibling) ||
        shownOpacity(sibling) >= MIN_OPACITY
      ) {
        continue
      }
      if (!overlaps(own, sibling.getBoundingClientRect())) return true
    }
    return false
  }

  const fadedTraits = (element, rect) => {
    const floating = isFloating(element)
    return { kind: kindOf(element, rect, floating), floating, tiled: floating && isTiled(element) }
  }

  const MASKED_KIND = 'masked'

  const documentBox = box => ({
    left: box.left,
    top: box.top + window.scrollY,
    right: box.right,
    bottom: box.bottom + window.scrollY
  })

  const DISPLACEMENT_STEP = 10
  const displacementOf = (offset, size) =>
    size > 0 ? Math.round((offset / size) * DISPLACEMENT_STEP) / DISPLACEMENT_STEP : 0

  const maskedKindOf = (element, rect, [left, top]) =>
    [
      MASKED_KIND,
      kindOf(element, rect, isFloating(element)),
      displacementOf(left, rect.width),
      displacementOf(top, rect.height)
    ].join(':')

  const maskedTraits = (element, rect, { share, box, offset, wiped = false }) => ({
    masked: true,
    ...(wiped ? { wiped } : {}),
    kind: maskedKindOf(element, rect, offset),
    floating: isFloating(element),
    tiled: false,
    ...(share > 0 ? { peek: documentBox(box) } : {})
  })

  const paintedBoxOf = (element, rect) => {
    const style = window.getComputedStyle(element)
    return intersect(paintBoxOf(style, rect), clipAround(element, style))
  }

  const addLayer = (
    rect,
    hex,
    element,
    { veil = false, root = false, masked = null, covering = false } = {}
  ) => {
    const shown = shownOpacity(element)
    const dormant = masked !== null || ((hex !== null || root || covering) && shown < MIN_OPACITY)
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
    if (dormant) {
      Object.assign(
        layer,
        { dormant: true, faded: shown },
        masked ? maskedTraits(element, rect, masked) : fadedTraits(element, rect)
      )
    }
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
    const style = settledStyle(element)
    const background = toHex(style.backgroundColor)
    const root = fadedRoots < MAX_FADED_ROOTS && isFadedByItself(element)
    if (root) fadedRoots++
    if (background || root) addLayer(rect, background, element, { root })
    if (isCoveredByGradient(style)) addLayer(rect, null, element, { covering: true })
  }

  const maskedShares = new Map()
  const readFirst = []
  const textReadFirst = []

  const maskedPlace = (element, rect) => {
    const place = placeOf(element, window.getComputedStyle(element), rect)
    return place.share < MASKED_SHARE ? place : null
  }

  const isRootInMasked = element => {
    const parentShare = maskedShares.get(parentOf(element))
    return parentShare === undefined || parentShare > 0
  }

  const recordMasked = (element, rect, place) => {
    maskedShares.set(element, place.share)
    const style = settledStyle(element)
    const background = toHex(style.backgroundColor)
    const root = isRootInMasked(element) && fadedRoots < MAX_FADED_ROOTS
    if (root) fadedRoots++
    if (background || root) addLayer(rect, background, element, { root, masked: place })
    if (isCoveredByGradient(style)) addLayer(rect, null, element, { masked: place })
  }

  const recordCollapsed = (clipper, { wiped = false } = {}) => {
    const acceptNode = node =>
      isSkipped(node) || escapesClipper(node, clipper) || !isOpaqueEnough(node)
        ? window.NodeFilter.FILTER_REJECT
        : window.NodeFilter.FILTER_ACCEPT
    const boxes = document.createTreeWalker(clipper, window.NodeFilter.SHOW_ELEMENT, {
      acceptNode
    })
    for (
      let visited = 0, box = boxes.nextNode();
      box && visited < MAX_COLLAPSED_BOXES;
      visited++, box = boxes.nextNode()
    ) {
      const rect = box.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        recordMasked(box, rect, { ...placeOf(box, window.getComputedStyle(box), rect), wiped })
      }
    }
  }

  const recordWiped = node => {
    const rect = node.getBoundingClientRect()
    recordMasked(node, rect, { ...placeOf(node, window.getComputedStyle(node), rect), wiped: true })
    recordCollapsed(node, { wiped: true })
  }

  const readBoxlessText = element => {
    if (!isBoxless(window.getComputedStyle(element)) || !ownTextNodes(element).length) return
    const textual = textStyleOf(element, settledStyle(element))
    if (!paintsOwnText(element, textual)) return
    readHeadingText(element, textual)
    if (textReadAlready.has(element)) return
    const characters = paintedTextLength(element)
    if (!characters) return
    addBlockText(element, textPaint(textual), styleKeyOf(element, textual), characters)
    add(families, capFamily(textual.fontFamily), characters)
    textReadFirst.push(element)
  }

  const claimsTag = heading => (headingElements[heading.tagName] ??= heading) === heading

  const isForScreenReaders = (node, heading) => {
    for (let current = node; current && current !== heading; current = parentOf(current)) {
      if (isOverflowClipper(current)) return true
    }
    return false
  }

  const clipHides = (node, style) =>
    (unmaskedRoot === null ||
      closestAcrossRoots(node, inside => inside === unmaskedRoot) !== null) &&
    isPaintClippedAway(node, style)

  const visibilityNow = element => window.getComputedStyle(element).visibility

  const visibilityAtEnd = element => measureAtAnimationEnd(element, () => visibilityNow(element))

  const settledOpacity = (element, styleOf) => {
    let opacity = 1
    for (let node = element; node && !revealedRoots.has(node); node = parentOf(node)) {
      const style = styleOf(node)
      if (isBoxless(style)) continue
      opacity *= parseFloat(style.opacity) * filterOpacity(style.filter)
    }
    return opacity
  }

  const paintHidden = (element, styleOf, visibilityOf) => {
    if (visibilityOf(element) !== 'visible') return true
    if (settledOpacity(element, styleOf) < MIN_OPACITY) return true
    for (let node = element; node; node = parentOf(node)) {
      const style = styleOf(node)
      if (clipHides(node, style) || hidesContentOf(style)) return true
    }
    return false
  }

  const paintHiddenNow = element =>
    paintHidden(element, node => window.getComputedStyle(node), visibilityNow)

  const paintHiddenAtEnd = element => paintHidden(element, settledStyle, visibilityAtEnd)

  const textIsOnPage = (element, own) => {
    const range = document.createRange()
    const nodes = own ? ownTextNodes(element) : textNodesOf(element)
    for (const node of nodes) {
      range.selectNodeContents(node)
      if (Array.prototype.some.call(range.getClientRects(), isOnPage)) return true
    }
    return false
  }

  const paintsHeadingText = (element, painted, own) => {
    if (paintHiddenAtEnd((own && slotOfOwnText(element)) || element)) return false
    if (painted(element)) return true
    return paintHiddenNow(element) && textIsOnPage(element, own)
  }

  const hasShownHeadingText = heading => {
    if (!paintsHeadingText(heading, hasPaintedText, false)) return false
    const range = document.createRange()
    let scanned = 0
    for (const node of textNodesOf(heading)) {
      if (++scanned > MAX_READABLE_TEXT_SCAN) return false
      if (!node.nodeValue.trim()) continue
      const parent = flatParentOf(node)
      if (paintHiddenAtEnd(parent)) continue
      if (!isInked(parent, textStyleOf(parent, settledStyle(parent)))) continue
      range.selectNodeContents(node)
      if (range.getClientRects().length && !isForScreenReaders(parent, heading)) {
        return true
      }
    }
    return false
  }

  const isTagFree = heading => (headingElements[heading.tagName] ?? heading) === heading

  const readHeadingBox = (element, textual) => {
    if (!isTagFree(element) || !hasShownHeadingText(element)) return
    headingElements[element.tagName] = element
    boxHeadings[element.tagName] = textStyle(element, textual)
  }

  const paintsOwnText = (element, textual) =>
    textual.visibility === 'visible' &&
    isInked(element, textual) &&
    paintsHeadingText(element, hasPaintedOwnText, true)

  const readHeadingText = (element, textual) => {
    const words = wordCharacters(element)
    if (!words) return
    const size = px(textual.fontSize)
    const heading = headingOf(element)
    const growsHeading = heading !== null && !(textHeadings[heading.tagName]?.size >= size)
    const growsHeadline =
      words >= MIN_HEADLINE_CHARACTERS && !(headline?.size >= size) && !isInCode(element)
    if (!(growsHeading || growsHeadline) || !paintsOwnText(element, textual)) return
    if (growsHeading && claimsTag(heading)) {
      textHeadings[heading.tagName] = textStyle(element, textual)
    }
    if (growsHeadline) headline = textStyle(element, textual)
  }

  const animationsAbove = root => {
    const animations = []
    for (let node = parentOf(root); node; node = parentOf(node)) {
      animations.push(...node.getAnimations())
    }
    return animations
  }

  const fadedOpacity = style => {
    if (isBoxless(style)) return 1
    if (
      isMaskedOut(style.maskImage ?? style.webkitMaskImage ?? 'none') ||
      isFilteredOut(style) ||
      isLegacyClippedToNothing(style)
    ) {
      return 0
    }
    return parseFloat(style.opacity) * filterOpacity(style.filter)
  }

  const shownStateOf = element => {
    const style = window.getComputedStyle(element)
    const rect = element.getBoundingClientRect()
    const clip = createClip({ documentKey, unmasked: unmaskedRoots }, paint)
    return {
      opacity: shownThrough(
        opacityChain((element, style) => fadedOpacity(style)),
        element
      ),
      share: clip.placeOf(element, style, rect).share,
      clippedOut: clip.isClippedOut(element, style, rect),
      readable: isReadable(rect) || hasReadableText(element)
    }
  }

  const isHidden = ({ opacity, clippedOut, readable }) =>
    opacity < MIN_OPACITY || clippedOut || !readable

  const hidesMore = (after, before) =>
    isHidden(after) &&
    (after.opacity < before.opacity - SHOWN_EPSILON ||
      after.share < before.share - SHOWN_EPSILON ||
      (before.readable && !after.readable))

  const seekAboveWhileShown = root => {
    const restores = []
    const keepsUnlessItHides = animation => {
      const before = shownStateOf(root)
      const restore = seekToEnd([animation])
      const kept = !hidesMore(shownStateOf(root), before)
      if (kept) restores.push(restore)
      else restore()
      return kept
    }
    let pending = animationsAbove(root).filter(isSeekable)
    while (pending.length) {
      const rejected = pending.filter(animation => !keepsUnlessItHides(animation))
      if (rejected.length === pending.length) break
      pending = rejected
    }
    return () => restores.forEach(restore => restore())
  }

  function * revealedElements () {
    for (const root of revealedRoots) {
      if (!root.isConnected) continue
      unmaskedRoot = unmaskedRoots.has(root) ? root : null
      const restoreUnder = seekToEnd(animationsUnder(root).filter(isSeekable))
      const restoreAbove = seekAboveWhileShown(root)
      forgetSeekedState()
      try {
        yield * walkRoot(root)
      } finally {
        restoreAbove()
        restoreUnder()
      }
    }
    unmaskedRoot = null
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
      readBoxlessText(element)
      if (paintHiddenNow(element)) {
        const textual = textStyleOf(element, settledStyle(element))
        if (HEADING_TAGS.test(element.tagName)) readHeadingBox(element, textual)
        readHeadingText(element, textual)
      }
      if (!isRevealedScope) recordFaded(element, rect)
      continue
    }
    if (!isRevealedScope) {
      const masked = maskedPlace(element, rect)
      if (masked) {
        recordMasked(element, rect, masked)
        if (!paintHiddenNow(element) || paintHiddenAtEnd(element)) continue
      }
    }
    if (!isOnPage(rect)) continue
    const style = settledStyle(element)
    const area = rect.width * rect.height
    const tag = element.tagName.toUpperCase()
    const readable = isReadable(rect)

    const background = toHex(style.backgroundColor)
    const coveredByGradient = isCoveredByGradient(style)
    if (background && !coveredByGradient) {
      addLayer(rect, background, element, { veil: isOverlay(style, rect, background) })
    }
    if (coveredByGradient || isMedia(element)) addLayer(rect, null, element)
    const clippedOut = isClippedOut(element, style, rect)

    const textual = textStyleOf(element, style)
    const glyphs = textPaint(textual)
    const inked = readable && !hidesContentOf(style) && isInked(element, textual)
    const characters = inked && !isSlottedIntoHidden(element) ? paintedTextLength(element) : 0
    if (characters > 0 && !textReadAlready.has(element)) {
      const heading = /^H[1-6]$/.test(tag)
      const linked = closestAcrossRoots(element, node => node.matches('a')) !== null
      const styleKey = styleKeyOf(element, textual)
      add(linked ? linkTexts : texts, glyphs, characters)
      addBlockText(element, glyphs, styleKey, characters)
      add(families, capFamily(textual.fontFamily), characters)
      if (!heading && !element.closest(CODE_SELECTOR)) {
        add(textStyles, styleKey, characters)
        if (linked) add(linkStyles, styleKey, characters)
      }
      if (tag === 'A') add(links, glyphs)
    }

    if (inked) {
      if (HEADING_TAGS.test(tag)) readHeadingBox(element, textual)
      readHeadingText(element, textual)
    }
    if (
      readable &&
      !code &&
      CODE_TAGS.test(tag) &&
      MONOSPACE.test(textual.fontFamily) &&
      element.textContent.trim() &&
      hasPaintedText(element)
    ) {
      code = textStyle(element, textual)
    }
    if (clippedOut) {
      if (characters > 0) textReadFirst.push(element)
      continue
    }
    readFirst.push(element)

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
          background: solid(fill),
          color: labelColor(element, style),
          radius: radiusOf(style, rect),
          padding: controlPadding ?? box(style),
          size: px(textual.fontSize),
          weight: Number(textual.fontWeight) || NORMAL_FONT_WEIGHT,
          border: border(style),
          aside: isSetAsideControl(element)
        }
        const key = JSON.stringify(control)
        const seen = controls.get(key)
        if (seen) seen.count++
        else if (controlStyleCounts[control.aside] < MAX_CONTROL_STYLES) {
          controlStyleCounts[control.aside]++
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
      (backgroundFill(style) || border(style) || style.boxShadow !== 'none')
    ) {
      input = {
        background: solid(backgroundFill(style)),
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
        background: solid(backgroundFill(style)),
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
        background: solid(backgroundFill(style)),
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

  const controlList = [...controls.values()]
    .sort((a, b) => a.aside - b.aside || b.count - a.count || a.top - b.top)
    .slice(0, MAX_CONTROL_STYLES)
  const stateControls = controlList.slice(0, MAX_STATE_CANDIDATES)

  const styleEntries = () =>
    entries(textStyles).map(([key, characters]) => [
      JSON.parse(key),
      characters,
      linkStyles.get(key) || 0
    ])

  const paragraphStylesBy = trait =>
    paragraphsBy(trait).map(([key, characters]) => [JSON.parse(key), characters])

  const walked = {
    texts: entries(texts),
    linkTexts: entries(linkTexts),
    paragraphTexts: paragraphsBy('colors'),
    paragraphStyles: paragraphStylesBy('styles'),
    exposedParagraphTexts: paragraphsBy('exposedColors'),
    exposedParagraphStyles: paragraphStylesBy('exposedStyles'),
    links: entries(links),
    borders: entries(borders),
    radius: entries(radius),
    shadows: entries(shadows),
    spacing: entries(spacing),
    maxWidths: entries(maxWidths),
    families: entries(families),
    textStyles: styleEntries(),
    headings: { ...boxHeadings, ...textHeadings },
    headline,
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
  globalThis[`${candidatesKey}:placed`] = layerElements.map(element => {
    const { left, top, right, bottom } = element.getBoundingClientRect()
    return [left, top + window.scrollY, right, bottom + window.scrollY, window.scrollY]
  })
  globalThis[SHOWN_KEY] = {
    read: readFirst,
    textRead: textReadFirst,
    headings: headingElements,
    blockTexts
  }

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
