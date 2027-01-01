'use strict'

const { getBrowserContext, runServer } = require('@browserless/test')
const { default: test } = require('ava')
const sharp = require('sharp')

const createScreenshot = require('..')

const GREEN_WHEN_PRINTED = `<!DOCTYPE html>
<html>
<head><style>body { margin: 0; background: #00f } @media print { body { background: #0f0 } }</style></head>
<body>
  <canvas id="canvas" width="600" height="300"></canvas>
  <p>hello</p>
  <script>
    const context = document.getElementById('canvas').getContext('2d')
    context.fillStyle = '#c00'
    context.fillRect(0, 0, 600, 300)
  </script>
</body>
</html>`

const bottomRightPixel = async image => {
  const { data, info } = await sharp(image)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return [...data.subarray(data.length - info.channels)]
}

const PRINT_BACKGROUND = [0, 255, 0]

const capturePrintPage = async (t, opts) => {
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(GREEN_WHEN_PRINTED)
  })

  const browserless = await getBrowserContext(t)
  const page = await browserless.page()
  t.teardown(() => page.close())

  const screenshot = createScreenshot({ goto: browserless.goto })
  return screenshot(page)(url, { mediaType: 'print', timeout: 15000, ...opts(page) })
}

test('a full page screenshot keeps mediaType print after the settle probe detaches its session', async t => {
  const image = await capturePrintPage(t, () => ({ fullPage: true }))

  t.deepEqual(await bottomRightPixel(image), PRINT_BACKGROUND)
})

test('a probe reused as the screenshot keeps mediaType print after a session detaches', async t => {
  let attempts = 0

  const image = await capturePrintPage(t, page => ({
    isPageReady: async () => {
      if (++attempts > 1) return true
      const session = await page.createCDPSession()
      await session.detach()
      return false
    }
  }))

  t.is(attempts, 2)
  t.deepEqual(await bottomRightPixel(image), PRINT_BACKGROUND)
})
