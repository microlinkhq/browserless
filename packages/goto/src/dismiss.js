'use strict'

const { isFrameGone } = require('@browserless/errors')
const debug = require('debug-logfmt')('browserless:goto:dismiss')

/**
 * Runs inside the `WORLD_NAME` isolated world: it shares the DOM with the page
 * but none of its JavaScript globals, so the page cannot observe its state or
 * its DOM queries.
 */
const dismissOverlays = () => {
  if (Object.prototype.hasOwnProperty.call(window, '__browserlessDismiss')) {
    window.__browserlessDismiss.rescan()
    return window.__browserlessDismiss.clicked
  }
  const state = (window.__browserlessDismiss = { clicked: 0 })

  /* Capture the builtins up front and `.call` them: HTMLFormElement named
     access lets a page shadow these on a `<form>` dialog or button (e.g.
     `<button name="querySelectorAll">`), and reading them off the element would
     throw. The isolated world's prototypes are out of the page's reach. */
  const {
    getBoundingClientRect,
    getClientRects,
    querySelector,
    querySelectorAll,
    getAttribute,
    closest
  } = window.Element.prototype
  const { click } = window.HTMLElement.prototype
  const parentElement = Object.getOwnPropertyDescriptor(window.Node.prototype, 'parentElement').get
  const nodeData = Object.getOwnPropertyDescriptor(window.CharacterData.prototype, 'data').get
  const { createTreeWalker } = window.Document.prototype
  const { nextNode } = window.TreeWalker.prototype
  const innerText = Object.getOwnPropertyDescriptor(window.HTMLElement.prototype, 'innerText').get
  /* non-HTML elements (SVG, MathML) have no innerText, so they read as empty
     text, as `element.innerText` always did */
  const readText = el => (el instanceof window.HTMLElement ? innerText.call(el) : '')

  const MAX_CLICKS = 3
  const WATCH_MS = 15000
  const ACK_TEXT = /^(ok(ay)?|got it|i understand|understood|dismiss|close|continue|x|×|✕)$/
  const CLOSE_LABEL = /^(close|dismiss)( \S+){0,3}$/
  /* reject-style buttons across the languages browserless screenshots most:
     a match means a reject/opt-out choice exists, so dismiss steps aside and
     lets autoconsent make it. Enumerated (not stemmed) to stay precise; a
     false positive only makes dismiss a no-op, never a wrong click. */
  const REJECT_WORDS = [
    'reject( all)?( cookies)?',
    'decline( all)?( cookies)?',
    'deny( all)?( cookies)?',
    'refuse( all)?( cookies)?',
    'disagree',
    'continue without accepting',
    'necessary only',
    'only necessary( cookies)?',
    'essential only',
    'only essential( cookies)?',
    '(alle |auswahl )?ablehnen',
    'nur (notwendige|erforderliche|essenzielle)( cookies)?',
    'refuser( tout)?',
    'tout refuser',
    'continuer sans accepter',
    'rechazar( todo| todas)?',
    's[oó]lo( las)? necesarias',
    'rifiuta( tutto| tutti)?',
    'continua senza accettare',
    'solo( i)? necessari',
    'rejeitar( tudo)?',
    'recusar( tudo)?',
    'apenas( os)? (essenciais|necess[aá]rios)',
    '(alles )?weigeren',
    'alleen (noodzakelijke|essenti[eë]le)( cookies)?',
    'odrzu[cć]( wszystko| wszystkie)?',
    'tylko niezb[eę]dne'
  ]
  const REJECT_TEXT = new RegExp(`^(${REJECT_WORDS.join('|')})$`)
  const CONSENT_TEXT =
    /\b(cookies?|consent|gdpr|ccpa|privacy|data protection|personali[sz]ed? ads|tracking technolog)/i
  /* notification/push opt-in prompts render as bare overlays with no dialog
     role, so they are recognised by the prompt's own copy plus an explicit
     dismissive control; an affirmative control is never part of the vocabulary */
  const NOTIFICATION_TEXT =
    /(notification|notificaci|notificaç|benachrichtigung|notifich|meldingen|powiadomie|push[- ]?(nachricht|mitteilung|meldung))/i
  const NOTIFICATION_DISMISS_WORDS = [
    'no',
    'no,? thanks',
    'no,? thank you',
    'not now',
    'not right now',
    'maybe later',
    'later',
    'don.?t allow',
    'block',
    'deny',
    'never',
    'no permitir',
    'ahora no',
    'm[aá]s tarde',
    'quiz[aá]s m[aá]s tarde',
    'no,? gracias',
    'bloquear',
    'nein,? danke',
    'nicht jetzt',
    'nicht zulassen',
    'sp[aä]ter',
    'vielleicht sp[aä]ter',
    'blockieren',
    'ablehnen',
    'non,? merci',
    'pas maintenant',
    'plus tard',
    'peut-[eê]tre plus tard',
    'bloquer',
    'refuser',
    'no,? grazie',
    'non ora',
    'pi[uù] tardi',
    'forse pi[uù] tardi',
    'blocca',
    'n[aã]o,? obrigad[oa]',
    'agora n[aã]o',
    'mais tarde',
    'nee,? bedankt',
    'niet nu',
    'blokkeren',
    'nie,? dzi[eę]kuj[eę]',
    'nie teraz',
    'p[oó][zź]niej',
    'zablokuj',
    /* close affordances */
    'x',
    '×',
    '✕',
    '✖',
    'close',
    'cerrar',
    'schlie[sß]+en',
    'fermer',
    'chiudi',
    'sluiten',
    'fechar',
    'zamknij'
  ]
  const NOTIFICATION_DISMISS_TEXT = new RegExp(`^(${NOTIFICATION_DISMISS_WORDS.join('|')})$`)
  /* an opt-in prompt offers the opt-in: without an affirmative control the
     overlay is something else that happens to mention notifications, such as a
     notifications menu or a news card */
  const NOTIFICATION_ALLOW_WORDS = [
    'allow',
    'allow notifications',
    'yes',
    'ok(ay)?',
    'enable',
    'turn on',
    'subscribe',
    'permitir',
    'activar',
    'suscr[ií]b(ete|irme)',
    's[ií]',
    'erlauben',
    'zulassen',
    'aktivieren',
    'ja',
    'autoriser',
    'activer',
    'oui',
    'consenti(re)?',
    'attiva',
    's[ìi]',
    'ativar',
    'sim',
    'toestaan',
    'inschakelen',
    'zezw[oó]l',
    'w[lł][aą]cz',
    'tak'
  ]
  const NOTIFICATION_ALLOW_TEXT = new RegExp(`^(${NOTIFICATION_ALLOW_WORDS.join('|')})$`)
  const PROMPT_LABEL_MAX = 32
  const PROMPT_CANDIDATES_MAX = 256
  const PROMPT_TEXT_MAX = 400
  const PROMPT_VIEWPORT_RATIO_MAX = 0.4
  const PROMPT_DEPTH_MAX = 6

  const normalize = text =>
    (text || '')
      .replace(/\s+/g, ' ')
      .replace(/[!.]+$/, '')
      .trim()
      .toLowerCase()

  const isVisible = el => {
    if (!getClientRects.call(el).length) return false
    const style = window.getComputedStyle(el)
    return style.visibility !== 'hidden' && style.display !== 'none' && style.opacity !== '0'
  }

  const seen = new WeakSet()

  let promptsExhausted = false

  const dismiss = dialog => {
    if (CONSENT_TEXT.test(readText(dialog))) return false
    const hasFields = !!querySelector.call(dialog, 'input, select, textarea')
    const buttons = querySelectorAll.call(dialog, 'button, [role="button"], input[type="button"]')

    const candidates = []
    for (const button of buttons) {
      if (!isVisible(button) || button.disabled) continue
      const text = normalize(readText(button) || button.value)
      const label = normalize(getAttribute.call(button, 'aria-label'))
      if (REJECT_TEXT.test(text) || REJECT_TEXT.test(label)) return false
      const isClose = CLOSE_LABEL.test(label) && !closest.call(button, 'form')
      const isAcknowledge = !hasFields && ACK_TEXT.test(text)
      if (isAcknowledge || isClose) candidates.push(button)
    }
    /* a click only counts once it succeeds: a non-HTML candidate (an SVG close
       icon) cannot be clicked, so the next candidate gets its turn */
    for (const candidate of candidates) {
      try {
        click.call(candidate)
      } catch {
        continue
      }
      seen.add(dialog)
      state.clicked++
      return true
    }
    return false
  }

  const isPositioned = element => {
    const { position } = window.getComputedStyle(element)
    return position === 'fixed' || position === 'absolute' || position === 'sticky'
  }

  /* the first positioned ancestor is often an action row rather than the
     overlay, so every positioned ancestor is tried until one reads as a prompt */
  const promptOf = control => {
    let element = control
    for (let depth = 0; depth < PROMPT_DEPTH_MAX; depth++) {
      const parent = parentElement.call(element)
      if (!parent || parent === document.body) return undefined
      element = parent
      if (seen.has(element)) return undefined
      if (isPositioned(element) && isPrompt(element)) return element
    }
    return undefined
  }

  /* an opt-in choice is what separates a prompt from copy about notifications,
     so the affirmative has to be a control too: static "Allow" text would
     otherwise qualify the container and expose its dismissive control */
  const hasAllowControl = container => {
    const walker = createTreeWalker.call(document, container, window.NodeFilter.SHOW_TEXT)
    for (let node = nextNode.call(walker); node; node = nextNode.call(walker)) {
      const data = nodeData.call(node)
      if (!data || data.length > PROMPT_LABEL_MAX) continue
      if (!NOTIFICATION_ALLOW_TEXT.test(normalize(data))) continue
      const element = parentElement.call(node)
      if (element && isControl(element)) return true
    }
    for (const labelled of querySelectorAll.call(container, '[aria-label]')) {
      if (
        NOTIFICATION_ALLOW_TEXT.test(normalize(getAttribute.call(labelled, 'aria-label'))) &&
        isControl(labelled)
      ) {
        return true
      }
    }
    return false
  }

  const isPrompt = container => {
    if (!isVisible(container)) return false
    if (querySelector.call(container, 'input, select, textarea')) return false
    const { width, height } = getBoundingClientRect.call(container)
    /* a container still waiting for layout measures 0x0, which would read as
       comfortably below the viewport ratio */
    if (width <= 0 || height <= 0) return false
    const viewport = window.innerWidth * window.innerHeight
    if (width * height > viewport * PROMPT_VIEWPORT_RATIO_MAX) return false
    const text = normalize(readText(container))
    if (text.length > PROMPT_TEXT_MAX) return false
    if (!NOTIFICATION_TEXT.test(text) || CONSENT_TEXT.test(text)) return false
    return hasAllowControl(container)
  }

  const CONTROL_SELECTOR = 'button, [role="button"], input[type="button"]'

  const isControl = element =>
    !!closest.call(element, CONTROL_SELECTOR) ||
    window.getComputedStyle(element).cursor === 'pointer'

  /* the label can sit on an icon inside the control (an `aria-label` on an
     SVG), and clicking a non-HTML element throws, so the click goes to the
     control that owns it */
  const dismissPrompt = matched => {
    if (!isControl(matched)) return false
    const control = closest.call(matched, CONTROL_SELECTOR) || matched
    if (!isVisible(control) || closest.call(control, 'a[href]')) return false
    const { width, height } = getBoundingClientRect.call(control)
    if (width <= 0 || height <= 0) return false
    const prompt = promptOf(control)
    if (!prompt) return false
    try {
      click.call(control)
    } catch {
      return false
    }
    seen.add(prompt)
    state.clicked++
    return true
  }

  /* text nodes are walked instead of elements, and anything longer than a
     control label is skipped before it reaches a regexp, so the pass stays
     flat on a large DOM */
  const scanPrompts = () => {
    if (promptsExhausted || !document.body) return
    let candidates = 0
    /* a page can hold thousands of nodes reading "no": each one costs a style
       lookup, and the observer would pay it again every 150ms, so a document
       that blows the budget loses the pass instead of the page losing seconds */
    const overBudget = () => {
      if (++candidates <= PROMPT_CANDIDATES_MAX) return false
      promptsExhausted = true
      return true
    }
    const walker = createTreeWalker.call(document, document.body, window.NodeFilter.SHOW_TEXT)
    for (let node = nextNode.call(walker); node; node = nextNode.call(walker)) {
      try {
        const data = nodeData.call(node)
        if (!data || data.length > PROMPT_LABEL_MAX) continue
        if (!NOTIFICATION_DISMISS_TEXT.test(normalize(data))) continue
        if (overBudget()) return
        const control = parentElement.call(node)
        if (control) dismissPrompt(control)
      } catch {}
      if (state.clicked >= MAX_CLICKS) return
    }
    for (const labelled of querySelectorAll.call(document.body, '[aria-label]')) {
      try {
        if (!NOTIFICATION_DISMISS_TEXT.test(normalize(getAttribute.call(labelled, 'aria-label')))) {
          continue
        }
        if (overBudget()) return
        dismissPrompt(labelled)
      } catch {}
      if (state.clicked >= MAX_CLICKS) return
    }
  }

  const scan = () => {
    if (state.clicked >= MAX_CLICKS) return
    const dialogs = document.querySelectorAll(
      'dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]'
    )
    for (const dialog of dialogs) {
      try {
        if (seen.has(dialog) || !isVisible(dialog)) continue
        dismiss(dialog)
      } catch {}
      if (state.clicked >= MAX_CLICKS) return
    }
    scanPrompts()
  }
  state.rescan = scan

  let timer
  const schedule = () => {
    clearTimeout(timer)
    timer = setTimeout(scan, 150)
  }

  const observer = new window.MutationObserver(schedule)

  const start = () => {
    scan()
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['role', 'aria-modal', 'open', 'style', 'class']
    })
    setTimeout(() => {
      observer.disconnect()
      clearTimeout(timer)
    }, WATCH_MS)
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start)
  } else {
    start()
  }

  return state.clicked
}

