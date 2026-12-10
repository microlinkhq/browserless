'use strict'

const createBrowser = require('browserless')
const { runServer } = require('@browserless/test')
const { withOfflineArgs } = require('@browserless/test/offline')
const { default: test } = require('ava')

const createCapture = require('..')
const getLaunchOptions = require('../src/launch-options')

const EBML_MAGIC = Buffer.from('1a45dfa3', 'hex')

test('records a real page through the bundled extension, twice in the same browser', async t => {
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end('<!doctype html><body style="background:#14a05a"><h1>capture</h1></body>')
  })
  const browser = createBrowser(
    withOfflineArgs({
      headless: 'new',
      ...getLaunchOptions(createBrowser.driver.defaultArgs)
    })
  )
  const browserless = await browser.createContext()

  try {
    const capture = createCapture({ goto: browserless.goto })
    for (let attempt = 0; attempt < 2; attempt++) {
      const page = await (await browserless.browser()).defaultBrowserContext().newPage()
      const video = await capture(page)(url, { duration: 800, type: 'webm', audio: false })
      t.true(video.length > 0)
      t.deepEqual(video.subarray(0, EBML_MAGIC.length), EBML_MAGIC)
      await page.close()
    }
  } finally {
    await browserless.destroyContext()
    await browser.close()
  }
})
