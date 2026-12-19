'use strict'

module.exports = async (
  { candidatesKey, documentKey, maxElements },
  { createPaint, createClipText }
) => {
  const { settledStyle } = createPaint()
  const { urlsIn, paintsPixels } = createClipText()
  const CLIP_IMAGE_WAIT_MS = 1000
  const urls = new Set()
  const roots = [document]
  let examined = 0
  while (roots.length) {
    const root = roots.pop()
    for (const element of root.querySelectorAll('*')) {
      if (examined++ >= maxElements) break
      if (element.shadowRoot) roots.push(element.shadowRoot)
      const clipsText = window.getComputedStyle(element).backgroundClip.includes('text')
      if (!clipsText && !element.getAnimations().length) continue
      const { backgroundClip, backgroundImage } = settledStyle(element)
      if (!backgroundClip.includes('text')) continue
      for (const url of urlsIn(backgroundImage)) urls.add(url)
    }
  }
  const painted = url =>
    new Promise(resolve => {
      const image = new window.Image()
      image.onload = () => resolve(paintsPixels(image))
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
  if (globalThis[documentKey]) globalThis[`${candidatesKey}:clipImages`] = results
}
