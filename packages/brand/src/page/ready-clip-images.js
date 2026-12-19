'use strict'

module.exports = async ({ candidatesKey, scope }, { createPaint }) => {
  const paint = createPaint()
  if (scope === 'revealed') paint.judgeShownMetrics()
  const { settledStyle } = paint
  const CLIP_IMAGE_WAIT_MS = 1000
  const MAX_CLIP_IMAGE_PIXELS = 1000000
  const urls = new Set()
  const roots = [document]
  while (roots.length) {
    const root = roots.pop()
    for (const element of root.querySelectorAll('*')) {
      if (element.shadowRoot) roots.push(element.shadowRoot)
      const style = settledStyle(element)
      const clip = `${style.backgroundClip} ${style.webkitBackgroundClip}`
      if (!clip.includes('text') || !style.backgroundImage.includes('url(')) continue
      let index = 0
      const value = style.backgroundImage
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
        if (url) urls.add(url)
        index = cursor + 1
      }
    }
  }
  const painted = url =>
    new Promise(resolve => {
      const image = new window.Image()
      const finish = () => {
        if (!image.naturalWidth || !image.naturalHeight) {
          resolve(false)
          return
        }
        if (image.naturalWidth * image.naturalHeight > MAX_CLIP_IMAGE_PIXELS) {
          resolve(true)
          return
        }
        const canvas = document.createElement('canvas')
        canvas.width = image.naturalWidth
        canvas.height = image.naturalHeight
        const context = canvas.getContext('2d')
        context.drawImage(image, 0, 0)
        try {
          const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
          for (let offset = 3; offset < pixels.length; offset += 4) {
            if (pixels[offset] !== 0) {
              resolve(true)
              return
            }
          }
          resolve(false)
        } catch {
          resolve(true)
        }
      }
      image.onload = finish
      image.onerror = () => resolve(false)
      image.src = url
    })
  const results = {}
  if (urls.size) {
    await Promise.race([
      Promise.all(
        [...urls].map(async url => {
          results[url] = await painted(url)
        })
      ),
      new Promise(resolve => setTimeout(resolve, CLIP_IMAGE_WAIT_MS))
    ])
  }
  globalThis[`${candidatesKey}:clipImages`] = results
}
