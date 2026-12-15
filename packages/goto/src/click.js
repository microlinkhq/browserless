'use strict'

const SKIP_COVERAGE_CHECK = { checkCoverage: false }

const isHitOnOwnShadowHost = element => {
  const root = element.getRootNode()
  const { x, y, width, height } = element.getBoundingClientRect()
  const hit = root.elementFromPoint(x + width / 2, y + height / 2)
  for (let host = root.host; host; host = host.getRootNode().host) {
    if (host === hit) return true
  }
  return false
}

module.exports = async (page, selector) => {
  try {
    await page.click(selector)
  } catch (error) {
    const hitsSlottedContent = await page.$eval(selector, isHitOnOwnShadowHost).catch(() => false)
    if (!hitsSlottedContent) throw error
    await page.click(selector, SKIP_COVERAGE_CHECK)
  }
}
