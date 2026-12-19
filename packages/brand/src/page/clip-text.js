'use strict'

module.exports = function createClipText ({ toHex, maskColors, imagePaints } = {}) {
  const MAX_CLIP_IMAGE_PIXELS = 1000000

  const urlsIn = value => {
    const urls = []
    let index = 0
    while ((index = value.indexOf('url(', index)) !== -1) {
      let cursor = index + 4
      while (value[cursor] === ' ') cursor++
      const quote = value[cursor] === '"' || value[cursor] === "'" ? value[cursor++] : ''
      let url = ''
      if (quote) {
        while (cursor < value.length && value[cursor] !== quote) {
          if (value[cursor] === '\\') cursor++
          url += value[cursor++] ?? ''
        }
      } else {
        while (cursor < value.length && value[cursor] !== ')') url += value[cursor++]
        url = url.trim()
      }
      if (url) urls.push(url)
      index = cursor + 1
    }
    return urls
  }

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

  const isSeeThroughImage = image => {
    if (image.includes('url(')) {
      const urls = urlsIn(image)
      return urls.length > 0 && urls.every(url => !imagePaints(url))
    }
    return maskColors(image).every(isSeeThrough)
  }

  const backgroundLayers = value => {
    const layers = []
    let depth = 0
    let start = 0
    for (let index = 0; index < value.length; index++) {
      if (value[index] === '(') depth++
      else if (value[index] === ')') depth--
      else if (value[index] === ',' && depth === 0) {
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
