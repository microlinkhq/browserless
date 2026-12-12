'use strict'

const { getBrowserContext } = require('@browserless/test/create')({ timeout: 120000 })

const { pageScript } = require('../../src/page/script')
const { decode, rgbAt, toRgb } = require('../../src/pixels/image')

const openDocument = async (t, body, head = '') => {
  const browserless = await getBrowserContext(t)
  const page = await browserless.page()
  t.teardown(() => page.isClosed() || page.close())
  await page.setContent(
    `<!doctype html><html><head><meta charset="utf-8">${head}</head><body style="margin:0;background:#FFFFFF">${body}</body></html>`
  )
  return {
    page,
    run: (fn, options = {}) => page.evaluate(pageScript(fn, options))
  }
}

const distance = (a, b) => a.reduce((sum, channel, index) => sum + Math.abs(channel - b[index]), 0)

const screenshotOf = async page => {
  const image = await decode(await page.screenshot({ encoding: 'base64' }))
  const scale = image.width / (await page.evaluate(() => window.innerWidth))
  return (x, y, candidates) => {
    const rgb = rgbAt(image, x * scale, y * scale)
    return candidates.reduce((best, hex) =>
      distance(toRgb(hex), rgb) < distance(toRgb(best), rgb) ? hex : best
    )
  }
}

const afterLayout = page =>
  page.evaluate(
    () =>
      new Promise(resolve =>
        window.requestAnimationFrame(() => window.requestAnimationFrame(resolve))
      )
  )

module.exports = { afterLayout, openDocument, screenshotOf }
