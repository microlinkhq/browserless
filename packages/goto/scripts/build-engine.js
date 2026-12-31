'use strict'

const { fetchLists, fetchResources, fullLists } = require('@ghostery/adblocker-puppeteer')
const { gzip } = require('zlib')
const { promisify } = require('util')
const got = require('got').default
const fs = require('fs')

const { ENGINE_PATH, ENGINE_SOURCE_PATH, parseEngine } = require('../src/engine')

const HAGEZI_MULTI_PRO_URLS = [
  'https://hagezi-mirror.dnsbunker.org/adblock/pro.txt',
  'https://gitlab.com/hagezi/mirror/-/raw/main/dns-blocklists/adblock/pro.txt',
  'https://codeberg.org/hagezi/mirror2/raw/branch/main/dns-blocklists/adblock/pro.txt'
]

const HAGEZI_RETRIES = 2

const DOMAIN_RULE = /^\|\|[^$]+\^$/

const ANY_RULE = /^\s*[^!\s[]/m

const toThirdPartyRules = list =>
  list
    .split('\n')
    .map(line => line.trim())
    .filter(line => DOMAIN_RULE.test(line))
    .map(rule => `${rule}$third-party`)

const writeFile = promisify(fs.writeFile)

const compress = promisify(gzip)

const DOWNLOAD_TIMEOUT = 60000

const DOWNLOAD_RETRIES = 6

const DOWNLOAD_BACKOFF = 1000

/**
 * raw.githubusercontent.com answers an outage with `Retry-After: 0`, which got
 * obeys by spending every retry within milliseconds.
 */
const createFetch = ({ backoff = DOWNLOAD_BACKOFF, retries = DOWNLOAD_RETRIES } = {}) => {
  const download = got.extend({
    timeout: { request: DOWNLOAD_TIMEOUT },
    retry: {
      limit: retries,
      calculateDelay: ({ attemptCount, computedValue }) =>
        Math.max(computedValue, backoff * 2 ** (attemptCount - 1)),
      errorCodes: [...got.defaults.options.retry.errorCodes, 'ERR_HTTP_CONTENT_LENGTH_MISMATCH']
    }
  })

  return url =>
    Promise.resolve({
      text: () => download(url).text(),
      arrayBuffer: () => download(url).buffer(),
      json: () => download(url).json()
    })
}

const fetch = createFetch()

const assertHasRules = (list, url) => {
  if (!ANY_RULE.test(list)) throw new Error(`${url} has no filter rules`)
}

const fetchHageziRules = async fetchImpl => {
  const failures = []
  for (const url of HAGEZI_MULTI_PRO_URLS) {
    try {
      const response = await fetchImpl(url)
      const rules = toThirdPartyRules(await response.text()).join('\n')
      assertHasRules(rules, url)
      return rules
    } catch (error) {
      const failure = `${url}: ${error.message}`
      console.warn(failure)
      failures.push(failure)
    }
  }
  throw new Error(`every HaGeZi source failed\n${failures.join('\n')}`)
}

const fetchEngineSource = async (fetchImpl, hageziFetchImpl = fetchImpl) => {
  const [lists, hageziRules, resources] = await Promise.all([
    fetchLists(fetchImpl, fullLists),
    fetchHageziRules(hageziFetchImpl),
    fetchResources(fetchImpl)
  ])
  lists.forEach((list, index) => assertHasRules(list, fullLists[index]))
  return { filters: [...lists, hageziRules].join('\n'), resources }
}

const main = async () => {
  const source = await fetchEngineSource(fetch, createFetch({ retries: HAGEZI_RETRIES }))
  await Promise.all([
    writeFile(ENGINE_PATH, parseEngine(source).serialize()),
    compress(JSON.stringify(source)).then(data => writeFile(ENGINE_SOURCE_PATH, data))
  ])
}

module.exports = {
  createFetch,
  fetch,
  fetchEngineSource,
  toThirdPartyRules,
  HAGEZI_MULTI_PRO_URLS
}

if (require.main === module) {
  main().catch(error => console.error(error) || process.exit(1))
}
