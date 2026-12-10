'use strict'

const path = require('path')

const { withOfflineArgs } = require('@browserless/test/offline')

const createBrowser = require('../..')

const EXAMPLE_URL = `file://${path.join(__dirname, 'example.html')}`

const main = async () => {
  const browserlessFactory = createBrowser(withOfflineArgs())
  const browserless = await browserlessFactory.createContext()
  await browserless.screenshot(EXAMPLE_URL, { optimizeForSpeed: true })
  await browserless.destroyContext()
  await browserlessFactory.close()
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})
