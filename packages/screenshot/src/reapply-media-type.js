'use strict'

const noop = () => {}

module.exports = async (page, mediaType) => {
  if (!mediaType) return
  try {
    await page.evaluate(noop)
  } catch {}
  await page.emulateMediaType(mediaType).catch(noop)
}
