'use strict'

const { getPage } = require('@browserless/test')

const { default: test } = require('ava')
const http = require('http')

const pretty = require('../src/pretty')

test('prettify `application/json`', async t => {
  const page = await getPage(t)

  const payload = {
    version: 2,
    status: 'success',
    data: {
      emoji: '<required> an URL for getting content.',
      vendor: "[optional] The vendor look and feel to be applied ('apple' by default)."
    },
    example: 'https://emojipedia-api.vercel.app?emoji=💩&vendor=skype',
    message: 'Welcome to Emojipedia unofficial API.',
    author: 'https://twitter.com/Kikobeats'
  }

  const response = {
    text: () => JSON.stringify(payload),
    headers: () => ({ 'content-type': 'application/json; charset=utf-8' })
  }

  const opts = {
    codeScheme: 'ghcolors',
    styles: [
      '#screenshot code.language-js{font-family:"Roboto Mono"}',
      '#screenshot .token{color:#f81ce5}'
    ]
  }
  await pretty(page, response, opts)
  const html = await page.content()

  t.snapshot(html)
})

test('prettify `text/plain`', async t => {
  const page = await getPage(t)

  const payload = 'Open the network tab in devtools to see the response headers'

  const response = {
    text: () => payload,
    headers: () => ({ 'content-type': 'text/plain; charset=UTF-8' })
  }

  const opts = {
    codeScheme: 'ghcolors',
    styles: ['#screenshot code.language-text{font-family:"Roboto Mono";color:#f81ce5}']
  }
  await pretty(page, response, opts)
  const html = await page.content()

  t.snapshot(html)
})

test('prettify `text/html` markup is not HTML', async t => {
  const page = await getPage(t)

  const payload = 'Open the network tab in devtools to see the response headers'

  const response = {
    text: () => payload,
    headers: () => ({ 'content-type': 'text/html; charset=UTF-8' })
  }

  const opts = {
    codeScheme: 'ghcolors',
    styles: ['#screenshot code.language-text{font-family:"Roboto Mono";color:#f81ce5}']
  }
  await pretty(page, response, opts)
  const html = await page.content()

  t.snapshot(html)
})

test("don't prettify `text/html` when markup is HTML", async t => {
  const page = await getPage(t)

  const payload = '<html><head></head><body></body></html>'

  const response = {
    text: () => payload,
    headers: () => ({ 'content-type': 'text/html; charset=UTF-8' })
  }

  const opts = {
    codeScheme: 'ghcolors',
    styles: ['#screenshot code.language-text{font-family:"Roboto Mono";color:#f81ce5}']
  }
  await pretty(page, response, opts)
  const html = await page.content()

  t.snapshot(html)
})

test('escape HTML entities in payload', async t => {
  const page = await getPage(t)

  const payload = {
    xss: '<script>alert("xss")</script>',
    entities: 'a & b < c > d "quoted"'
  }

  const response = {
    text: () => JSON.stringify(payload),
    headers: () => ({ 'content-type': 'application/json; charset=utf-8' })
  }

  const opts = { codeScheme: 'ghcolors' }
  await pretty(page, response, opts)
  const html = await page.content()

  t.false(html.includes('<script>alert'))
  t.true(html.includes('&lt;script&gt;'))
  t.true(html.includes('&amp;'))
})

test("don't prettify `text/plain` when markup is HTML", async t => {
  const page = await getPage(t)

  const payload = '<html><head></head><body></body></html>'

  const response = {
    text: () => payload,
    headers: () => ({ 'content-type': 'text/plain; charset=UTF-8' })
  }

  const opts = {
    codeScheme: 'ghcolors',
    styles: ['#screenshot code.language-text{font-family:"Roboto Mono";color:#f81ce5}']
  }
  await pretty(page, response, opts)
  const html = await page.content()

  t.snapshot(html)
})

const prettyAnimationDuration = async (t, opts) => {
  const page = await getPage(t)
  const response = {
    text: () => JSON.stringify({ hello: 'world' }),
    headers: () => ({ 'content-type': 'application/json; charset=utf-8' })
  }
  await pretty(page, response, {
    timeout: 5000,
    codeScheme: 'ghcolors',
    styles: ['@keyframes spin{to{transform:rotate(1turn)}} pre{animation:spin 2s infinite}'],
    ...opts
  })
  return page.evaluate(
    () => window.getComputedStyle(document.querySelector('pre')).animationDuration
  )
}

test('animations stay disabled on the prettified page by default, like goto', async t => {
  t.is(await prettyAnimationDuration(t), '0s')
})

test('`animations: false` disables animations on the prettified page', async t => {
  t.is(await prettyAnimationDuration(t, { animations: false }), '0s')
})

test('`animations: true` keeps animations on the prettified page', async t => {
  t.is(await prettyAnimationDuration(t, { animations: true }), '2s')
})

const SANDBOXED_RESPONSE_CSP = "default-src 'none'; style-src 'unsafe-inline'; sandbox"

const DRACULA_BACKGROUND = 'rgb(40, 42, 54)'

const serveSandboxedText = async (t, body) => {
  const server = http.createServer((req, res) => {
    res.setHeader('content-type', 'text/plain; charset=utf-8')
    res.setHeader('content-security-policy', SANDBOXED_RESPONSE_CSP)
    res.end(body)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.teardown(() => server.close())
  return `http://127.0.0.1:${server.address().port}/index.js`
}

test('a response whose CSP forbids scripts still gets the theme background', async t => {
  const page = await getPage(t)
  const url = await serveSandboxedText(t, "import got from 'got'")
  const response = await page.goto(url)

  await pretty(page, response, { codeScheme: 'dracula' })

  const background = await page.evaluate(
    () => window.getComputedStyle(document.querySelector('pre')).backgroundColor
  )
  t.is(background, DRACULA_BACKGROUND)
})
