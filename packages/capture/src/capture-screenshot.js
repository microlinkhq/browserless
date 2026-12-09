'use strict'

module.exports = async (client, quality) => {
  const { data } = await client.send('Page.captureScreenshot', {
    format: 'jpeg',
    quality: Math.round(quality),
    optimizeForSpeed: true
  })
  return Buffer.from(data, 'base64')
}
