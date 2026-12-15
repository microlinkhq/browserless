'use strict'

const SKIP_COVERAGE_CHECK = { checkCoverage: false }

const isHitOnOwnShadowHost = async element => {
  const { x, y } = await element.clickablePoint()
  return element.evaluate(
    (element, x, y) => {
      const root = element.getRootNode()
      const hit = root.elementFromPoint(x, y)
      for (let host = root.host; host; host = host.getRootNode().host) {
        if (host === hit) return true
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
    const element = await page.$(selector).catch(() => null)
    if (!element) throw error
    try {
      if (!(await isHitOnOwnShadowHost(element).catch(() => false))) throw error
      await element.click(SKIP_COVERAGE_CHECK)
    } finally {
      await element.dispose()
    }
  }
}
