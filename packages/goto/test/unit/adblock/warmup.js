'use strict'

const fs = require('fs/promises')
const path = require('path')
const { default: test } = require('ava')
const { PuppeteerBlocker } = require('@ghostery/adblocker-puppeteer')
const { runServer, getBrowser, getBrowserContext } = require('@browserless/test')

const { AUTOCONSENT_WORLD } = require('../../../src/adblock')

const GOTO_TIMEOUT = 9500

const ADBLOCK_ASSETS = new Set(['engine.bin', 'autoconsent.playwright.js', 'compact-rules.json'])

const { deserialize } = PuppeteerBlocker
PuppeteerBlocker.deserialize = function (...args) {
  const engine = deserialize.apply(this, args)
  engine.updateFromDiff({ added: ['||partner-ad.localhost^$third-party'] })
  return engine
}

const { readFile } = fs

const answerAdblockReads = answer => {
  fs.readFile = (file, ...args) =>
    ADBLOCK_ASSETS.has(path.basename(String(file))) ? answer() : readFile(file, ...args)
}

const autoconsentPath = require.resolve('@duckduckgo/autoconsent')
const autoconsent = require(autoconsentPath)

const failRuleDecoding = () => {
  require.cache[autoconsentPath].exports = {
    ...autoconsent,
    decodeRules: () => {
      throw new Error('rules are corrupt')
    }
  }
}

test.afterEach.always(() => {
  fs.readFile = readFile
  require.cache[autoconsentPath].exports = autoconsent
})

test.serial(
  '`warmup` rejects when the engine cannot be read, and the next call retries',
  async t => {
    answerAdblockReads(() => Promise.reject(new Error('disk is gone')))
    await t.throwsAsync(getBrowser().warmup(), { message: 'disk is gone' })

    fs.readFile = readFile
    failRuleDecoding()
    await t.throwsAsync(getBrowser().warmup(), { message: 'rules are corrupt' })

    require.cache[autoconsentPath].exports = autoconsent
    await t.notThrowsAsync(getBrowser().warmup())
  }
)

test.serial(
  'a load after `warmup` blocks ads and runs autoconsent with no asset left to read',
  async t => {
    await getBrowser().warmup()
    answerAdblockReads(() => new Promise(() => {}))

    const adRequests = []
    const url = await runServer(t, ({ req, res }) => {
      if (req.headers.host.startsWith('partner-ad.')) adRequests.push(req.url)
      res.setHeader('content-type', 'text/html')
      const { port } = new URL(`http://${req.headers.host}`)
      res.end(
        `<html><body><script src="http://partner-ad.localhost:${port}/ad.js"></script></body></html>`
      )
    })

    const browserless = await getBrowserContext(t)
    const isAutoconsentRunning = browserless.withPage((page, goto) => async () => {
      await goto(page, { url, timeout: GOTO_TIMEOUT })
      const client = page._client()
      const { executionContextId } = await client.send('Page.createIsolatedWorld', {
        frameId: page.mainFrame()._id,
        worldName: AUTOCONSENT_WORLD
      })
      const { result } = await client.send('Runtime.evaluate', {
        expression: 'typeof window.autoconsentReceiveMessage',
        contextId: executionContextId
      })
      return result.value === 'function'
    })

    t.true(await isAutoconsentRunning())
    t.deepEqual(adRequests, [])
  }
)
