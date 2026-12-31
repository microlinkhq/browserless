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
  const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'
  const HEADER_LINKS = 'header a[href], nav a[href], [role=banner i] a[href]'
  const MIN_TEXT_PX = 2
  const MAX_TEXT_LENGTH = 200

  const isHomeLink = link => {
    const label = `${link.getAttribute('aria-label') ?? ''} ${link.getAttribute('title') ?? ''}`
    if (HOME_LABEL.test(label)) return true
    if (link.getAttribute('href').trim().startsWith('#')) return false
    try {
      const target = new URL(link.href)
      return (
        target.origin === window.location.origin && !target.hash && HOME_PATH.test(target.pathname)
      )
    } catch {
      return false
    }
  }

  const inViewport = rect =>
    rect.width > 0 &&
    rect.height > 0 &&
    rect.bottom > 0 &&
    rect.right > 0 &&
    rect.top < window.innerHeight &&
    rect.left < window.innerWidth

  const isShown = element =>
    element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
    inViewport(element.getBoundingClientRect())

  const isSvg = element => element.namespaceURI === SVG_NAMESPACE && element.localName === 'svg'
  const isInsideSvg = element => element.namespaceURI === SVG_NAMESPACE && !isSvg(element)
  const isBounded = value =>
    typeof value === 'string' && value.length > 0 && value.length <= maxSourceLength

  const backgroundUrlOf = element => {
    const match = window.getComputedStyle(element).backgroundImage.match(BACKGROUND_URL)
    return match && match[1].replace(CSS_ESCAPE, '$1')
  }

  const sourceOf = element => {
    if (element.localName === 'img') {
      const url = element.currentSrc || element.src
      return isBounded(url) ? { source: 'img', url } : null
    }
    if (isSvg(element)) {
      const svg = element.outerHTML
      return isBounded(svg) ? { source: 'svg', svg } : null
    }
    const url = backgroundUrlOf(element)
    return isBounded(url) ? { source: 'background', url } : null
  }

  const findLogo = link => {
    const walker = document.createTreeWalker(link, window.NodeFilter.SHOW_ELEMENT, {
      acceptNode: node =>
        isInsideSvg(node) ? window.NodeFilter.FILTER_REJECT : window.NodeFilter.FILTER_ACCEPT
    })
    let element = link
    for (let seen = 0; element && seen < maxLogoElements; seen++) {
      const found = isShown(element) && sourceOf(element)
      if (found) return { element, ...found }
      element = walker.nextNode()
    }
    return null
  }

  const isTiny = rect => rect.width < MIN_TEXT_PX || rect.height < MIN_TEXT_PX

  const isClipping = style =>
    style.overflow !== 'visible' || style.clip !== 'auto' || style.clipPath !== 'none'

  const stylesUpTo = (element, link) => {
    const styles = []
    for (let node = element; node && node !== link.parentElement; node = node.parentElement) {
      styles.push([node, window.getComputedStyle(node)])
    }
    return styles
  }

  const isInkless = styles =>
    styles[0][1].webkitTextFillColor === TRANSPARENT &&
    !styles.some(([, style]) => style.backgroundClip.includes('text'))

  const clipBoxesOf = styles =>
    styles
      .filter(([, style]) => style.display !== 'contents' && isClipping(style))
      .map(([node]) => node.getBoundingClientRect())

  const intersect = (rect, box) => {
    const left = Math.max(rect.left, box.left)
    const top = Math.max(rect.top, box.top)
    const right = Math.min(rect.right, box.right)
    const bottom = Math.min(rect.bottom, box.bottom)
    return { left, top, right, bottom, width: right - left, height: bottom - top }
  }

  const boxOf = element =>
    window.getComputedStyle(element).display === 'contents' ? boxOf(element.parentElement) : element

  const shownRectsOf = (node, link) => {
    const parent = node.parentElement
    if (!boxOf(parent).checkVisibility({ checkOpacity: true })) return []
    const styles = stylesUpTo(parent, link)
    if (styles[0][1].visibility !== 'visible' || isInkless(styles)) return []
    const clipBoxes = clipBoxesOf(styles)
    const range = document.createRange()
    range.selectNodeContents(node)
    return [...range.getClientRects()]
      .map(rect => clipBoxes.reduce(intersect, rect))
      .filter(rect => !isTiny(rect) && inViewport(rect))
  }

  const shownTextOf = link => {
    const walker = document.createTreeWalker(link, window.NodeFilter.SHOW_TEXT)
    const words = []
    const rects = []
    let node = walker.nextNode()
    for (let seen = 0; node && seen < maxTextNodes; seen++, node = walker.nextNode()) {
      const text = node.data.trim()
      if (!text || !node.parentElement || node.parentElement.closest('svg')) continue
      const shown = shownRectsOf(node, link)
      if (shown.length === 0) continue
      words.push(text)
      rects.push(...shown)
    }
    return { text: words.join(' ').slice(0, MAX_TEXT_LENGTH), rects }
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
    const { element, ...found } = logo
    const box = element.getBoundingClientRect()
    const { text, rects } = shownTextOf(link)
    return {
      ...found,
      width: round(box.width),
      height: round(box.height),
      text,
      clip: unionOf([box, ...rects])
    }
  }

  const isInTopBand = link => link.getBoundingClientRect().top < topBand

  const homeLinks = function * () {
    const seen = new Set()
    let checked = 0
    for (const link of document.querySelectorAll(HEADER_LINKS)) {
      if (checked++ >= maxLinksChecked) break
      seen.add(link)
      if (isHomeLink(link)) yield link
    }
    for (const link of document.querySelectorAll('a[href]')) {
      if (checked++ >= maxLinksChecked * 2) break
      if (!seen.has(link) && isHomeLink(link) && isInTopBand(link)) yield link
    }
  }

  for (const link of homeLinks()) {
    if (link.parentElement?.closest('a[href]')) continue
    const read = readLink(link)
    if (!read) continue
    globalThis[`${candidatesKey}:wordmark`] = link
    return read
  }
  return null
}