const WORLD_NAME = 'browserless_dismiss'

const source = `(${dismissOverlays})()`

const TARGET_NAVIGATED = /navigated or closed/

const isStaleContext = error => isFrameGone(error) || TARGET_NAVIGATED.test(error.message)

const MAX_ATTEMPTS = 3

const pagesWithSetup = new WeakSet()

const evaluationError = ({ exception, text }) => new Error(exception?.description ?? text)

const evaluateInWorld = async page => {
  const client = page._client()
  const { executionContextId } = await client.send('Page.createIsolatedWorld', {
    frameId: page.mainFrame()._id,
    worldName: WORLD_NAME
  })
  return client.send('Runtime.evaluate', {
    expression: source,
    contextId: executionContextId,
    returnByValue: true
  })
}

/* A navigation between both CDP calls destroys the world, so it is resolved
   again on the new document. */
const evaluateWithRetry = async page => {
  for (let attempt = 1; ; attempt++) {
    try {
      return await evaluateInWorld(page)
    } catch (error) {
      if (attempt === MAX_ATTEMPTS || !isStaleContext(error)) throw error
    }
  }
}

/* Runs for documents where the DOMContentLoaded dismissal did not fire;
   `Page.createIsolatedWorld` returns the same named world either way, so the
   idempotency guard is shared with `setup`. The DOMContentLoaded dismissal is
   asynchronous: a navigation resolving at DOMContentLoaded can return before
   it clicks, so callers that need it settled await `run` afterwards. */
const run = async page => {
  const { result, exceptionDetails } = await evaluateWithRetry(page)
  if (exceptionDetails) throw evaluationError(exceptionDetails)
  const clicked = result.value
  if (clicked > 0) debug('clicked', { clicked })
  return clicked
}

/* `domcontentloaded` only fires for the main frame, and Puppeteer re-binds it
   when a prerender activation swaps the page to a new CDP session, so child
   frames never get a dismiss world and later navigations keep dismissing. */
const setup = async page => {
  if (pagesWithSetup.has(page)) return
  pagesWithSetup.add(page)
  page.on('domcontentloaded', () =>
    run(page).catch(error => debug('error', { message: error.message }))
  )
}

module.exports = { setup, run, dismissOverlays, WORLD_NAME }
