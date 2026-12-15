'use strict'

const SKIP_COVERAGE_CHECK = { checkCoverage: false }

const isHitOnOwnSlottedContent = async element => {
  const { x, y } = await element.clickablePoint()
  return element.evaluate(
    (element, x, y) => {
      const slotsRenderedIn = target => {
        const slots = []
        const add = slot => {
          slots.push(slot)
          for (const node of slot.assignedNodes()) {
            if (node.localName === 'slot') add(node)
          }
        }
        for (const slot of target.querySelectorAll('slot')) add(slot)
        return slots
      }
      const hitWithoutOwnSlottedContent = shadowRoot => {
        const slots = slotsRenderedIn(element)
        const styles = slots.map(slot => slot.getAttribute('style'))
        slots.forEach((slot, index) => {
          slot.setAttribute('style', `${styles[index] ?? ''}; pointer-events: none !important`)
        })
        try {
          return shadowRoot.elementFromPoint(x, y)
        } finally {
          slots.forEach((slot, index) => {
            if (styles[index] === null) slot.removeAttribute('style')
            else slot.setAttribute('style', styles[index])
          })
        }
      }
      const hit = element.getRootNode().elementFromPoint(x, y)
      for (let root = element.getRootNode(); root.host; root = root.host.getRootNode()) {
        if (root.host === hit) return hitWithoutOwnSlottedContent(root) !== root.host
      }
      return false
    },
    x,
    y
  )
}

module.exports = async (page, selector) => {
  try {
    await page.click(selector)
  } catch (error) {
    const element = await page.$(selector)
    if (!element) throw error
    try {
      if (!(await isHitOnOwnSlottedContent(element))) throw error
      await element.click(SKIP_COVERAGE_CHECK)
    } finally {
      await element.dispose()
    }
  }
}