const uncoverWordmark = ({ candidatesKey, clip, grid }) => {
  const link = globalThis[`${candidatesKey}:wordmark`]
  if (!link?.isConnected) return
  const isBelowLogo = element =>
    element === link || link.contains(element) || element.contains(link)
  const adopt = css => {
    const sheet = new window.CSSStyleSheet()
    sheet.replaceSync(`@layer { ${css} }`)
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
    return sheet
  }
  const drop = sheet => {
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(other => other !== sheet)
  }
  const covers = new Set()
  const left = clip.x - window.scrollX
  const top = clip.y - window.scrollY
  const hitTesting = adopt('*, *::before, *::after { pointer-events: auto !important }')
  for (let column = 0; column < grid; column++) {
    for (let row = 0; row < grid; row++) {
      const x = left + (clip.width * (column + 0.5)) / grid
      const y = top + (clip.height * (row + 0.5)) / grid
      for (const element of document.elementsFromPoint(x, y)) {
        if (isBelowLogo(element)) break
        covers.add(element)
      }
    }
  }
  drop(hitTesting)
  const attribute = `data-${candidatesKey.toLowerCase()}-cover`
  const selector = `[${attribute}], [${attribute}]::backdrop`
  const sheet = adopt(
    `${selector} { opacity: 0 !important; filter: opacity(0) !important; transition: none !important }`
  )
  covers.forEach(element => element.setAttribute(attribute, ''))
  globalThis[`${candidatesKey}:wordmarkCover`] = { sheet, selector, attribute, covers }
}

const recoverWordmark = ({ candidatesKey }) => {
  const cover = globalThis[`${candidatesKey}:wordmarkCover`]
  if (!cover) return
  delete globalThis[`${candidatesKey}:wordmarkCover`]
  const { sheet, selector, attribute, covers } = cover
  sheet.replaceSync(`@layer { ${selector} { transition: none !important } }`)
  document.documentElement.getBoundingClientRect()
  document.adoptedStyleSheets = document.adoptedStyleSheets.filter(other => other !== sheet)
  covers.forEach(element => element.removeAttribute(attribute))
}

module.exports = { readWordmark, uncoverWordmark, recoverWordmark }
