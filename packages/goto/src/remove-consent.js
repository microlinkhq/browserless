'use strict'

const debug = require('debug-logfmt')('browserless:goto:remove-consent')

const { getDetectedPopupSelectors } = require('./adblock')
const findTargets = require('./find-targets')

function removeConsentElements (findTargets, popupSelectors) {
  const NAME_FRAGMENTS = [
    'cookie',
    'consent',
    'gdpr',
    'onetrust',
    'cky-',
    'qc-cmp',
    'didomi',
    'usercentrics',
    'osano',
    'iubenda',
    'borlabs'
  ]
  const NAMED = NAME_FRAGMENTS.flatMap(fragment => [
    `[id*="${fragment}" i]`,
    `[class*="${fragment}" i]`
  ]).join(',')
  const CONSENT_NAME =
    /consent|gdpr|onetrust|cookiebot|qc-cmp|didomi|usercentrics|osano-cm|iubenda-cs|borlabscookie|(?:^|[^a-z])cky-|cookie[-_]?(?:banner|bar|box|law|notice|notif|popup|modal|message|msg|dialog|overlay|wall|alert|warning|disclaimer|accept|consent|preferences|settings)/i
  const CONSENT_TEXT = /cookie|consent|gdpr|rgpd/i
  const CONSENT_SENTENCE =
    /\b(?:use|uses|using|accept|agree|consent|privacy|policy)\b|utilis|usamos|utiliza|verwend|nutzt|akzept|gebruik|používa|accett|cookie[- ]?(?:policy|settings)/i
  const PROTECTED = 'html,body,main,article,[role=main]'
  const NON_CONTENT = 'script,style,link,meta,template,noscript'
  const NAVIGATION = 'nav,header,[role=navigation],[role=banner]'
  const IGNORED_TEXT_PARENTS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT'])
  const MAX_PAGE_TEXT_SHARE = 0.5
  const MAX_UNNAMED_BANNER_TEXT = 600

  const removed = { popup: 0, named: 0, text: 0 }
  if (!document.body) return removed

  const isContentText = node => !IGNORED_TEXT_PARENTS.has(node.parentElement?.nodeName)

  const textLength = root => {
    const walker = document.createTreeWalker(root, window.NodeFilter.SHOW_TEXT)
    let length = 0
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (isContentText(node)) length += node.nodeValue.trim().length
    }
    return length
  }

  const walkPageText = () => {
    const walker = document.createTreeWalker(document.body, window.NodeFilter.SHOW_TEXT)
    const consentTexts = []
    let length = 0
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!isContentText(node)) continue
      length += node.nodeValue.trim().length
      if (CONSENT_TEXT.test(node.nodeValue)) consentTexts.push(node)
    }
    return { length, consentTexts }
  }

  const page = walkPageText()

  const isProtected = el => el.matches(PROTECTED) || el.querySelector(PROTECTED) !== null

  const holdsPageText = el => textLength(el) > page.length * MAX_PAGE_TEXT_SHARE

  const isHidden = el => {
    const { display, visibility, opacity } = window.getComputedStyle(el)
    if (display === 'contents') return false
    return el.getClientRects().length === 0 || visibility === 'hidden' || opacity === '0'
  }

  const positionOf = el => window.getComputedStyle(el).position

  const isOverlay = el => {
    const position = positionOf(el)
    if (position === 'fixed' || position === 'sticky' || position === 'absolute') return true
    for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
      const ancestorPosition = positionOf(node)
      if (ancestorPosition === 'fixed' || ancestorPosition === 'sticky') return !holdsPageText(node)
    }
    return false
  }

  const fixedAncestors = new Map()
  const closestFixed = el => {
    const visited = []
    let found
    for (let node = el; node && node !== document.body; node = node.parentElement) {
      if (fixedAncestors.has(node)) {
        found = fixedAncestors.get(node)
        break
      }
      visited.push(node)
      if (positionOf(node) === 'fixed') {
        found = node
        break
      }
    }
    for (const node of visited) fixedAncestors.set(node, found)
    return found
  }

  const isUnnamedBanner = el =>
    !el.matches(NAVIGATION) &&
    el.querySelector(NAVIGATION) === null &&
    textLength(el) <= MAX_UNNAMED_BANNER_TEXT &&
    CONSENT_SENTENCE.test(el.textContent)

  const marked = new Map()

  const mark = (el, reason) => {
    if (marked.has(el) || el.nodeType !== 1 || isProtected(el)) return
    marked.set(el, reason)
  }

  const hasMarkedAncestor = el => {
    for (let node = el.parentElement; node; node = node.parentElement) {
      if (marked.has(node)) return true
    }
    return false
  }

  for (const selector of popupSelectors) {
    for (const el of findTargets(selector)) mark(el, 'popup')
  }

  for (const el of document.body.querySelectorAll(NAMED)) {
    if (el.matches(NON_CONTENT) || hasMarkedAncestor(el)) continue
    if (!CONSENT_NAME.test(`${el.id} ${el.getAttribute('class') || ''}`)) continue
    if (isHidden(el)) mark(el, 'named')
    else if (isOverlay(el) && !holdsPageText(el)) mark(el, 'named')
  }

  const banners = new Set()
  for (const node of page.consentTexts) {
    const banner = closestFixed(node.parentElement)
    if (banner) banners.add(banner)
  }
  for (const banner of banners) {
    if (hasMarkedAncestor(banner) || !isUnnamedBanner(banner) || holdsPageText(banner)) continue
    mark(banner, 'text')
  }

  for (const [el, reason] of marked) {
    if (hasMarkedAncestor(el)) continue
    removed[reason]++
    el.remove()
  }

  return removed
}

const toExpression = popupSelectors =>
  `(${removeConsentElements})(${findTargets}, ${JSON.stringify(popupSelectors)})`

const removeConsent = async page => {
  const popupSelectors = await getDetectedPopupSelectors(page)
  const removed = await page.mainFrame().isolatedRealm().evaluate(toExpression(popupSelectors))
  debug(removed)
  return removed
}

module.exports = removeConsent
