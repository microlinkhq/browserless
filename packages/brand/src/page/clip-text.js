'use strict'

module.exports = function createClipText ({ toHex, maskColors, imagePaints } = {}) {
  const MAX_CLIP_IMAGE_PIXELS = 1000000

  const CSS_URL = /url\("([^"\\]*(?:\\.[^"\\]*)*)"\)/g
  const LAYER_TOKEN = /"[^"\\]*(?:\\.[^"\\]*)*"|[(),]/g
  const CSS_ESCAPE = /\\(?:([\da-f]{1,6}) ?|(.))/gi
  const unescapeCss = (_, hex, character) =>
    hex ? String.fromCodePoint(parseInt(hex, 16)) : character

  const urlsIn = value =>
    Array.from(value.matchAll(CSS_URL), ([, url]) => url.replace(CSS_ESCAPE, unescapeCss))

  const paintsPixels = image => {
    if (!image.naturalWidth || !image.naturalHeight) return false
    if (image.naturalWidth * image.naturalHeight > MAX_CLIP_IMAGE_PIXELS) return true
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const context = canvas.getContext('2d')
    context.drawImage(image, 0, 0)
    try {
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
      for (let offset = 3; offset < pixels.length; offset += 4) {
        if (pixels[offset] !== 0) return true
      }
      return false
    } catch {
      return true
    }
  }

  const isSeeThrough = color => toHex(color) === null

  const isSeeThroughImage = image =>
    image.includes('url(')
      ? urlsIn(image).every(url => !imagePaints(url))
      : maskColors(image).every(isSeeThrough)

  const backgroundLayers = value => {
    const layers = []
    let depth = 0
    let start = 0
    for (const { 0: token, index } of value.matchAll(LAYER_TOKEN)) {
      if (token === '(') depth++
      else if (token === ')') depth--
      else if (token === ',' && depth === 0) {
        layers.push(value.slice(start, index).trim())
        start = index + 1
      }
    }
    return [...layers, value.slice(start).trim()]
  }

  const paintsClippedLayer = ({ backgroundClip, backgroundImage, backgroundColor }) => {
    const clips = backgroundClip.split(',').map(clip => clip.trim())
    const images = backgroundLayers(backgroundImage)
    const isTextLayer = index => clips[index % clips.length] === 'text'
    return (
      (isTextLayer(images.length - 1) && !isSeeThrough(backgroundColor)) ||
      images.some((image, index) => isTextLayer(index) && !isSeeThroughImage(image))
    )
  }

  return { urlsIn, paintsPixels, paintsClippedLayer }
}
