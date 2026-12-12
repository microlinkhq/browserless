'use strict'

const renderDeferred = ({ documentKey }) => {
  const MAX_DEFERRED_SECTIONS = 500
  const RENDERED_CONTAINMENT = ['layout', 'style', 'paint']
  const SELF_CONTAINED = new Set(['strict', 'content'])

  const renderedContainment = contain => {
    if (SELF_CONTAINED.has(contain)) return contain
    const tokens = new Set(contain === 'none' ? [] : contain.split(' '))
    RENDERED_CONTAINMENT.forEach(token => tokens.add(token))
    return [...tokens].join(' ')
  }

  const isDeferred = element => window.getComputedStyle(element).contentVisibility === 'auto'

  const ownSelectorOf = element => {
    if (element.id) return `#${window.CSS.escape(element.id)}`
    const tag = element.localName
    if (element.classList.length) { return tag + [...element.classList].map(name => `.${window.CSS.escape(name)}`).join('') }
    const inline = element.getAttribute('style')
    return inline ? `${tag}[style="${window.CSS.escape(inline)}"]` : null
  }

  const selectorOf = element => {
    const own = ownSelectorOf(element)
    return own && [...document.querySelectorAll(own)].every(isDeferred) ? own : null
  }

  const rules = new Map()
  for (const element of document.body?.querySelectorAll('*') ?? []) {
    if (!isDeferred(element) || !element.checkVisibility()) continue
    const selector = selectorOf(element)
    if (selector && !rules.has(selector)) {
      rules.set(
        selector,
        `${selector} { content-visibility: visible !important; contain: ${renderedContainment(
          window.getComputedStyle(element).contain
        )} !important }`
      )
    }
    if (rules.size === MAX_DEFERRED_SECTIONS) break
  }
  if (!rules.size) return
  const sheet = new window.CSSStyleSheet()
  sheet.replaceSync([...rules.values()].join('\n'))
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
  globalThis[`${documentKey}:render-deferred`] = sheet
}

const stopRenderingDeferred = ({ documentKey }) => {
  const sheet = globalThis[`${documentKey}:render-deferred`]
  if (!sheet) return
  document.adoptedStyleSheets = document.adoptedStyleSheets.filter(adopted => adopted !== sheet)
  delete globalThis[`${documentKey}:render-deferred`]
}

module.exports = { renderDeferred, stopRenderingDeferred }
