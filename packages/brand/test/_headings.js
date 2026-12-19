'use strict'

const createBrand = require('..')
const { assertComplete, EXTRACT_TIMEOUT, LOREM } = require('./_fixture')

const createReader = getBrowserContext => {
  const openPage = async t => {
    const browserless = await getBrowserContext(t)
    const page = await browserless.page()
    t.teardown(() => page.isClosed() || page.close())
    return page
  }

  const readHtml = async (t, html) => {
    const page = await openPage(t)
    await page.setContent(html)
    await page.evaluate(() => document.fonts.ready)
    const result = await createBrand.extract(page, {
      groups: { colors: false, components: false },
      timeout: EXTRACT_TIMEOUT
    })
    assertComplete(t, result)
    return { ...result.typography, page }
  }

  return { openPage, readHtml }
}

const headingPage = (heading, styles = '') =>
  `<!doctype html><meta charset="utf-8"><style>${styles}</style>${heading}<p style="font:16px/24px Body">${LOREM.repeat(
    4
  )}</p>`

module.exports = { createReader, headingPage }
