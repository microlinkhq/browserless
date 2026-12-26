'use strict'

const { getBrowserContext, getPage, runServer } = require('@browserless/test')
const { default: test } = require('ava')
const sharp = require('sharp')

const createScreenshot = require('..')
const { takeScreenshot } = createScreenshot
const isTransientContextLoss = require('../src/is-transient-context-loss')

const BOUND_MS = 20000
const JPEG = { type: 'jpeg', quality: 20 }

const serveRedirectingPage = t =>
  runServer(t, ({ req, res }) => {
    const color = req.url.startsWith('/next') ? 'red' : 'blue'
    res.setHeader('content-type', 'text/html')
    res.end(`<html><body style="background:${color}"><h1>${req.url}</h1></body></html>`)
  })

const replaceOnNextFrame = page =>
  page.evaluate(() => window.requestAnimationFrame(() => window.location.replace('/next')))

const captureWhileNavigating = async (page, capture) => {
  const [, captured] = await Promise.allSettled([replaceOnNextFrame(page), capture()])
  return captured
}

const centerPixel = async image => {
  const { data, info } = await sharp(image).raw().toBuffer({ resolveWithObject: true })
  const offset =
    (Math.floor(info.height / 2) * info.width + Math.floor(info.width / 2)) * info.channels
  return [...data.subarray(offset, offset + 3)]
}

const isRed = ([r, g, b]) => r > 200 && g < 60 && b < 60

const isJpeg = image => image[0] === 0xff && image[1] === 0xd8 && image[2] === 0xff

test('a capture the main frame navigates away from rejects and does not stall another page', async t => {
  t.timeout(BOUND_MS)
  const url = await serveRedirectingPage(t)
  const [navigating, other] = await Promise.all([getPage(t), getPage(t)])
  await Promise.all([navigating.goto(url), other.goto(new URL('/other', url).toString())])

  const [lost, concurrent] = await Promise.all([
    captureWhileNavigating(navigating, () => takeScreenshot(navigating, JPEG)),
    other.screenshot(JPEG)
  ])

  t.is(lost.status, 'rejected')
  t.true(isTransientContextLoss(navigating, lost.reason), lost.reason?.message)
  t.true(isJpeg(concurrent))

  await navigating.waitForFunction(() => window.location.pathname === '/next')
  t.true(isRed(await centerPixel(await takeScreenshot(navigating, JPEG))))
})

test('a screenshot is not blocked by a capture another page lost to a navigation', async t => {
  t.timeout(BOUND_MS)
  const url = await serveRedirectingPage(t)
  const navigatingContext = await getBrowserContext(t)
  const navigating = await navigatingContext.page()
  await navigating.goto(url)
  const browserless = await getBrowserContext(t)

  let lostCapture
  const screenshot = await browserless.withPage((page, goto) => async () => {
    const lost = captureWhileNavigating(navigating, () => navigating.screenshot(JPEG))
    try {
      return await createScreenshot({ goto })(page)(new URL('/other', url).toString(), {
        ...JPEG,
        waitUntil: 'load',
        adblock: false,
        timeout: BOUND_MS / 2
      })
    } finally {
      await navigatingContext.destroyContext()
      lostCapture = await lost
    }
  })()

  t.is(lostCapture.status, 'rejected', 'the other capture was still pending when its page closed')
  t.true(isJpeg(screenshot))
})
