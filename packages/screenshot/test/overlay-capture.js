'use strict'

const { getBrowserContext, runServer } = require('@browserless/test')
const { default: test } = require('ava')
const sharp = require('sharp')

const createScreenshot = require('..')

const BAR_CSS_HEIGHT = 38
const MARGIN = 0.2

const page = ({ height = 600 } = {}) =>
  `<html><body style="margin:0;background:#c84"><div id="card" style="width:300px;height:100px;background:#26c"></div><div style="height:${height}px"></div></body></html>`

const shoot = async (t, opts, html = page()) => {
  const browserless = await getBrowserContext(t)
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(html)
  })
  const buffer = await browserless.withPage(
    (page, goto) => async () =>
      createScreenshot({ goto })(page)(url, {
        adblock: false,
        timeout: 10000,
        waitUntil: 'load',
        ...opts,
        overlay: { browser: 'light', background: '#c1c1c1', ...opts.overlay }
      })
  )()
  return sharp(buffer).metadata()
}

const framed = ({ width, height, scale }) => {
  const bar = Math.round(BAR_CSS_HEIGHT * scale)
  return {
    width: width + Math.round((width * MARGIN) / 4) * 2,
    height: height + bar + Math.round(((height + bar) * MARGIN) / 2) * 2
  }
}

const size = ({ width, height }) => ({ width, height })

test('a framed capture at deviceScaleFactor 1 fits the viewport', async t => {
  const viewport = { width: 1024, height: 640, deviceScaleFactor: 1 }
  t.deepEqual(size(await shoot(t, { viewport })), framed({ width: 1024, height: 640, scale: 1 }))
})

test('a framed phone capture fits the phone viewport', async t => {
  const viewport = { width: 375, height: 667, deviceScaleFactor: 3, isMobile: true }
  t.deepEqual(size(await shoot(t, { viewport })), framed({ width: 1125, height: 2001, scale: 3 }))
})

test('a framed full page capture fits the whole document', async t => {
  const viewport = { width: 800, height: 600, deviceScaleFactor: 2 }
  const meta = await shoot(t, { viewport, fullPage: true }, page({ height: 2900 }))
  t.deepEqual(size(meta), framed({ width: 1600, height: 6000, scale: 2 }))
})

test('a framed element capture fits the element', async t => {
  const viewport = { width: 800, height: 600, deviceScaleFactor: 2 }
  const meta = await shoot(t, { viewport, element: '#card' })
  t.deepEqual(size(meta), framed({ width: 600, height: 200, scale: 2 }))
})

test('a framed capture at deviceScaleFactor 0 draws the bar at the rendered scale', async t => {
  const viewport = { width: 1024, height: 640, deviceScaleFactor: 0 }
  t.deepEqual(size(await shoot(t, { viewport })), framed({ width: 1024, height: 640, scale: 1 }))
})
