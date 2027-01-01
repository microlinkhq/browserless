'use strict'

module.exports = function createPaint () {
  let revealedScope = false
  const RGB = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)$/
  const UNRESOLVED =
    /currentcolor|^(?:canvas|canvastext|linktext|visitedtext|activetext|buttonface|buttontext|buttonborder|field|fieldtext|highlight|highlighttext|selecteditem|selecteditemtext|mark|marktext|graytext|accentcolor|accentcolortext)$/i
  const SENTINEL = '#01020300'
  const MAX_SHADOW_LENGTH = 2000
  const context = document
    .createElementNS('http://www.w3.org/1999/xhtml', 'canvas')
    .getContext('2d', { willReadFrequently: true })
  const cache = new Map()

  const byte = value => Math.round(value).toString(16).padStart(2, '0').toUpperCase()

  const COLOR_FUNCTION_SOURCE = '(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb|color)\\([^()]*\\)'
  const COLOR_FUNCTION = new RegExp(COLOR_FUNCTION_SOURCE, 'g')
  const NUMBER = /-?[\d.]+(?:e-?\d+)?/g

  const fromChannels = (r, g, b, alpha) => {
    const alphaByte = byte(Math.min(Math.max(alpha, 0), 1) * 255)
    if (alphaByte === '00') return null
    return `#${byte(r)}${byte(g)}${byte(b)}${alphaByte === 'FF' ? '' : alphaByte}`
  }

  const paint = value => {
    context.clearRect(0, 0, 1, 1)
    context.fillStyle = SENTINEL
    context.fillStyle = value
    context.fillRect(0, 0, 1, 1)
    return context.getImageData(0, 0, 1, 1).data
  }

  const convertFunction = value => {
    if (UNRESOLVED.test(value.trim())) return null
    const [r, g, b] = paint(`rgb(from ${value} r g b / 1)`)
    const [alpha] = paint(`rgb(from ${value} calc(alpha * 255) 0 0 / 1)`)
    return fromChannels(r, g, b, alpha / 255)
  }

  const convert = value => {
    const match = value.match(RGB)
    if (!match) return convertFunction(value)
    const alpha = match[4] === undefined ? 1 : Number(match[4]) / (match[5] ? 100 : 1)
    return fromChannels(+match[1], +match[2], +match[3], alpha)
  }

  const toHex = value => {
    if (!value || value === 'transparent' || value === 'none') return null
    if (!cache.has(value)) cache.set(value, convert(value))
    return cache.get(value)
  }

  const shadow = value =>
    !value || value === 'none' || value.length > MAX_SHADOW_LENGTH
      ? null
      : value.replace(COLOR_FUNCTION, color => toHex(color) || 'transparent')

  const CHILD_COVERAGE = 0.8

  const ownTextNodes = element =>
    [...element.childNodes].filter(node => node.nodeType === 3 && node.textContent.trim())

  const ownTextLength = element =>
    ownTextNodes(element).reduce((length, node) => length + node.textContent.trim().length, 0)

  const COVERING_SIZE = /^(?:auto|cover|contain|100%)(?: (?:auto|100%))?$/

  const QUOTED = /"(?:[^"\\]|\\.)*"/g
  const PARENTHESIS_OR_SEPARATOR = /[(), ]/g

  const splitOutsideParentheses = (value, separator) => {
    const parts = []
    let depth = 0
    let start = 0
    for (const { 0: character, index } of value.matchAll(PARENTHESIS_OR_SEPARATOR)) {
      if (character === '(') depth++
      else if (character === ')') depth--
      else if (depth === 0 && character === separator) {
        parts.push(value.slice(start, index).trim())
        start = index + 1
      }
    }
    return [...parts, value.slice(start).trim()]
  }

  const layersOf = value => splitOutsideParentheses(value, ',')
  const axesOf = value => splitOutsideParentheses(value, ' ')

  const OPAQUE_HEX_LENGTH = 7
  const isOpaqueHex = hex => hex?.length === OPAQUE_HEX_LENGTH

  const GRADIENT = 'gradient'

  const isGradientFill = fill => fill === GRADIENT

  const solid = fill => (isGradientFill(fill) ? null : fill)

  const TILED = /^(?:repeat|round)$/
  const COLLAPSED_LENGTH = /^0(?:px|%)$/
  const FULL_LENGTH = /^(?:auto|cover|contain|100%)$/
  const UNSHIFTED = /^(?:0px|-?[\d.]+%)$/
  const AXES_OF_REPEAT = {
    'repeat-x': ['repeat', 'no-repeat'],
    'repeat-y': ['no-repeat', 'repeat']
  }

  const repeatAxesOf = repeat => AXES_OF_REPEAT[repeat] ?? axesOf(repeat)

  const coversAxis = (length, position, repeat, isInset) =>
    TILED.test(repeat)
      ? !COLLAPSED_LENGTH.test(length)
      : FULL_LENGTH.test(length) && UNSHIFTED.test(position) && !isInset

  const hasLength = (...lengths) => lengths.some(parseFloat)

  const coversBox = ({ size, left, top, repeat, origin }, style) => {
    const isInset = (...paddings) => origin === 'content-box' && hasLength(...paddings)
    const [width, height = 'auto'] = axesOf(size)
    const [across, down = across] = repeatAxesOf(repeat)
    return (
      coversAxis(width, left, across, isInset(style.paddingLeft, style.paddingRight)) &&
      coversAxis(height, top, down, isInset(style.paddingTop, style.paddingBottom))
    )
  }

  const BORDER_SIDES = ['Top', 'Right', 'Bottom', 'Left']
  const BROKEN_BORDER = /^(?:dashed|dotted)$/
  const MIN_DOUBLE_BORDER_WITH_GAP = 3

  const hasGaps = (borderStyle, width) =>
    BROKEN_BORDER.test(borderStyle) ||
    (borderStyle === 'double' && parseFloat(width) >= MIN_DOUBLE_BORDER_WITH_GAP)

  const showsThroughBorder = style =>
    BORDER_SIDES.some(
      side =>
        hasLength(style[`border${side}Width`]) &&
        (hasGaps(style[`border${side}Style`], style[`border${side}Width`]) ||
          !isOpaqueHex(toHex(style[`border${side}Color`])))
    )

  const boxReachOf = (box, style) => {
    const reachesPadding =
      box !== 'content-box' ||
      !hasLength(style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft)
    const reachesBorder = box === 'border-box' || !showsThroughBorder(style)
    return Number(reachesPadding) + Number(reachesBorder)
  }

  const paintReachOf = ({ clip, origin, repeat, attachment }, style) =>
    attachment === 'fixed' || repeatAxesOf(repeat).every(axis => TILED.test(axis))
      ? boxReachOf(clip, style)
      : Math.min(boxReachOf(clip, style), boxReachOf(origin, style))

  const NORMAL_BLEND = 'normal'

  const coveringGradients = style => {
    const [sizes, lefts, tops, repeats, origins, clips, blends, attachments] = [
      style.backgroundSize,
      style.backgroundPositionX,
      style.backgroundPositionY,
      style.backgroundRepeat,
      style.backgroundOrigin,
      style.backgroundClip,
      style.backgroundBlendMode,
      style.backgroundAttachment
    ].map(layersOf)
    const images = layersOf(style.backgroundImage.replace(QUOTED, ''))
    const colorReach = boxReachOf(clips[(images.length - 1) % clips.length], style)
    return images.flatMap((layer, index) => {
      const valueFor = values => values[index % values.length]
      const stops = (layer.match(COLOR_FUNCTION) ?? []).map(toHex)
      if (valueFor(clips) === 'text' || !stops.some(Boolean)) return []
      const isOpaque = stops.every(isOpaqueHex)
      const placement = {
        size: valueFor(sizes),
        left: valueFor(lefts),
        top: valueFor(tops),
        repeat: valueFor(repeats),
        origin: valueFor(origins),
        clip: valueFor(clips),
        attachment: valueFor(attachments)
      }
      const covers = (isOpaque || COVERING_SIZE.test(placement.size)) && coversBox(placement, style)
      const hidesColor =
        isOpaque &&
        valueFor(blends) === NORMAL_BLEND &&
        paintReachOf(placement, style) >= colorReach
      return covers ? [{ stops, isOpaque, hidesColor }] : []
    })
  }

  const gradientPaint = style => {
    const layers = coveringGradients(style)
    const opaqueLayer = layers.findIndex(({ isOpaque }) => isOpaque)
    const isOpaque = opaqueLayer !== -1
    const visible = isOpaque ? layers.slice(0, opaqueLayer + 1) : layers
    const seen = new Set(visible.flatMap(({ stops }) => stops))
    return { fill: seen.size > 1 ? GRADIENT : [...seen][0] ?? null, isOpaque }
  }

  const isCoveredByGradient = style => coveringGradients(style).some(({ hidesColor }) => hidesColor)

  const backgroundPaint = style => {
    const gradient = gradientPaint(style)
    if (gradient.isOpaque) return gradient
    const color = toHex(style.backgroundColor)
    return color ? { fill: color, isOpaque: isOpaqueHex(color) } : gradient
  }

  const backgroundFill = style => backgroundPaint(style).fill

  const MIN_PSEUDO_OPACITY = 0.1

  const matrixValues = transform =>
    transform
      .slice(transform.indexOf('(') + 1)
      .match(NUMBER)
      ?.map(Number) ?? []

  const transformScale = transform => {
    if (transform === 'none') return 1
    const values = matrixValues(transform)
    if (values.length < 4) return 1
    const [a, b, c, d] = transform.startsWith('matrix3d')
      ? [values[0], values[1], values[4], values[5]]
      : values
    return Math.hypot(a, b) * Math.hypot(c, d)
  }

  const transformTranslation = transform => {
    if (transform === 'none') return [0, 0]
    const values = matrixValues(transform)
    if (transform.startsWith('matrix3d')) return [values[12] ?? 0, values[13] ?? 0]
    return [values[4] ?? 0, values[5] ?? 0]
  }

  const visibleShare = (offset, length) =>
    length > 0 ? Math.max(0, 1 - Math.abs(offset) / length) : 0

  const UNCLIPPED_INSET = /^inset\(0(?:px|%)?(?: 0(?:px|%)?){0,3}(?: round [^)]*)?\)$/
  const ZERO_RADIUS_SHAPE = /^(?:circle|ellipse)\((?:0(?:px|%)?\b(?!\.))/
  const INSET_SHAPE = /^inset\((.*?)(?:\s+round\b.*)?\)$/
  const LEGACY_CLIP_RECT = /^rect\(([^,\s]+),?\s*([^,\s]+),?\s*([^,\s]+),?\s*([^,\s]+)\)$/
  const MIN_CLIP_SPAN = 1
  const FILTER_OPACITY = /opacity\(([\d.]+)(%?)\)/g
  const TRANSPARENT_COLOR = /^(?:transparent|rgba\([^)]*,\s*0\)|#[\da-f]{6}00)$/i
  const PERCENT = 100

  const LENGTH_TERM = /[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?(?:px|%)/gi
  const CALC = /^calc\((.*)\)$/
  const SPACED_OPERATOR = /\s+([+-])\s+/g

  const lengthIn = (token, reference) => {
    const body = token.replace(CALC, '$1').replace(/\s+/g, '')
    const terms = body.match(LENGTH_TERM)
    if (!terms || terms.join('') !== body) return NaN
    return terms.reduce(
      (sum, term) =>
        sum + (term.endsWith('%') ? (parseFloat(term) * reference) / PERCENT : parseFloat(term)),
      0
    )
  }

  const pixelsIn = (token, reference) => lengthIn(token, reference) || 0

  const lengthTokens = value => value.trim().replace(SPACED_OPERATOR, '$1').split(/\s+/)

  const isUnclipped = clipPath => clipPath === 'none' || UNCLIPPED_INSET.test(clipPath)

  const insetEdges = values => {
    const [top, right = top, bottom = top, left = right] = values
    return { top, right, bottom, left }
  }

  const isInsetToNothing = (clipPath, width, height) => {
    const match = clipPath.match(INSET_SHAPE)
    if (!match) return false
    const { top, right, bottom, left } = insetEdges(lengthTokens(match[1]))
    return (
      pixelsIn(left, width) + pixelsIn(right, width) >= width ||
      pixelsIn(top, height) + pixelsIn(bottom, height) >= height
    )
  }

  const clipSpan = (from, to) => parseFloat(to) - parseFloat(from)

  const isLegacyClippedToNothing = style => {
    if (style.position !== 'absolute' && style.position !== 'fixed') return false
    const edges = LEGACY_CLIP_RECT.exec(style.clip)
    if (!edges) return false
    const [, top, right, bottom, left] = edges
    return clipSpan(left, right) < MIN_CLIP_SPAN || clipSpan(top, bottom) < MIN_CLIP_SPAN
  }

  const isClippedToNothing = (style, width, height) =>
    ZERO_RADIUS_SHAPE.test(style.clipPath) ||
    isInsetToNothing(style.clipPath, width, height) ||
    isLegacyClippedToNothing(style)

  const filterOpacity = filter => {
    let opacity = 1
    for (const [, value, percent] of filter.matchAll(FILTER_OPACITY)) {
      opacity *= percent ? Number(value) / PERCENT : Number(value)
    }
    return opacity
  }

  const maskColors = mask => [...mask.matchAll(COLOR_FUNCTION)].map(([color]) => color)

  const isMaskedOut = mask => {
    const colors = maskColors(mask)
    return (
      !mask.includes('url(') &&
      colors.length > 0 &&
      colors.every(color => TRANSPARENT_COLOR.test(color.replace(/\s+/g, ' ')))
    )
  }

  const isFilteredOut = style => filterOpacity(style.filter) < MIN_PSEUDO_OPACITY

  const removesPaint = (style, width, height) =>
    isClippedToNothing(style, width, height) ||
    isFilteredOut(style) ||
    isMaskedOut(style.maskImage ?? style.webkitMaskImage ?? 'none')

  const isPainted = style =>
    style.visibility === 'visible' &&
    style.contentVisibility !== 'hidden' &&
    isUnclipped(style.clipPath) &&
    style.clip === 'auto' &&
    filterOpacity(style.filter) >= 1 &&
    (style.maskImage ?? 'none') === 'none' &&
    (style.webkitMaskImage ?? 'none') === 'none' &&
    parseFloat(style.opacity) >= MIN_PSEUDO_OPACITY

  const offset = value => parseFloat(value) || 0

  const individualTranslation = (translate, width, height) => {
    const [x = '0px', y = '0px'] = lengthTokens(translate)
    return [pixelsIn(x, width), pixelsIn(y, height)]
  }

  const individualScale = scale => {
    if (!scale || scale === 'none') return 1
    const [x, y = x] = scale.split(/\s+/).map(Number)
    return Math.abs(x * y)
  }

  const coversElement = (style, rect) => {
    if (!isPainted(style)) return false
    const width = parseFloat(style.width) || 0
    const height = parseFloat(style.height) || 0
    const [translateX, translateY] = transformTranslation(style.transform)
    const [individualX, individualY] = individualTranslation(style.translate, width, height)
    const x = translateX + individualX + offset(style.left) + offset(style.marginLeft)
    const y = translateY + individualY + offset(style.top) + offset(style.marginTop)
    const scale = transformScale(style.transform) * individualScale(style.scale)
    return (
      width * height * scale * visibleShare(x, width) * visibleShare(y, height) >=
      rect.width * rect.height * CHILD_COVERAGE
    )
  }

  const PSEUDO_ELEMENTS = ['::before', '::after']

  const coveringPseudoFills = (element, rect) =>
    PSEUDO_ELEMENTS.flatMap(pseudo => {
      const style = settledStyle(element, pseudo)
      if (style.content === 'none' || !coversElement(style, rect)) return []
      const { fill, isOpaque } = backgroundPaint(style)
      return fill ? [{ fill, isOpaque, style }] : []
    })

  const FLEX_OR_GRID = /flex|grid/
  const ALWAYS_STACKED_POSITIONS = new Set(['fixed', 'sticky'])
  const STACKED_UNLESS_NONE = [
    'transform',
    'translate',
    'rotate',
    'scale',
    'filter',
    'backdropFilter',
    'perspective',
    'clipPath',
    'maskImage',
    'webkitMaskBoxImageSource',
    'webkitBoxReflect',
    'offsetPath',
    'viewTransitionName'
  ]
  const STACKING_CONTAIN = /layout|paint|strict|content/
  const STACKING_WILL_CHANGE = new Set([
    'opacity',
    'transform',
    'translate',
    'rotate',
    'scale',
    'filter',
    'backdrop-filter',
    'perspective',
    'clip-path',
    'mask',
    'mask-image',
    'isolation',
    'mix-blend-mode',
    'contain',
    'view-transition-name',
    'position',
    'offset-path',
    'transform-style',
    '-webkit-box-reflect'
  ])

  const parentOf = element =>
    element.assignedSlot ?? element.parentElement ?? element.getRootNode().host ?? null

  const boxParentOf = element => {
    let parent = parentOf(element)
    while (parent && window.getComputedStyle(parent).display === 'contents') {
      parent = parentOf(parent)
    }
    return parent
  }

  const zIndexApplies = (style, container) =>
    style.position !== 'static' ||
    (Boolean(container) && FLEX_OR_GRID.test(window.getComputedStyle(container).display))

  const isStackingContext = (element, style) =>
    ALWAYS_STACKED_POSITIONS.has(style.position) ||
    (style.zIndex !== 'auto' && zIndexApplies(style, boxParentOf(element))) ||
    Number(style.opacity) < 1 ||
    STACKED_UNLESS_NONE.some(property => (style[property] ?? 'none') !== 'none') ||
    style.mixBlendMode !== 'normal' ||
    style.isolation === 'isolate' ||
    style.contentVisibility === 'auto' ||
    style.transformStyle === 'preserve-3d' ||
    STACKING_CONTAIN.test(style.contain) ||
    style.willChange.split(/,\s*/).some(property => STACKING_WILL_CHANGE.has(property))

  const paintsAboveBackground = (pseudoStyle, element, style) =>
    Number(pseudoStyle.zIndex) >= 0 ||
    pseudoStyle.zIndex === 'auto' ||
    !zIndexApplies(pseudoStyle, element) ||
    isStackingContext(element, style)

  const overlayFill = (element, style, rect) =>
    coveringPseudoFills(element, rect).find(
      ({ isOpaque, style: pseudoStyle }) =>
        isOpaque &&
        Number(pseudoStyle.opacity) === 1 &&
        paintsAboveBackground(pseudoStyle, element, style)
    )?.fill ?? null

  const pseudoFill = (element, rect) => coveringPseudoFills(element, rect)[0]?.fill ?? null

  const coveringChild = (element, rect) => {
    const child = element.firstElementChild
    if (!child || child !== element.lastElementChild) return null
    const childRect = child.getBoundingClientRect()
    return childRect.width * childRect.height < rect.width * rect.height * CHILD_COVERAGE
      ? null
      : child
  }

  const childFill = (element, rect) => {
    const child = coveringChild(element, rect)
    if (!child) return null
    const style = settledStyle(child)
    if (!isPainted(style)) return null
    return backgroundFill(style)
  }

  const controlFill = (element, style, rect) =>
    overlayFill(element, style, rect) ||
    backgroundFill(style) ||
    pseudoFill(element, rect) ||
    childFill(element, rect)

  const textPaint = style => toHex(style.webkitTextFillColor)

  const textStyleOf = (element, style) => {
    const slot = ownTextNodes(element)[0]?.assignedSlot
    return slot ? settledStyle(slot) : style
  }

  const labelColor = (element, style) => {
    if (ownTextLength(element) > 0) return textPaint(textStyleOf(element, style))
    const walker = document.createTreeWalker(element, window.NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.textContent.trim() && node.parentElement.checkVisibility()) {
        return textPaint(settledStyle(node.assignedSlot ?? node.parentElement))
      }
    }
    return textPaint(style)
  }

  const SETTLED_PROPERTIES = [
    'backgroundColor',
    'backgroundImage',
    'backgroundClip',
    'backgroundSize',
    'backgroundPositionX',
    'backgroundPositionY',
    'backgroundRepeat',
    'backgroundOrigin',
    'clip',
    'contentVisibility',
    'color',
    'webkitTextFillColor',
    'fontFamily',
    'fontSize',
    'fontWeight',
    'lineHeight',
    'letterSpacing',
    'borderTopColor',
    'boxShadow',
    'outlineColor',
    'outlineWidth',
    'textDecorationLine',
    'opacity',
    'clipPath',
    'visibility',
    'filter',
    'left',
    'top',
    'transform',
    'translate',
    'scale',
    'maskImage'
  ]
  const STILL_TRANSITION = /^0s(?:, 0s)*$/

  const animationsOf = (element, pseudo) =>
    pseudo
      ? element
        .getAnimations({ subtree: true })
        .filter(({ effect }) => effect?.target === element && effect.pseudoElement === pseudo)
      : element.getAnimations()

  const ADDING_COMPOSITES = new Set(['add', 'accumulate'])

  const isFinished = animation => animation.playState === 'finished'

  const lastKeyframesOf = animation =>
    animation.effect.getKeyframes().filter(keyframe => keyframe.computedOffset === 1)

  const addsAtEnd = animation =>
    ADDING_COMPOSITES.has(animation.effect.composite) ||
    lastKeyframesOf(animation).some(keyframe => ADDING_COMPOSITES.has(keyframe.composite))

  const COLOR_DEPENDENT_PROPERTIES = [
    'color',
    'backgroundColor',
    'borderTopColor',
    'outlineColor',
    'webkitTextFillColor',
    'boxShadow'
  ]

  const animationEnds = (element, pseudo) => {
    const ends = {}
    for (const animation of animationsOf(element, pseudo)) {
      if (animation.currentTime === null || !animation.effect) continue
      const isShownAsIs = isFinished(animation) || addsAtEnd(animation)
      const keyframe = Object.assign(
        {},
        ...(isShownAsIs ? animation.effect.getKeyframes() : lastKeyframesOf(animation))
      )
      for (const property of SETTLED_PROPERTIES) {
        if (!(property in keyframe)) continue
        if (isShownAsIs) delete ends[property]
        else ends[property] = keyframe[property]
      }
    }
    return ends
  }

  const SEEK_INSIDE_MS = 1
  const SEEK_INSIDE_PERCENT = 0.01
  const REVERSED_DIRECTIONS = new Set(['reverse', 'alternate-reverse'])

  const lastKeyframeTime = animation => {
    const { delay, duration, direction } = animation.effect.getComputedTiming()
    const reversed = REVERSED_DIRECTIONS.has(direction)
    if (typeof duration === 'number') {
      return reversed ? delay + SEEK_INSIDE_MS : delay + duration - SEEK_INSIDE_MS
    }
    const span = duration.to('percent').value
    return window.CSS.percent(reversed ? SEEK_INSIDE_PERCENT : span - SEEK_INSIDE_PERCENT)
  }

  const holdAtLastKeyframe = (animation, holds) => {
    const keyframe = Object.assign({}, ...lastKeyframesOf(animation), { offset: null })
    const { target, pseudoElement, composite } = animation.effect
    const hold = target.animate([keyframe, keyframe], {
      duration: 1,
      fill: 'both',
      pseudoElement,
      composite
    })
    holds.push(hold)
    hold.pause()
  }

  const holdAsShown = (animation, holds) => {
    const { target, pseudoElement, composite } = animation.effect
    const hold = target.animate(animation.effect.getKeyframes(), {
      ...animation.effect.getTiming(),
      pseudoElement,
      composite,
      timeline: animation.timeline,
      rangeStart: animation.rangeStart,
      rangeEnd: animation.rangeEnd
    })
    holds.push(hold)
    hold.pause()
    hold.currentTime = animation.currentTime
  }

  const forThisTask = compute => {
    let value = null
    return () => {
      if (value === null) {
        value = compute()
        queueMicrotask(() => {
          value = null
        })
      }
      return value
    }
  }

  const openShadowRoots = (root = document) => {
    const roots = []
    const scopes = [root]
    const enter = element => {
      if (!element.shadowRoot) return
      roots.push(element.shadowRoot)
      scopes.push(element.shadowRoot)
    }
    enter(root)
    while (scopes.length) {
      for (const element of scopes.pop().querySelectorAll('*')) enter(element)
    }
    return roots
  }

  const pageAnimations = () =>
    [document, ...openShadowRoots()].flatMap(scope => scope.getAnimations())

  const animationsUnder = element => [
    ...element.getAnimations({ subtree: true }),
    ...openShadowRoots(element).flatMap(root => root.getAnimations())
  ]

  const ANIMATION_END_MARGIN_MS = 1
  const ANIMATION_END_MARGIN_SHARE = 0.01
  const MAX_SEEK_AHEAD_MS = 5000

  const activeEndOf = ({ delay, activeDuration, endTime }) =>
    Math.min(delay + activeDuration, endTime)

  const endsSoon = animation => {
    const remaining =
      activeEndOf(animation.effect.getComputedTiming()) - (animation.currentTime ?? 0)
    return remaining / animation.playbackRate <= MAX_SEEK_AHEAD_MS
  }

  const lastActiveTimeOf = animation => {
    const timing = animation.effect.getComputedTiming()
    const activeEnd = activeEndOf(timing)
    const activeInterval = activeEnd - timing.delay
    return (
      activeEnd - Math.min(ANIMATION_END_MARGIN_MS, activeInterval * ANIMATION_END_MARGIN_SHARE)
    )
  }

  const isSeekable = animation =>
    animation.playState === 'running' &&
    animation.timeline === document.timeline &&
    animation.playbackRate > 0 &&
    animation.effect?.target instanceof window.Element &&
    endsSoon(animation)

  const seekToEnd = animations => {
    const saved = animations.map(animation => animation.currentTime)
    for (const animation of animations) animation.currentTime = lastActiveTimeOf(animation)
    return () =>
      animations.forEach((animation, position) => {
        animation.currentTime = saved[position]
      })
  }

  const animatesColor = animation =>
    animation.effect?.getKeyframes().some(keyframe => 'color' in keyframe)

  const currentPageAnimations = forThisTask(pageAnimations)

  const pageColorAnimations = forThisTask(() => currentPageAnimations().filter(animatesColor))

  const flatChildrenOf = element => {
    if (element.shadowRoot) return [...element.shadowRoot.children]
    const assigned = element.localName === 'slot' ? element.assignedElements({ flatten: true }) : []
    return assigned.length ? assigned : [...element.children]
  }

  const hasTransition = (element, pseudo) => {
    const style = window.getComputedStyle(element, pseudo)
    return (
      !STILL_TRANSITION.test(style.transitionDuration) ||
      !STILL_TRANSITION.test(style.transitionDelay)
    )
  }

  const PSEUDO_TARGETS = [null, ...PSEUDO_ELEMENTS]

  const MAX_TRANSITION_SCAN = 5000

  const transitionsUnder = target => {
    const pending = flatChildrenOf(target)
    for (let scanned = 0; pending.length; scanned++) {
      if (scanned === MAX_TRANSITION_SCAN) return true
      const element = pending.pop()
      if (PSEUDO_TARGETS.some(pseudo => hasTransition(element, pseudo))) return true
      for (const child of flatChildrenOf(element)) pending.push(child)
    }
    return false
  }

  const transitionsUnderTarget = forThisTask(() => new Map())

  const holdStartsTransitions = ({ effect }) => {
    if (effect.pseudoElement !== null) return false
    const known = transitionsUnderTarget()
    if (!known.has(effect.target)) known.set(effect.target, transitionsUnder(effect.target))
    return known.get(effect.target)
  }

  const isHoldable = animation =>
    animation.currentTime !== null && !holdStartsTransitions(animation)

  const colorAnimations = () => pageColorAnimations().filter(isHoldable)

  const inheritsFrom = (element, target) => {
    for (let node = element; node; node = parentOf(node)) {
      if (node === target) return true
    }
    return false
  }

  const colorAnimationsOver = (element, pseudo) =>
    colorAnimations().filter(({ effect }) =>
      effect.pseudoElement === null
        ? inheritsFrom(element, effect.target)
        : effect.target === element && effect.pseudoElement === pseudo
    )

  const heldLayers = () => {
    const held = new Map()
    return {
      isAbove: ({ effect }) => held.get(effect.target)?.has(effect.pseudoElement) ?? false,
      start: ({ effect }) => {
        if (!held.has(effect.target)) held.set(effect.target, new Set())
        held.get(effect.target).add(effect.pseudoElement)
      }
    }
  }

  const METRIC_PROPERTIES = ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing']

  const unfinished = animation =>
    animation.currentTime !== null && animation.effect && !isFinished(animation)

  const animatesMetric = animation =>
    animation.effect
      .getKeyframes()
      .some(keyframe => METRIC_PROPERTIES.some(property => property in keyframe))

  const pageMetricAnimations = forThisTask(() =>
    currentPageAnimations().filter(animation => animation.effect && animatesMetric(animation))
  )

  const ancestorMetricAnimations = element => {
    if (revealedScope) return []
    const parent = parentOf(element)
    return pageMetricAnimations().filter(
      animation =>
        unfinished(animation) &&
        animation.effect.pseudoElement === null &&
        inheritsFrom(parent, animation.effect.target)
    )
  }

  const shadowRootsForTask = forThisTask(openShadowRoots)

  const runningTransitions = () =>
    [document, ...shadowRootsForTask()]
      .flatMap(scope => scope.getAnimations())
      .filter(animation => animation instanceof window.CSSTransition)

  const transitionCanceller = () => {
    const earlier = new Set(runningTransitions())
    return () => {
      for (const transition of runningTransitions()) {
        if (!earlier.has(transition)) transition.cancel()
      }
    }
  }

  const measureAtAnimationEnd = (element, measure) => {
    const animations = []
    for (let node = element; node; node = parentOf(node)) {
      animations.push(...animationsOf(node, null).filter(unfinished))
    }
    if (!animations.length) return measure()
    const cancelStartedTransitions = transitionCanceller()
    const holds = []
    try {
      for (const animation of animations) holdAtLastKeyframe(animation, holds)
      cancelStartedTransitions()
      return measure()
    } finally {
      for (const hold of holds) hold.cancel()
      cancelStartedTransitions()
    }
  }

  const keepsItsEnd = ({ fill }) => fill === 'forwards' || fill === 'both'

  const lastAppliedTime = animation => {
    const timing = animation.effect.getComputedTiming()
    const activeEnd = activeEndOf(timing)
    return keepsItsEnd(timing) && Number.isFinite(activeEnd)
      ? activeEnd
      : lastKeyframeTime(animation)
  }

  const readMetricsAtEnd = (element, pseudo, ends) => {
    const inherited = ancestorMetricAnimations(element)
    if (!inherited.length && !METRIC_PROPERTIES.some(property => property in ends)) return
    const animations = [...animationsOf(element, pseudo).filter(unfinished), ...inherited]
    const resumeAt = animations.map(animation => animation.currentTime)
    try {
      for (const animation of animations) animation.currentTime = lastAppliedTime(animation)
      const style = window.getComputedStyle(element, pseudo)
      for (const property of METRIC_PROPERTIES) ends[property] = style[property]
    } finally {
      animations.forEach((animation, index) => {
        animation.currentTime = resumeAt[index]
      })
    }
  }

  const readAtColorEnd = (animations, style, ends) => {
    const seeked = []
    const resumeAt = []
    const holds = []
    const layers = heldLayers()
    try {
      for (const animation of animations) {
        if (layers.isAbove(animation)) {
          const hold = isFinished(animation) ? holdAsShown : holdAtLastKeyframe
          hold(animation, holds)
        } else if (isFinished(animation)) {
          continue
        } else if (addsAtEnd(animation)) {
          seeked.push(animation)
        } else {
          holdAtLastKeyframe(animation, holds)
          layers.start(animation)
        }
      }
      for (const animation of seeked) {
        resumeAt.push(animation.currentTime)
        animation.currentTime = lastKeyframeTime(animation)
      }
      for (const property of COLOR_DEPENDENT_PROPERTIES) {
        if (!(property in ends)) ends[property] = style[property]
      }
    } finally {
      for (const hold of holds) hold.cancel()
      resumeAt.forEach((time, index) => {
        seeked[index].currentTime = time
      })
    }
  }

  const settledStyle = (element, pseudo = null) => {
    const style = window.getComputedStyle(element, pseudo)
    const isStill =
      style.animationName === 'none' && STILL_TRANSITION.test(style.transitionDuration)
    const colorAnimationsHere = colorAnimationsOver(element, pseudo)
    const inheritedMetrics = ancestorMetricAnimations(element)
    if (isStill && !colorAnimationsHere.length && !inheritedMetrics.length) return style
    const ends = isStill ? {} : animationEnds(element, pseudo)
    readAtColorEnd(colorAnimationsHere, style, ends)
    if (!isStill || inheritedMetrics.length) readMetricsAtEnd(element, pseudo, ends)
    return new Proxy(style, {
      get: (target, property) => {
        if (property in ends) return ends[property]
        const value = target[property]
        return typeof value === 'function' ? value.bind(target) : value
      }
    })
  }

  const hasPaintRemover = style =>
    style.clipPath !== 'none' ||
    style.clip !== 'auto' ||
    style.filter !== 'none' ||
    (style.maskImage ?? 'none') !== 'none'

  const isBoxless = style => style.display === 'contents'

  const isClippedAway = (element, style) => {
    if (isBoxless(style) || !hasPaintRemover(style)) return false
    const rect = element.getBoundingClientRect()
    return removesPaint(style, rect.width, rect.height)
  }

  const paintedOpacity = (element, style) => {
    if (isBoxless(style)) return 1
    return isClippedAway(element, style)
      ? 0
      : parseFloat(style.opacity) * filterOpacity(style.filter)
  }

  const opacityChain = (ownOpacity = paintedOpacity) => {
    const cache = new Map()
    const chain = element => {
      if (!element || element === document.documentElement) return 1
      if (cache.has(element)) return cache.get(element)
      const opacity =
        ownOpacity(element, window.getComputedStyle(element)) * chain(parentOf(element))
      cache.set(element, opacity)
      return opacity
    }
    return chain
  }

  const shownOpacity = (chain, element) =>
    window.getComputedStyle(element).visibility === 'visible' ? chain(element) : 0

  return {
    toHex,
    shadow,
    ownTextNodes,
    ownTextLength,
    controlFill,
    backgroundFill,
    isCoveredByGradient,
    isGradientFill,
    solid,
    labelColor,
    settledStyle,
    coveringChild,
    removesPaint,
    filterOpacity,
    isMaskedOut,
    maskColors,
    isFilteredOut,
    isLegacyClippedToNothing,
    lengthIn,
    lengthTokens,
    parentOf,
    flatChildrenOf,
    pageAnimations,
    animationsUnder,
    isSeekable,
    seekToEnd,
    measureAtAnimationEnd,
    openShadowRoots,
    judgeShownMetrics: () => {
      revealedScope = true
    },
    textPaint,
    textStyleOf,
    isBoxless,
    isClippedAway,
    paintedOpacity,
    opacityChain,
    shownOpacity
  }
}
