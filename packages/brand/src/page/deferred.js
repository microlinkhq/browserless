'use strict'

const renderDeferred = ({ documentKey }) => {
  const MAX_DEFERRED_SECTIONS = 500
  const MAX_JUDGED_SELECTORS = 2 * MAX_DEFERRED_SECTIONS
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
    if (element.classList.length) {
      return tag + [...element.classList].map(name => `.${window.CSS.escape(name)}`).join('')
    }
    const inline = element.getAttribute('style')
    return inline ? `${tag}[style="${window.CSS.escape(inline)}"]` : null
  }

  const deferredContainOf = element => {
    const style = window.getComputedStyle(element)
    return style.contentVisibility === 'auto' ? style.contain : null
  }

  const sharedContainOf = selector => {
    const containments = new Set([...document.querySelectorAll(selector)].map(deferredContainOf))
    return containments.size === 1 ? [...containments][0] : null
  }

  const ruleFor = selector => {
    const contain = sharedContainOf(selector)
    return contain === null
      ? null
      : `${selector} { content-visibility: visible !important; contain: ${renderedContainment(
        contain
      )} !important }`
  }

  const judged = new Set()
  const rules = []
  for (const element of document.body?.querySelectorAll('*') ?? []) {
    if (!isDeferred(element) || !element.checkVisibility()) continue
    const selector = ownSelectorOf(element)
    if (!selector || judged.has(selector)) continue
    judged.add(selector)
    const rule = ruleFor(selector)
    if (rule) rules.push(rule)
    if (rules.length === MAX_DEFERRED_SECTIONS || judged.size === MAX_JUDGED_SELECTORS) break
  }
  if (!rules.length) return
  const sheet = new window.CSSStyleSheet()
  sheet.replaceSync(rules.join('\n'))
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
