'use strict'

const { evaluateIsolated } = require('@browserless/screenshot')
const debug = require('debug-logfmt')('browserless:pdf')

/* global document */

const releaseInPage = () => {
  const TILES_PER_SIDE = 8
  const MIN_PIXELS = 512 * 512

  const overlayTiles = (context, canvas) => {
    const { width, height } = context.canvas
    for (let y = 0; y < TILES_PER_SIDE; y++) {
      for (let x = 0; x < TILES_PER_SIDE; x++) context.drawImage(canvas, -x * width, -y * height)
    }
  }

  const isBlank = canvas => {
    const sums = document.createElement('canvas')
    sums.width = Math.ceil(canvas.width / TILES_PER_SIDE)
    sums.height = Math.ceil(canvas.height / TILES_PER_SIDE)
    const context = sums.getContext('2d', { willReadFrequently: false })
    try {
      overlayTiles(context, canvas)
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
    const attribute = canvas.getAttribute('width')
    canvas.width = 0
    if (attribute === null) canvas.removeAttribute('width')
    else canvas.setAttribute('width', attribute)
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
