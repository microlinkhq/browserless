'use strict'

const debug = require('debug-logfmt')('browserless:goto:remove-consent')

const { getShownPopupSelectors } = require('./adblock')
const findTargets = require('./find-targets')

const BUDGET_MS = 150

function removeConsentElements (findTargets, popupSelectors, budgetMs) {
  const startedAt = window.performance.now()

  const KNOWN_IDS = [
    'axeptio_overlay',
    'borlabscookiebox',
    'ccc',
    'cliSettingsPopup',
    'cmplz-cookiebanner-container',
    'consent_blackbar',
    'cookie-law-info-again',
    'cookie-law-info-bar',
    'cookiefirst-root',
    'cookiescript_injected_wrapper',
    'cybotcookiebotdialog',
    'didomi-host',
    'iubenda-cs-banner',
    'moove_gdpr_cookie_info_bar',
    'moove_gdpr_cookie_modal',
    'onetrust-banner-sdk',
    'onetrust-consent-sdk',
    'onetrust-pc-sdk',
    'qc-cmp2-container',
    'tarteaucitronalertbig',
    'tarteaucitronroot',
    'truste-consent-track',
    'usercentrics-cmp-ui',
    'usercentrics-root'
  ]
  const KNOWN_CLASSES = [
    'cc-window',
    'cky-btn-revisit-wrapper',
    'cky-consent-container',
    'cky-modal',
    'cky-overlay',
    'cli-modal',
    'cmplz-cookiebanner',
    'didomi-popup-container',
    'evidon-banner',
    'fc-consent-root',
    'glue-cookie-notification-bar',
    'osano-cm-dialog',
    'osano-cm-window',
    'pea_cook_wrapper',
    'qc-cmp2-container'
  ]
  const KNOWN = [
    ...KNOWN_IDS.map(id => `[id="${id}" i]`),
    ...KNOWN_CLASSES.map(name => `[class~="${name}" i]`),
    '[id^="sp_message_container_"]'
  ].join(',')
  const NAMED = ['cookie', 'consent', 'gdpr']
    .flatMap(fragment => [`[id*="${fragment}" i]`, `[class*="${fragment}" i]`])
    .join(',')
  const CONSENT_NAME =
    /(?:^|[-_\s])(?:cookies?|consent|gdpr)[-_]?(?:banner|bar|box|consent|dialog|law|message|modal|msg|notice|notification|overlay|popup|prompt|wall|warning)(?=$|[-_\s])/i
  const COOKIE = /cookie/i
  const NOTICE = new RegExp(
    [
      '\\bwe use cookies\\b',
      '\\b(?:this|our) (?:web ?site|site) uses cookies\\b',
      '\\buses cookies (?:to|from|for)\\b',
      '\\bby (?:continuing|using|browsing|clicking)\\b.{0,100}\\byou (?:agree|accept|consent)\\b',
      '\\baccept (?:all )?cookies\\b',
      'nous utilisons des cookies',
      'utilise des cookies',
      'accepte[rz]? (?:les |tous les )?cookies',
      '(?:utilizamos|usamos|utiliza|usa) (?:las |os )?cookies',
      'aceptar? (?:todas )?(?:las )?cookies',
      'aceitar (?:os )?cookies',
      'verwende[nt] cookies',
      'nutzt cookies',
      'cookies akzeptieren',
      'gebruik(?:t|en)? (?:van )?cookies',
      'accepteer (?:alle )?cookies',
      'met cookies werkt',
      'utilizz(?:a|iamo) (?:i )?cookie',
      'accett[ao] (?:tutti i )?cookie',
      'použív(?:a|á|áme|ame) (?:súbory )?cookies'
    ].join('|'),
    'i'
  )
  const ANSWER =
    /^(?:ok(?:ay)?|ok,? got it|got it|i agree|agree|accept(?: all)?(?: cookies)?|allow(?: all)?(?: cookies)?|reject(?: all)?|decline|deny|close|dismiss|accepter|tout accepter|refuser|aceptar(?: todo)?|rechazar|akzeptieren|alle akzeptieren|ablehnen|accetta|rifiuta|accepteer|ja,? ik accepteer cookies|weigeren|prijať(?: všetko| len nevyhnutné)?|súhlasím|souhlasím)$/i
  const CONTROL = 'button,a[href],[role=button],input[type=button],input[type=submit]'
  const STRUCTURAL = 'main,article,h1,[role=main]'
  const NAVIGATION = 'nav,header,[role=navigation],[role=banner]'
  const SKIPPED_TEXT = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT'])
  const MAX_NOTICE_TEXT = 600
  const MAX_VISIBLE_SHARE = 0.25
  const MAX_NAMED_CANDIDATES = 50
  const MAX_COOKIE_TEXTS = 300
  const BUDGET_CHECK_EVERY = 512

  class OutOfBudget extends Error {}
  let steps = 0
  const tick = () => {
    if (++steps % BUDGET_CHECK_EVERY === 0 && window.performance.now() - startedAt > budgetMs) {
      throw new OutOfBudget()
    }
  }

  const removed = { popup: 0, known: 0, named: 0, text: 0 }
  if (!document.body) return removed

  const isContentText = node => !SKIPPED_TEXT.has(node.parentElement?.nodeName)

  const contentText = root => {
    const walker = document.createTreeWalker(root, window.NodeFilter.SHOW_TEXT)
    const texts = []
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      tick()
      if (isContentText(node)) texts.push(node.nodeValue)
    }
    return texts.join(' ').replace(/\s+/g, ' ').trim()
  }

  const shadowRootsOf = root => {
    const roots = []
    for (const el of root.querySelectorAll('*')) {
      tick()
      if (el.shadowRoot) roots.push(el.shadowRoot, ...shadowRootsOf(el.shadowRoot))
    }
    return roots
  }

  const isHidden = el => {
    const { display, visibility, opacity } = window.getComputedStyle(el)
    if (display === 'contents') return false
    return el.getClientRects().length === 0 || visibility === 'hidden' || opacity === '0'
  }

  const isPinned = el => {
    const { position } = window.getComputedStyle(el)
    return position === 'fixed' || position === 'sticky'
  }

  const holdsStructure = el => el.matches(STRUCTURAL) || el.querySelector(STRUCTURAL) !== null

  const hasAnswer = el => {
    if (el.querySelector(CONTROL) !== null) return true
    for (const child of el.querySelectorAll('*')) {
      if (ANSWER.test(child.textContent.trim())) return true
    }
    return false
  }

  const isNotice = el => {
    if (holdsStructure(el) || el.matches(NAVIGATION) || el.querySelector(NAVIGATION) !== null) {
      return false
    }
    const text = contentText(el)
    return text.length <= MAX_NOTICE_TEXT && COOKIE.test(text) && NOTICE.test(text) && hasAnswer(el)
  }

  let pageVisibleText
  const visibleShare = el => {
    pageVisibleText ??= document.body.innerText.length
    return el.innerText.length / pageVisibleText
  }

  const isConsentToolContainer = el =>
    !holdsStructure(el) &&
    (contentText(el).length <= MAX_NOTICE_TEXT ||
      isHidden(el) ||
      visibleShare(el) <= MAX_VISIBLE_SHARE)

  const hasConsentName = el =>
    CONSENT_NAME.test(el.id) || CONSENT_NAME.test(el.getAttribute('class') || '')

  const marked = new Map()
  const mark = (el, reason) => {
    if (!marked.has(el) && el !== document.body && el !== document.documentElement) {
      marked.set(el, reason)
    }
  }

  const hasMarkedAncestor = el => {
    for (let node = el.parentElement; node; node = node.parentElement) {
      if (marked.has(node)) return true
    }
    return false
  }

  const pinnedAncestors = new Map()
  const closestPinned = el => {
    const visited = []
    let found
    for (let node = el; node && node !== document.body; node = node.parentElement) {
      tick()
      if (pinnedAncestors.has(node)) {
        found = pinnedAncestors.get(node)
        break
      }
      visited.push(node)
      if (isPinned(node)) {
        found = node
        break
      }
    }
    for (const node of visited) pinnedAncestors.set(node, found)
    return found
  }

  const cookieTextsOf = root => {
    const walker = document.createTreeWalker(root, window.NodeFilter.SHOW_TEXT)
    const nodes = []
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      tick()
      if (isContentText(node) && COOKIE.test(node.nodeValue)) {
        nodes.push(node)
        if (nodes.length >= MAX_COOKIE_TEXTS) break
      }
    }
    return nodes
  }

  try {
    for (const selector of popupSelectors) {
      let targets = []
      try {
        targets = findTargets(selector)
      } catch {}
      for (const el of targets) {
        if (el.nodeType === 1 && isConsentToolContainer(el)) mark(el, 'popup')
      }
    }

    const roots = [document.body, ...shadowRootsOf(document.body)]

    for (const root of roots) {
      for (const el of root.querySelectorAll(KNOWN)) {
        if (isConsentToolContainer(el)) mark(el, 'known')
      }
    }

    for (const root of roots) {
      let candidates = 0
      for (const el of root.querySelectorAll(NAMED)) {
        tick()
        if (!hasConsentName(el)) continue
        if (++candidates > MAX_NAMED_CANDIDATES) break
        if ((isHidden(el) || isPinned(el)) && isNotice(el)) mark(el, 'named')
      }
    }

    const pinned = new Set()
    for (const root of roots) {
      for (const node of cookieTextsOf(root)) {
        const banner = closestPinned(node.parentElement)
        if (banner) pinned.add(banner)
      }
    }
    for (const banner of pinned) {
      if (isNotice(banner)) mark(banner, 'text')
    }
  } catch (error) {
    if (error instanceof OutOfBudget) return { ...removed, outOfBudget: true }
    throw error
  }

  for (const [el, reason] of marked) {
    if (hasMarkedAncestor(el)) continue
    removed[reason]++
    el.remove()
  }

  return removed
}

const toExpression = (popupSelectors, budgetMs) =>
  `(${removeConsentElements})(${findTargets}, ${JSON.stringify(popupSelectors)}, ${budgetMs})`

const removeConsent = async (page, { budgetMs = BUDGET_MS, popupSelectors } = {}) => {
  popupSelectors ??= await getShownPopupSelectors(page)
  const removed = await page
    .mainFrame()
    .isolatedRealm()
    .evaluate(toExpression(popupSelectors, budgetMs))
  debug(removed)
  return removed
}

module.exports = removeConsent
