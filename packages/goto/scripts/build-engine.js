'use strict'

const {
  PuppeteerBlocker,
  fetchLists,
  fetchResources,
  fullLists
} = require('@ghostery/adblocker-puppeteer')
const { promisify } = require('util')
const got = require('got').default
const fs = require('fs')

const HAGEZI_MULTI_PRO_URL =
  'https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/pro.txt'

const DOMAIN_RULE = /^\|\|[^$]+\^$/

const toThirdPartyRules = list =>
  list
    .split('\n')
    .map(line => line.trim())
    .filter(line => DOMAIN_RULE.test(line))
    .map(rule => `${rule}$third-party`)

const writeFile = promisify(fs.writeFile)

const OUTPUT_FILENAME = 'src/engine.bin'

const DOWNLOAD_TIMEOUT = 60000

const DOWNLOAD_RETRIES = 6

const download = got.extend({
  timeout: { request: DOWNLOAD_TIMEOUT },
  retry: {
    limit: DOWNLOAD_RETRIES,
    errorCodes: [...got.defaults.options.retry.errorCodes, 'ERR_HTTP_CONTENT_LENGTH_MISMATCH']
  }
})

const fetch = url =>
  Promise.resolve({
    text: () => download(url).text(),
    arrayBuffer: () => download(url).buffer(),
    json: () => download(url).json()
  })

const buildEngine = async fetchImpl => {
  const [lists, hageziList, resources] = await Promise.all([
    fetchLists(fetchImpl, fullLists),
    fetchImpl(HAGEZI_MULTI_PRO_URL).then(response => response.text()),
    fetchResources(fetchImpl)
  ])
  const engine = PuppeteerBlocker.parse([...lists, ...toThirdPartyRules(hageziList)].join('\n'))
  engine.updateResources(resources, String(resources.length))
  return engine
}

const main = async () => {
  await writeFile(OUTPUT_FILENAME, (await buildEngine(fetch)).serialize())
}

module.exports = { buildEngine, fetch, toThirdPartyRules, HAGEZI_MULTI_PRO_URL }

if (require.main === module) {
  main().catch(error => console.error(error) || process.exit(1))
}
