'use strict'

const { evaluateIsolated } = require('@browserless/screenshot')
const debug = require('debug-logfmt')('browserless:pdf')

/* global document */

const releaseInPage = () => {
  const BLOCK = 8
  const MIN_PIXELS = 512 * 512

  const addEveryPixelOfEachBlock = (context, canvas) => {
    const center = (BLOCK - 1) / 2
    context.globalCompositeOperation = 'lighter'
    context.imageSmoothingEnabled = false
    context.scale(1 / BLOCK, 1 / BLOCK)
    for (let y = 0; y < BLOCK; y++) {
      for (let x = 0; x < BLOCK; x++) context.drawImage(canvas, center - x, center - y)
    }
  }

  const isBlank = canvas => {
    const sums = document.createElement('canvas')
    sums.width = Math.ceil(canvas.width / BLOCK)
    sums.height = Math.ceil(canvas.height / BLOCK)
    const context = sums.getContext('2d', { willReadFrequently: false })
    try {
      addEveryPixelOfEachBlock(context, canvas)
      const { data } = context.getImageData(0, 0, sums.width, sums.height)
      return new Uint32Array(data.buffer).every(pixel => pixel === 0)
    } finally {
      sums.width = 0
    }
  }

  const isReleasable = canvas => {
    try {
      return canvas.getContext('2d') !== null && isBlank(canvas)
    } catch {
      return false
    }
  }

  const release = canvas => {
    const { width } = canvas
    canvas.width = 0
    canvas.width = width
  }

  let released = 0
  for (const canvas of document.querySelectorAll('canvas')) {
    if (canvas.width * canvas.height < MIN_PIXELS || !isReleasable(canvas)) continue
    release(canvas)
    released++
  }
  return released
}

module.exports = async page => {
  const duration = debug.duration()
  const released = await evaluateIsolated(page, releaseInPage)
  duration('releaseBlankCanvases', { released })
}
