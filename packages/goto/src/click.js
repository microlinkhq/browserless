'use strict'

const SKIP_COVERAGE_CHECK = { checkCoverage: false }

const ONLY_HOST_PSEUDO_ELEMENTS_HIT = `
  :host, slot { pointer-events: none !important }
  :host::before, :host::after { pointer-events: auto !important }
`

const isHitOnOwnShadowHost = async element => {
  const { x, y } = await element.clickablePoint()
  return element.evaluate(
    (element, x, y, onlyHostPseudoElementsHit) => {
      const isHostPseudoElementAt = shadowRoot => {
        const sheet = new window.CSSStyleSheet()
        sheet.replaceSync(onlyHostPseudoElementsHit)
        const sheets = [...shadowRoot.adoptedStyleSheets]
        shadowRoot.adoptedStyleSheets = [...sheets, sheet]
        try {
          return shadowRoot.elementFromPoint(x, y) === shadowRoot.host
        } finally {
          shadowRoot.adoptedStyleSheets = sheets
        }
      }
      const hit = element.getRootNode().elementFromPoint(x, y)
      for (let root = element.getRootNode(); root.host; root = root.host.getRootNode()) {
        if (root.host === hit) return !isHostPseudoElementAt(root)
      }
      return false
    },
    x,
    y,
    ONLY_HOST_PSEUDO_ELEMENTS_HIT
  )
}

module.exports = async (page, selector) => {
  try {
    await page.click(selector)
  } catch (error) {
    const element = await page.$(selector)
    if (!element) throw error
    try {
      if (!(await isHitOnOwnShadowHost(element))) throw error
      await element.click(SKIP_COVERAGE_CHECK)
    } finally {
      await element.dispose()
    }
  }
}
