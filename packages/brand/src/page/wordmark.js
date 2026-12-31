'use strict'

const readWordmark = ({
  candidatesKey,
  maxLinksChecked,
  maxLogoElements,
  maxTextNodes,
  maxSourceLength,
  topBand
}) => {
  const HOME_PATH =
    /^\/(?:(?:home(?:page)?|[a-z]{2}(?:-[a-z]{2})?)\/?)?(?:index\.(?:html?|php|aspx?))?$/i
  const HOME_LABEL = /\b(?:home(?:page)?|logo)\b/i
  const BACKGROUND_URL = /url\("((?:\\[\s\S]|[^"\\])*)"\)/
  const CSS_ESCAPE = /\\(["\\])/g
  const TRANSPARENT = 'rgba(0, 0, 0, 0)'
  const FILTERED_OUT = /\bopacity\(0\)/
  const EMPTY_CIRCLE = /^circle\(0(?:px|%)?[\s)]/
  const INSET = /^inset\((.*?)(?: round .*?)?\)(?: [a-z]+-box)?$/
  const INSET_VALUE = /calc\([^()]*\)|\S+/g
  const CALC_WRAPPER = /^calc\(|\)$/g
  const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'
  const HEADERS = 'header, nav, [role=banner i]'
  const MIN_TEXT_PX = 2
  const MAX_TEXT_LENGTH = 200

  const isHomeLink = link => {
    const label = `${link.getAttribute('aria-label') ?? ''} ${link.getAttribute('title') ?? ''}`
    if (HOME_LABEL.test(label)) return true
    if (link.getAttribute('href').trim().startsWith('#')) return false
    try {
      const target = new URL(link.getAttribute('href'), document.baseURI)
      return (
        target.origin === window.location.origin && !target.hash && HOME_PATH.test(target.pathname)
      )
    } catch {
      return false
    }
  }

  const inViewport = rect =>
    rect.bottom > 0 &&
    rect.right > 0 &&
    rect.top < window.innerHeight &&
    rect.left < window.innerWidth

  const flatParent = node =>
    node.assignedSlot ?? node.parentElement ?? node.getRootNode().host ?? null

  const flatChildren = node => {
    if (node.shadowRoot) return node.shadowRoot.childNodes
    const assigned = node.localName === 'slot' ? node.assignedNodes() : []
    return assigned.length ? assigned : node.childNodes
  }

  const flatTree = function * (root, isSkipped) {
    const stack = [root]
    while (stack.length) {
      const node = stack.pop()
      if (isSkipped(node)) continue
      yield node
      const children = flatChildren(node)
      for (let index = children.length - 1; index >= 0; index--) stack.push(children[index])
    }
  }

  const flatPath = function * (element) {
    for (let node = element; node; node = flatParent(node)) yield node
  }

  const isSvg = element => element.namespaceURI === SVG_NAMESPACE && element.localName === 'svg'
  const isInsideSvg = element => element.namespaceURI === SVG_NAMESPACE && !isSvg(element)
  const answer = (source, key, value) =>
    value ? { source, ...(value.length <= maxSourceLength && { [key]: value }) } : null

  const backgroundUrlOf = element => {
    const match = window.getComputedStyle(element).backgroundImage.match(BACKGROUND_URL)
    return match && match[1].replace(CSS_ESCAPE, '$1')
  }

  const sourceOf = element => {
    if (element.localName === 'img') return answer('img', 'url', element.currentSrc || element.src)
    if (isSvg(element)) return answer('svg', 'svg', element.outerHTML)
    return answer('background', 'url', backgroundUrlOf(element))
  }

  const findLogo = link => {
    let seen = 0
    for (const element of flatTree(link, node => node !== link && isInsideSvg(node))) {
      if (element.nodeType !== window.Node.ELEMENT_NODE) continue
      if (seen++ >= maxLogoElements) break
      const box = shownBoxOf(element)
      const found = box && sourceOf(element)
      if (found) return { element, box, found }
    }
    return null
  }

  const isTiny = rect => rect.width < MIN_TEXT_PX || rect.height < MIN_TEXT_PX

  const isClipping = style =>
    style.overflow !== 'visible' || style.clip !== 'auto' || style.clipPath !== 'none'

  const intersect = (rect, box) => {
    const left = Math.max(rect.left, box.left)
    const top = Math.max(rect.top, box.top)
    const right = Math.min(rect.right, box.right)
    const bottom = Math.min(rect.bottom, box.bottom)
    return { left, top, right, bottom, width: right - left, height: bottom - top }
  }

  const lengthOf = (value, size) => {
    let sign = 1
    let total = 0
    for (const term of value.replace(CALC_WRAPPER, '').split(' ')) {
      if (term === '+' || term === '-') {
        sign = term === '-' ? -1 : 1
        continue
      }
      total += sign * (term.endsWith('%') ? (parseFloat(term) / 100) * size : parseFloat(term))
    }
    return total
  }

  const clipToInset = (visible, box, clipPath) => {
    const values = clipPath.match(INSET)?.[1].match(INSET_VALUE)
    if (!values) return visible
    const [top, right = top, bottom = top, left = right] = values
    const clipped = {
      left: box.left + lengthOf(left, box.width),
      top: box.top + lengthOf(top, box.height),
      right: box.right - lengthOf(right, box.width),
      bottom: box.bottom - lengthOf(bottom, box.height)
    }
    return Object.values(clipped).every(Number.isFinite) ? intersect(visible, clipped) : visible
  }

  const holdsPositioned = style =>
    [
      style.transform,
      style.perspective,
      style.filter,
      style.backdropFilter,
      style.translate,
      style.rotate,
      style.scale
    ].some(value => value !== 'none') ||
    /layout|paint|strict|content/.test(style.contain) ||
    /transform|perspective|filter|translate|rotate|scale/.test(style.willChange)

  const clippedPart = (rect, element) => {
    let visible = rect
    let position = 'static'
    for (const node of flatPath(element)) {
      if (node === document.body || node === document.documentElement) break
      const style = window.getComputedStyle(node)
      if (style.display === 'contents') continue
      if (FILTERED_OUT.test(style.filter) || EMPTY_CIRCLE.test(style.clipPath)) return null
      const box = node.getBoundingClientRect()
      visible = clipToInset(visible, box, style.clipPath)
      if (style.display === 'inline' && node !== element) continue
      const escapes =
        position === 'fixed' || (position === 'absolute' && style.position === 'static')
      if (escapes && !holdsPositioned(style)) continue
      if (isClipping(style)) visible = intersect(visible, box)
      position = style.position
    }
    return visible
  }

  const visiblePart = (rect, element) => {
    const part = clippedPart(rect, element)
    return part && !isTiny(part) && inViewport(part) ? part : null
  }

  const shownBoxOf = element =>
    element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
      ? visiblePart(element.getBoundingClientRect(), element)
      : null

  const boxOf = element =>
    window.getComputedStyle(element).display === 'contents' ? boxOf(flatParent(element)) : element

  const isInkless = (element, link) => {
    if (window.getComputedStyle(element).webkitTextFillColor !== TRANSPARENT) return false
    for (const node of flatPath(element)) {
      if (window.getComputedStyle(node).backgroundClip.includes('text')) return false
      if (node === link) break
    }
    return true
  }

  const isWholeRect = (rect, part) =>
    Boolean(part) && part.width >= rect.width - 1 && part.height >= rect.height - 1

  const isMostlyShown = (rect, part) =>
    Boolean(part) &&
    part.width >= rect.width / 2 &&
    part.height >= rect.height / 2 &&
    inViewport(part)

  const shownCharactersOf = (node, parent) => {
    const range = document.createRange()
    let offset = 0
    let shown = ''
    for (const character of node.data.slice(0, MAX_TEXT_LENGTH)) {
      range.setStart(node, offset)
      offset += character.length
      range.setEnd(node, offset)
      const [rect] = range.getClientRects()
      if (rect && isMostlyShown(rect, clippedPart(rect, parent))) shown += character
    }
    return shown
  }

  const shownPartOf = (node, link) => {
    const parent = flatParent(node)
    if (!boxOf(parent).checkVisibility({ checkOpacity: true })) return null
    if (window.getComputedStyle(parent).visibility !== 'visible' || isInkless(parent, link)) {
      return null
    }
    const range = document.createRange()
    range.selectNodeContents(node)
    const whole = [...range.getClientRects()]
    const parts = whole.map(rect => visiblePart(rect, parent))
    const rects = parts.filter(Boolean)
    if (rects.length === 0) return null
    const isCut = whole.some((rect, index) => !isWholeRect(rect, parts[index]))
    return { data: isCut ? shownCharactersOf(node, parent) : node.data, rects }
  }

  const isSameWord = (previous, next) =>
    /\S$/.test(previous.data) &&
    /^\S/.test(next.data) &&
    Math.abs(next.first.left - previous.last.right) < 1 &&
    next.first.top < previous.last.bottom &&
    next.first.bottom > previous.last.top

  const shownTextOf = link => {
    let text = ''
    let previous
    let seen = 0
    const rects = []
    for (const node of flatTree(link, isSvg)) {
      if (node.nodeType !== window.Node.TEXT_NODE) continue
      if (seen++ >= maxTextNodes) break
      const part = node.data.trim() ? shownPartOf(node, link) : null
      const words = part?.data.trim().replace(/\s+/g, ' ')
      if (!words) continue
      const next = { data: part.data, first: part.rects[0], last: part.rects.at(-1) }
      if (previous && !isSameWord(previous, next)) text += ' '
      text += words
      previous = next
      rects.push(...part.rects)
    }
    return { text: text.slice(0, MAX_TEXT_LENGTH), rects }
  }

  const unionOf = rects => {
    const left = Math.max(0, Math.min(...rects.map(rect => rect.left)))
    const top = Math.max(0, Math.min(...rects.map(rect => rect.top)))
    const right = Math.min(window.innerWidth, Math.max(...rects.map(rect => rect.right)))
    const bottom = Math.min(window.innerHeight, Math.max(...rects.map(rect => rect.bottom)))
    return {
      x: left + window.scrollX,
      y: top + window.scrollY,
      width: right - left,
      height: bottom - top
    }
  }

  const round = value => Math.round(value * 100) / 100

  const readLink = link => {
    const logo = findLogo(link)
    if (!logo) return null
    const { element, box, found } = logo
    const { width, height } = element.getBoundingClientRect()
    const { text, rects } = shownTextOf(link)
    return {
      ...found,
      width: round(width),
      height: round(height),
      text,
      clip: unionOf([box, ...rects])
    }
  }

  const isInTopBand = link => link.getBoundingClientRect().top < topBand

  const isUnder = (element, selector) =>
    [...flatPath(flatParent(element))].some(node => node.matches?.(selector))

  const homeLinks = function * () {
    const outsideHeaders = []
    let inHeaders = 0
    for (const node of flatTree(document.documentElement, () => false)) {
      if (!node.matches?.('a[href]')) continue
      if (!isUnder(node, HEADERS)) {
        if (outsideHeaders.length < maxLinksChecked) outsideHeaders.push(node)
      } else if (inHeaders++ >= maxLinksChecked) break
      else if (isHomeLink(node)) yield node
    }
    for (const link of outsideHeaders) {
      if (isHomeLink(link) && isInTopBand(link)) yield link
    }
  }

  for (const link of homeLinks()) {
    if (isUnder(link, 'a[href]')) continue
    const read = readLink(link)
    if (!read) continue
    globalThis[`${candidatesKey}:wordmark`] = {
      link,
      belowLogo: () => {
        const ancestors = new Set(flatPath(link))
        return element => ancestors.has(element) || [...flatPath(element)].includes(link)
      }
    }
    return read
  }
  return null
}

const uncoverWordmark = ({ candidatesKey, clip, grid }) => {
  const { link, belowLogo } = globalThis[`${candidatesKey}:wordmark`]
  if (!link.isConnected) return false
  const isBelowLogo = belowLogo()
  const adopt = (css, roots) => {
    const sheet = new window.CSSStyleSheet()
    sheet.replaceSync(`@layer { ${css} }`)
    for (const target of roots) target.adoptedStyleSheets = [...target.adoptedStyleSheets, sheet]
    return sheet
  }
  const shadowRootsOf = target =>
    [...target.querySelectorAll('*')].flatMap(({ shadowRoot }) =>
      shadowRoot ? [shadowRoot, ...shadowRootsOf(shadowRoot)] : []
    )
  const hitsAt = (target, x, y) =>
    target
      .elementsFromPoint(x, y)
      .filter(element => element.getRootNode() === target)
      .flatMap(element =>
        element.shadowRoot ? [...hitsAt(element.shadowRoot, x, y), element] : [element]
      )
  const forceHitTesting = roots => {
    const sheet = adopt('*, *::before, *::after { pointer-events: auto !important }', roots)
    const inline = roots
      .flatMap(target => [...target.querySelectorAll('[style*="pointer-events"]')])
      .map(element => [element, element.getAttribute('style')])
    for (const [element] of inline) element.style.setProperty('pointer-events', 'auto', 'important')
    return () => {
      for (const [element, style] of inline) element.setAttribute('style', style)
      for (const target of roots) {
        target.adoptedStyleSheets = target.adoptedStyleSheets.filter(other => other !== sheet)
      }
    }
  }
  const covers = new Set()
  const left = clip.x - window.scrollX
  const top = clip.y - window.scrollY
  const stopHitTesting = forceHitTesting([document, ...shadowRootsOf(document)])
  for (let column = 0; column < grid; column++) {
    for (let row = 0; row < grid; row++) {
      const x = left + (clip.width * (column + 0.5)) / grid
      const y = top + (clip.height * (row + 0.5)) / grid
      for (const element of hitsAt(document, x, y)) {
        if (isBelowLogo(element)) break
        covers.add(element)
      }
    }
  }
  stopHitTesting()
  const attribute = `data-${candidatesKey.toLowerCase()}-cover`
  const selector = `[${attribute}], [${attribute}]::backdrop`
  const roots = new Set([...covers].map(element => element.getRootNode()))
  const sheet = adopt(
    `${selector} { opacity: 0 !important; filter: opacity(0) !important; transition: none !important }`,
    roots
  )
  covers.forEach(element => element.setAttribute(attribute, ''))
  const hidden = { opacity: '0', filter: 'opacity(0)' }
  const isImportant = (element, property) =>
    element.style?.getPropertyPriority(property) === 'important'
  const overridden = [...covers].filter(element =>
    Object.keys(hidden).some(property => isImportant(element, property))
  )
  globalThis.wordmarkInlineStyles ??= new Map()
  for (const element of overridden) {
    const inline = globalThis.wordmarkInlineStyles.get(element) ?? {
      style: element.getAttribute('style'),
      holders: 0
    }
    inline.holders++
    globalThis.wordmarkInlineStyles.set(element, inline)
    for (const [property, value] of Object.entries(hidden)) {
      element.style.setProperty(property, value, 'important')
    }
  }
  const cover = { sheet, selector, attribute, covers, roots, overridden }
  globalThis[`${candidatesKey}:wordmarkCover`] = cover
  return true
}

const recoverWordmark = ({ candidatesKey }) => {
  const cover = globalThis[`${candidatesKey}:wordmarkCover`]
  if (!cover) return
  delete globalThis[`${candidatesKey}:wordmarkCover`]
  const { sheet, selector, attribute, covers, roots, overridden } = cover
  sheet.replaceSync(`@layer { ${selector} { transition: none !important } }`)
  for (const element of overridden) {
    const inline = globalThis.wordmarkInlineStyles.get(element)
    if (--inline.holders > 0) continue
    element.setAttribute('style', inline.style)
    globalThis.wordmarkInlineStyles.delete(element)
  }
  document.documentElement.getBoundingClientRect()
  for (const root of roots) {
    root.adoptedStyleSheets = root.adoptedStyleSheets.filter(other => other !== sheet)
  }
  covers.forEach(element => element.removeAttribute(attribute))
}

module.exports = { readWordmark, uncoverWordmark, recoverWordmark }
