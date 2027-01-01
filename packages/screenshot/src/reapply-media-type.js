'use strict'

const noop = () => {}

module.exports = async (page, mediaType) => {
  if (mediaType) await page.emulateMediaType(mediaType).catch(noop)
}
