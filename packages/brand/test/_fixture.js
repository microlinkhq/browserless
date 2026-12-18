'use strict'

const { readFileSync } = require('fs')
const path = require('path')
const { runServer } = require('@browserless/test')

const createBrand = require('..')

const EXTRACT_TIMEOUT = 60000

const read = name => readFileSync(path.join(__dirname, 'fixtures', name), 'utf8')

const LOREM =
  'Millions of companies of all sizes use the platform to accept payments, send payouts and manage their businesses online. '

const fill = (template, values) =>
  Object.entries(values).reduce(
    (html, [key, value]) => html.replaceAll(`{{${key}}}`, value),
    template
  )

const serveStylesheet = t =>
  runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/css')
    res.end(read('style.css'))
  }).then(url => url.replace(/\/$/, ''))

const servePage = async (t, html) =>
  runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(html)
  })

const serveFixture = async t => {
  const crossOrigin = (await serveStylesheet(t)).replace('127.0.0.1', 'localhost')
  return servePage(
    t,
    fill(read('page.html'), {
      CROSS_ORIGIN: crossOrigin,
      LEAD: LOREM.repeat(3),
      BODY: `<p>${LOREM.repeat(6)}<a href="/docs">Read the docs</a></p>`.repeat(4),
      MUTED: LOREM.repeat(4),
      CARD: LOREM
    })
  )
}

const serveRoutes = (t, routes) =>
  runServer(t, ({ req, res }) => {
    const route = routes[req.url]
    if (!route) {
      res.statusCode = 404
      return res.end()
    }
    for (const [name, value] of Object.entries(route.headers ?? {})) res.setHeader(name, value)
    res.end(route.body)
  })

const assertComplete = (t, { partial }) =>
  t.false(partial, 'the extraction ran out of time before it read the whole page')

const extractComplete = async (t, page) => {
  const result = await createBrand.extract(page, { timeout: EXTRACT_TIMEOUT })
  assertComplete(t, result)
  return result
}

module.exports = {
  EXTRACT_TIMEOUT,
  assertComplete,
  extractComplete,
  serveFixture,
  servePage,
  serveRoutes,
  LOREM
}
