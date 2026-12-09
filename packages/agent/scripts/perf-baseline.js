'use strict'

const { createServer } = require('node:http')
const puppeteer = require('puppeteer')

const agentRuntime = require('../src/runtime')
const pageOutline = require('../src/outline')
const { evaluateRules } = require('../src/rules')
const { buildRequest } = require('../src/model')
const { OUTLINE_LIMITS } = require('../src/defaults')
const pages = require('./pages')
const { percentile } = require('./stats')

const WARMUP = 5
const ITERATIONS = 30
const RULES = {
  title: { selector: 'h1,h2', attr: 'text', type: 'string' },
  links: { selectorAll: 'a[href]', attr: 'href', type: 'url' }
}

const summarize = values => {
  const digits = value => Math.round(value * 100) / 100
  return {
    n: values.length,
    p50: digits(percentile(values, 0.5)),
    p95: digits(percentile(values, 0.95)),
    p99: digits(percentile(values, 0.99))
  }
}

const listen = () =>
  new Promise(resolve => {
    const server = createServer((request, response) => {
      const name = request.url.slice(1) || 'listings'
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      response.end(pages[name] || pages.listings)
    })
    server.listen(0, '127.0.0.1', () => resolve(server))
  })

const time = async (page, fn, arg) => {
  const samples = []
  for (let index = 0; index < WARMUP + ITERATIONS; index++) {
    const ms = await page.evaluate(
      (body, payload) => {
        const started = performance.now()
        body(payload)
        return performance.now() - started
      },
      fn,
      arg
    )
    if (index >= WARMUP) samples.push(ms)
  }
  return samples
}

const measure = async page => {
  const counts = await page.evaluate(() => ({
    elements: document.querySelectorAll('*').length
  }))
  const roundTrip = []
  for (let index = 0; index < WARMUP + ITERATIONS; index++) {
    const started = performance.now()
    const state = await page.evaluate(agentRuntime, 'snapshot')
    if (index >= WARMUP) roundTrip.push({ ms: performance.now() - started, state })
  }
  const state = roundTrip[0].state
  return {
    elements: counts.elements,
    actions: state.actions.length,
    textChars: state.text.length,
    snapshotBytes: Buffer.byteLength(JSON.stringify(state)),
    guardsBytes: Buffer.byteLength(JSON.stringify(state.guards)),
    snapshotInPageMs: summarize(await time(page, agentRuntime, 'snapshot')),
    snapshotRoundTripMs: summarize(roundTrip.map(sample => sample.ms)),
    outlineMs: summarize(await time(page, pageOutline, OUTLINE_LIMITS)),
    rulesMs: summarize(await time(page, evaluateRules, RULES)),
    buildRequestMs: summarize(
      (() => {
        const samples = []
        const goal = 'busca el bmw x3 más barato'
        for (let index = 0; index < WARMUP; index++) buildRequest(state, goal, [])
        for (let index = 0; index < ITERATIONS; index++) {
          const started = performance.now()
          buildRequest(state, goal, [])
          samples.push(performance.now() - started)
        }
        return samples
      })()
    )
  }
}

const main = async () => {
  const server = await listen()
  try {
    const { port } = server.address()
    const browser = await puppeteer.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-dev-shm-usage']
    })
    try {
      const page = await browser.newPage()
      await page.setViewport({ width: 1280, height: 800 })
      const report = {}
      for (const name of Object.keys(pages)) {
        await page.goto(`http://127.0.0.1:${port}/${name}`, { waitUntil: 'load' })
        report[name] = await measure(page)
      }
      for (const url of [
        'https://news.ycombinator.com',
        'https://en.wikipedia.org/wiki/Alan_Turing'
      ]) {
        try {
          await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 })
          report[url] = await measure(page)
        } catch (error) {
          report[url] = { error: error.message }
        }
      }
      console.log(JSON.stringify(report, null, 2))
    } finally {
      await browser.close()
    }
  } finally {
    server.close()
  }
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
