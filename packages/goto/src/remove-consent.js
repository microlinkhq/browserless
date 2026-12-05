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
  const NOT_A_SITE_USE = '(?!\\s+instead\\b)'
  const escapeRegExp = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const SITE_NAMES = window.location.hostname
    .split('.')
    .filter(label => label.length >= 3 && label !== 'www' && !/^\d+$/.test(label))
    .map(escapeRegExp)
  const SITE = [...SITE_NAMES, '[a-z0-9-]+(?:\\.[a-z0-9-]+)*\\.[a-z]{2,}'].join('|')
  const NOTICE = new RegExp(
    [
      `\\bwe (?:use|are using) cookies\\b${NOT_A_SITE_USE}`,
      `\\b(?:this|our) (?:web ?site|site|app|page) uses cookies\\b${NOT_A_SITE_USE}`,
      '\\bby (?:continuing|using|browsing)\\b[^.!?]{0,100}\\bcookies?\\b',
      '\\bnous utilisons des cookies\\b',
      '\\b(?:ce|notre) site(?: web| internet)? utilise des cookies\\b',
      '\\b(?:utilizamos|usamos) (?:las |os )?cookies\\b',
      '\\b(?:este|nuestro) sitio(?: web)? (?:utiliza|usa) (?:las )?cookies\\b',
      '\\b(?:este|o nosso|nosso) site (?:utiliza|usa) (?:os )?cookies\\b',
      '\\bwir (?:verwenden|nutzen|setzen) cookies\\b',
      '\\b(?:diese|unsere) (?:web ?site|webseite|seite) (?:verwendet|nutzt) cookies\\b',
      '\\b(?:wij|we) gebruiken cookies\\b',
      '\\b(?:deze|onze) (?:web ?site|site) gebruikt cookies\\b',
      '\\bmet cookies werkt (?:deze|onze) (?:web ?site|site)\\b',
      '\\b(?:utilizziamo|usiamo) (?:i )?cookie\\b',
      '\\b(?:questo|il nostro) sito(?: web)? (?:utilizza|usa) (?:i )?cookie\\b',
      '\\bpoužívame (?:súbory )?cookies\\b',
      '\\b(?:táto|naša) (?:webová )?stránka používa (?:súbory )?cookies\\b',
      '\\bpoužíváme (?:soubory )?cookies\\b',
      '\\b(?:tento|náš) web používá (?:soubory )?cookies\\b',
      `\\b(?:${SITE}) (?:uses|utilise des|utiliza|usa|verwendet|nutzt|gebruikt|utilizza|používa|používá) (?:las |os |i |súbory |soubory )?cookies?\\b${NOT_A_SITE_USE}`
    ].join('|'),
    'i'
  )
  const ANSWER =
    /^(?:ok(?:ay)?|ok,? got it|got it|(?:yes,? )?i agree|agree|i accept|accept(?: all)?(?: cookies)?|accept and close|allow(?: all)?(?: cookies)?|reject(?: all)?|decline|deny|close|dismiss|accepter|tout accepter|j'accepte|refuser|tout refuser|fermer|aceptar(?: todo| todas)?|rechazar(?: todo)?|cerrar|aceitar(?: todos)?|rejeitar|recusar|fechar|akzeptieren|alle akzeptieren|ablehnen|alle ablehnen|schließen|einverstanden|accepteer|accepteren|alles accepteren|ja,? ik accepteer cookies|weigeren|sluiten|akkoord|accetta(?: tutti)?|accetto|rifiuta(?: tutti)?|chiudi|prijať(?: všetko| len nevyhnutné)?|súhlasím|odmietnuť|zavrieť|souhlasím|přijmout(?: vše)?|odmítnout|zavřít)[.!]?$/i
  const SENTENCE_END = /(?<=[.!?…])\s+/
  const QUESTION = /\?/
  const LABELLED = 'button,a[href],[role=button],input[type=button],input[type=submit]'
  const STRUCTURE = 'main,article,h1,[role=main]'
  const PAGE = 'main,article,[role=main]'
  const NAVIGATION = 'nav,header,[role=navigation],[role=banner]'
  const FORM_FIELD =
    'input:not([type=checkbox],[type=hidden],[type=button],[type=submit],[type=reset]),select,textarea'
  const SKIPPED_TEXT = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT'])
  const MAX_NOTICE_TEXT = 600
  const MAX_EXTRA_TEXT = 100
  const MIN_PAGE_TEXT = 200
  const MAX_KNOWN_CANDIDATES = 50
  const MAX_NAMED_CANDIDATES = 50
  const MAX_COOKIE_TEXTS = 300
  const MAX_PINNED_DEPTH = 64
  const MAX_PAGE_DEPTH = 256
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

  const parentOf = node => node.parentElement ?? node.parentNode?.host ?? null

  const isContentText = node => !SKIPPED_TEXT.has(node.parentElement?.nodeName)

  const visibility = new Map()
  const isVisibleText = node => {
    const parent = parentOf(node)
    if (!parent) return false
    if (!visibility.has(parent)) {
      visibility.set(
        parent,
        parent.checkVisibility({ visibilityProperty: true, opacityProperty: true })
      )
    }
    return visibility.get(parent)
  }

  const isKnown = el =>
    KNOWN_IDS.has(el.id) ||
    el.id.startsWith(KNOWN_ID_PREFIX) ||
    KNOWN_CLASSES.some(name => el.classList.contains(name))

  const hasConsentName = el =>
    CONSENT_NAME.test(el.id) || CONSENT_NAME.test(el.getAttribute('class') || '')

  const knownCandidates = []
  const namedCandidates = []
  const cookieTexts = []
  let pageVisibleText = 0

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
        if (isVisibleText(node)) pageVisibleText += node.nodeValue.trim().length
        if (cookieTexts.length < MAX_COOKIE_TEXTS && COOKIE.test(node.nodeValue)) {
          cookieTexts.push(node)
        }
        continue
      }
      if (node.shadowRoot) shadowRoots.push(node.shadowRoot)
      if (knownCandidates.length < MAX_KNOWN_CANDIDATES && isKnown(node)) knownCandidates.push(node)
      if (namedCandidates.length < MAX_NAMED_CANDIDATES && hasConsentName(node)) {
        namedCandidates.push(node)
      }
    }
    for (const shadowRoot of shadowRoots) scan(shadowRoot)
  }

  const isAnswer = value => ANSWER.test(value.replace(/\s+/g, ' ').trim())

  const isAnswerControl = el =>
    el.matches(LABELLED) &&
    isAnswer(el.getAttribute('aria-label') || el.getAttribute('value') || '')

  const inspections = new Map()
  const inspect = el => {
    if (inspections.has(el)) return inspections.get(el)
    const info = {
      values: [],
      extra: [],
      length: 0,
      visibleLength: 0,
      structure: el.matches(STRUCTURE),
      navigation: el.matches(NAVIGATION),
      formField: false,
      answer: false
    }
    const walker = document.createTreeWalker(
      el,
      window.NodeFilter.SHOW_ELEMENT | window.NodeFilter.SHOW_TEXT
    )
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      tick()
      if (node.nodeType === 1) {
        if (node.matches(STRUCTURE)) info.structure = true
        if (node.matches(NAVIGATION)) info.navigation = true
        if (node.matches(FORM_FIELD)) info.formField = true
        if (isAnswerControl(node)) info.answer = true
        continue
      }
      if (!isContentText(node)) continue
      const value = node.nodeValue.replace(/\s+/g, ' ').trim()
      if (!value) continue
      info.values.push(value)
      info.length += value.length
      if (isVisibleText(node)) info.visibleLength += value.length
      if (isAnswer(value)) info.answer = true
      else info.extra.push(value)
    }
    info.content = info.values.join(' ')
    inspections.set(el, info)
    return info
  }

  const extraTextOf = ({ extra }) =>
    extra
      .flatMap(value => value.split(SENTENCE_END))
      .filter(sentence => !COOKIE.test(sentence))
      .join(' ')

  const isHidden = el => {
    const { display, visibility, opacity } = window.getComputedStyle(el)
    if (display === 'contents') return false
    return el.getClientRects().length === 0 || visibility === 'hidden' || opacity === '0'
  }

  const isPinned = el => {
    const { position } = window.getComputedStyle(el)
    return position === 'fixed' || position === 'sticky'
  }

  const isInPage = el => {
    let node = parentOf(el)
    for (let depth = 0; node; node = parentOf(node), depth++) {
      if (depth === MAX_PAGE_DEPTH || node.matches(PAGE)) return true
    }
    return false
  }

  const leavesPageText = ({ length, visibleLength }) =>
    pageVisibleText - visibleLength >= Math.max(MIN_PAGE_TEXT, length)

  const isKnownContainer = el => {
    const { structure, content } = inspect(el)
    return !structure && CONSENT_WORD.test(content)
  }

  const isNotice = el => {
    const info = inspect(el)
    if (info.content.length > MAX_NOTICE_TEXT || !NOTICE.test(info.content)) return false
    if (info.structure || info.navigation || info.formField || !info.answer) return false
    const extra = extraTextOf(info)
    if (extra.length > MAX_EXTRA_TEXT || QUESTION.test(extra)) return false
    return !isInPage(el) && leavesPageText(info)
  }

  const pinnedAncestors = new Map()
  const closestPinned = el => {
    const visited = []
    let found
    let node = el
    for (let depth = 0; node && depth < MAX_PINNED_DEPTH; node = parentOf(node), depth++) {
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
      const banner = closestPinned(parentOf(node))
      if (banner) pinned.add(banner)
    }
    for (const banner of pinned) {
      if (isNotice(banner)) mark(banner, 'text')
    }

    if (isOutOfBudget()) throw new OutOfBudget()
  } catch (error) {
    if (!(error instanceof OutOfBudget)) throw error
    return { ...removed, outOfBudget: true, elapsedMs: elapsedMs() }
  }

  const removals = [...marked].map(([el, reason]) => ({ el, reason, parent: el.parentNode }))
  for (const { el } of removals) el.remove()
  for (const { reason, parent } of removals) {
    if (parent.isConnected) removed[reason]++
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
