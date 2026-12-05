'use strict'

const debug = require('debug-logfmt')('browserless:goto:remove-consent')

const BUDGET_MS = 150

function removeConsentElements (budgetMs) {
  const startedAt = window.performance.now()

  const KNOWN_IDS = new Set([
    'BorlabsCookieBox',
    'axeptio_overlay',
    'cliSettingsPopup',
    'CybotCookiebotDialog',
    'cmplz-cookiebanner-container',
    'consent_blackbar',
    'cookie-law-info-again',
    'cookie-law-info-bar',
    'cookiefirst-root',
    'cookiescript_injected_wrapper',
    'didomi-host',
    'iubenda-cs-banner',
    'moove_gdpr_cookie_info_bar',
    'moove_gdpr_cookie_modal',
    'onetrust-banner-sdk',
    'onetrust-consent-sdk',
    'onetrust-pc-sdk',
    'qc-cmp2-container',
    'tarteaucitronAlertBig',
    'tarteaucitronRoot',
    'truste-consent-track',
    'usercentrics-cmp-ui',
    'usercentrics-root'
  ])
  const KNOWN_CLASSES = [
    'cky-consent-container',
    'cky-modal',
    'cmplz-cookiebanner',
    'didomi-popup-container',
    'evidon-banner',
    'fc-consent-root',
    'glue-cookie-notification-bar',
    'osano-cm-dialog',
    'osano-cm-window',
    'qc-cmp2-container'
  ]
  const KNOWN_ID_PREFIX = 'sp_message_container_'
  const CONSENT_NAME =
    /(?:^|[-_\s])(?:cookies?|consent|gdpr)[-_]?(?:banner|bar|box|consent|dialog|law|message|modal|msg|notice|notification|overlay|popup|prompt|wall|warning)(?=$|[-_\s])/i
  const COOKIE = /cookie/i
  const CONSENT_WORD = /cookie|consent/i
  const NOTICE = new RegExp(
    [
      '\\bwe use cookies\\b',
      '\\b(?:this|our) (?:web ?site|site|app) uses cookies\\b',
      '\\buses cookies (?:to|from|for)\\b',
      '\\bby (?:continuing|using|browsing)\\b[^.!?]{0,100}\\bcookies?\\b',
      '\\bnous utilisons des cookies\\b',
      '\\butilise des cookies\\b',
      '\\b(?:utilizamos|usamos) (?:las |os )?cookies\\b',
      '\\b(?:utiliza|usa) (?:las |os )?cookies\\b',
      '\\bverwende[nt] cookies\\b',
      '\\bnutzt cookies\\b',
      '\\bgebruik(?:t|en) cookies\\b',
      '\\bmet cookies werkt\\b',
      '\\butilizz(?:a|iamo) (?:i )?cookie\\b',
      '\\bpoužív(?:a|á|áme|ame) (?:súbory |soubory )?cookies\\b'
    ].join('|'),
    'i'
  )
  const ANSWER =
    /^(?:ok(?:ay)?|ok,? got it|got it|(?:yes,? )?i agree|agree|i accept|accept(?: all)?(?: cookies)?|accept and close|allow(?: all)?(?: cookies)?|reject(?: all)?|decline|deny|close|dismiss|accepter|tout accepter|j'accepte|refuser|tout refuser|fermer|aceptar(?: todo| todas)?|rechazar(?: todo)?|cerrar|aceitar(?: todos)?|rejeitar|recusar|fechar|akzeptieren|alle akzeptieren|ablehnen|alle ablehnen|schließen|einverstanden|accepteer|accepteren|alles accepteren|ja,? ik accepteer cookies|weigeren|sluiten|akkoord|accetta(?: tutti)?|accetto|rifiuta(?: tutti)?|chiudi|prijať(?: všetko| len nevyhnutné)?|súhlasím|odmietnuť|zavrieť|souhlasím|přijmout(?: vše)?|odmítnout|zavřít)[.!]?$/i
  const LABELLED = 'button,a[href],[role=button],input[type=button],input[type=submit]'
  const STRUCTURE = 'main,article,h1,[role=main]'
  const PAGE = 'main,article,[role=main]'
  const NAVIGATION = 'nav,header,[role=navigation],[role=banner]'
  const FORM_FIELD =
    'input:not([type=checkbox],[type=hidden],[type=button],[type=submit],[type=reset]),select,textarea'
  const SKIPPED_TEXT = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT'])
  const MAX_NOTICE_TEXT = 600
  const MIN_PAGE_TEXT = 200
  const MAX_NAMED_CANDIDATES = 50
  const MAX_COOKIE_TEXTS = 300
  const MAX_ANCESTORS = 64
  const BUDGET_CHECK_EVERY = 32

  class OutOfBudget extends Error {}
  const elapsedMs = () => Math.round(window.performance.now() - startedAt)
  const isOutOfBudget = () => window.performance.now() - startedAt > budgetMs
  let steps = 0
  const tick = () => {
    if (++steps % BUDGET_CHECK_EVERY === 0 && isOutOfBudget()) throw new OutOfBudget()
  }

  const removed = { known: 0, named: 0, text: 0 }
  if (!document.body) return removed

  const isContentText = node => !SKIPPED_TEXT.has(node.parentElement?.nodeName)

  const isKnown = el =>
    KNOWN_IDS.has(el.id) ||
    el.id.startsWith(KNOWN_ID_PREFIX) ||
    KNOWN_CLASSES.some(name => el.classList.contains(name))

  const hasConsentName = el =>
    CONSENT_NAME.test(el.id) || CONSENT_NAME.test(el.getAttribute('class') || '')

  const knownCandidates = []
  const namedCandidates = []
  const cookieTexts = []
  let pageTextLength = 0

  const scan = root => {
    const walker = document.createTreeWalker(
      root,
      window.NodeFilter.SHOW_ELEMENT | window.NodeFilter.SHOW_TEXT
    )
    const shadowRoots = []
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      tick()
      if (node.nodeType === 3) {
        if (!isContentText(node)) continue
        pageTextLength += node.nodeValue.trim().length
        if (cookieTexts.length < MAX_COOKIE_TEXTS && COOKIE.test(node.nodeValue)) {
          cookieTexts.push(node)
        }
        continue
      }
      if (node.shadowRoot) shadowRoots.push(node.shadowRoot)
      if (isKnown(node)) knownCandidates.push(node)
      if (namedCandidates.length < MAX_NAMED_CANDIDATES && hasConsentName(node)) {
        namedCandidates.push(node)
      }
    }
    for (const shadowRoot of shadowRoots) scan(shadowRoot)
  }

  const texts = new Map()
  const textOf = el => {
    if (texts.has(el)) return texts.get(el)
    const walker = document.createTreeWalker(el, window.NodeFilter.SHOW_TEXT)
    const values = []
    let length = 0
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      tick()
      if (!isContentText(node)) continue
      const value = node.nodeValue.trim()
      values.push(value)
      length += value.length
    }
    const text = { values, length, content: values.join(' ').replace(/\s+/g, ' ').trim() }
    texts.set(el, text)
    return text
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

  const holdsStructure = el => el.matches(STRUCTURE) || el.querySelector(STRUCTURE) !== null

  const isAnswer = value => ANSWER.test(value.replace(/\s+/g, ' ').trim())

  const hasAnswer = el => {
    if (textOf(el).values.some(isAnswer)) return true
    for (const control of el.querySelectorAll(LABELLED)) {
      tick()
      const label = control.getAttribute('aria-label') || control.getAttribute('value') || ''
      if (isAnswer(label)) return true
    }
    return false
  }

  const leavesPageText = el => {
    const { length } = textOf(el)
    return pageTextLength - length >= Math.max(MIN_PAGE_TEXT, length)
  }

  const isKnownContainer = el => {
    if (holdsStructure(el)) return false
    const { content } = textOf(el)
    if (!CONSENT_WORD.test(content)) return false
    return content.length <= MAX_NOTICE_TEXT || !isHidden(el)
  }

  const isNotice = el => {
    const { content } = textOf(el)
    if (content.length > MAX_NOTICE_TEXT || !NOTICE.test(content)) return false
    if (el.closest(PAGE) !== null || holdsStructure(el)) return false
    if (el.matches(NAVIGATION) || el.querySelector(NAVIGATION) !== null) return false
    if (el.querySelector(FORM_FIELD) !== null) return false
    return hasAnswer(el) && leavesPageText(el)
  }

  const pinnedAncestors = new Map()
  const closestPinned = el => {
    const visited = []
    let found
    for (
      let node = el, depth = 0;
      node && depth < MAX_ANCESTORS;
      node = node.parentElement, depth++
    ) {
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

  const marked = new Map()
  const mark = (el, reason) => {
    if (!marked.has(el)) marked.set(el, reason)
  }

  const hasMarkedAncestor = el => {
    for (let node = el.parentElement; node; node = node.parentElement) {
      tick()
      if (marked.has(node)) return true
    }
    return false
  }

  try {
    scan(document.body)

    for (const el of knownCandidates) {
      if (isKnownContainer(el)) mark(el, 'known')
    }

    for (const el of namedCandidates) {
      if ((isHidden(el) || isPinned(el)) && isNotice(el)) mark(el, 'named')
    }

    const pinned = new Set()
    for (const node of cookieTexts) {
      const banner = closestPinned(node.parentElement)
      if (banner) pinned.add(banner)
    }
    for (const banner of pinned) {
      if (isNotice(banner)) mark(banner, 'text')
    }

    const outermost = [...marked].filter(([el]) => !hasMarkedAncestor(el))
    if (isOutOfBudget()) throw new OutOfBudget()

    for (const [el, reason] of outermost) {
      removed[reason]++
      el.remove()
    }
  } catch (error) {
    if (!(error instanceof OutOfBudget)) throw error
    return { ...removed, outOfBudget: true, elapsedMs: elapsedMs() }
  }

  return { ...removed, elapsedMs: elapsedMs() }
}

const removeConsent = async (page, { budgetMs = BUDGET_MS } = {}) => {
  const removed = await page
    .mainFrame()
    .isolatedRealm()
    .evaluate(`(${removeConsentElements})(${budgetMs})`)
  debug(removed)
  return removed
}

module.exports = removeConsent
