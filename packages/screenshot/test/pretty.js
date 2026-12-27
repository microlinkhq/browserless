'use strict'

const { getBrowserContext, getPage } = require('@browserless/test')

const { default: test } = require('ava')
const { readFileSync } = require('fs')
const http = require('http')
const vm = require('vm')

const addressBarText = require('../src/overlay/address-bar-text')
const createScreenshot = require('..')
const getHtml = require('../src/pretty/html')
const getTheme = require('../src/pretty/theme')
const sharp = require('sharp')
const pretty = require('../src/pretty')
const { evaluateIsolated } = require('../src/evaluate-isolated')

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

const servePrettyResponse = async (t, { body, contentType, csp, headers }) => {
  const server = http.createServer((req, res) => {
    res.setHeader('content-type', contentType)
    if (csp) res.setHeader('content-security-policy', csp)
    for (const [name, value] of Object.entries(headers || {})) res.setHeader(name, value)
    res.end(body)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.teardown(() => server.close())
  return `http://127.0.0.1:${server.address().port}/`
}

const prettyPageState = page =>
  page.evaluate(() => ({
    background: window.getComputedStyle(document.querySelector('pre')).backgroundColor,
    tokens: document.querySelectorAll('.token').length,
    text: document.body.innerText
  }))

test('a response whose CSP forbids scripts still gets the theme background', async t => {
  const page = await getPage(t)
  const url = await servePrettyResponse(t, {
    body: "import got from 'got'",
    contentType: 'text/plain; charset=utf-8',
    csp: SANDBOXED_RESPONSE_CSP
  })
  const response = await page.goto(url)

  await pretty(page, response, { codeScheme: 'dracula' })

  const { background, text } = await prettyPageState(page)
  t.is(background, DRACULA_BACKGROUND)
  t.false(text.includes('<!DOCTYPE'))
})

test('a JSON response is highlighted after navigation', async t => {
  const page = await getPage(t)
  const url = await servePrettyResponse(t, {
    body: JSON.stringify({ hello: 'world' }),
    contentType: 'application/json; charset=utf-8'
  })
  const response = await page.goto(url)

  await pretty(page, response, { codeScheme: 'dracula' })

  const { background, tokens, text } = await prettyPageState(page)
  t.is(background, DRACULA_BACKGROUND)
  t.true(tokens > 0)
  t.false(text.includes('<!DOCTYPE'))
  t.regex(text, /"hello": "world"/)
  t.is(await page.evaluate(() => document.readyState), 'complete')
})

test('a JSON response whose CSP forbids scripts is still highlighted', async t => {
  const page = await getPage(t)
  const url = await servePrettyResponse(t, {
    body: JSON.stringify({ hello: 'world' }),
    contentType: 'application/json; charset=utf-8',
    csp: SANDBOXED_RESPONSE_CSP
  })
  const response = await page.goto(url)

  await pretty(page, response, { codeScheme: 'dracula' })

  const { background, tokens, text } = await prettyPageState(page)
  t.is(background, DRACULA_BACKGROUND)
  t.true(tokens > 0)
  t.false(text.includes('<!DOCTYPE'))
})

const HTTP_THEME_BACKGROUND = 'rgb(1, 2, 3)'
const HTTP_THEME_DELAY_MS = 400
const HTTP_THEME_WRITE_BUDGET_MS = 2000
const HTTP_THEME_CSS = `pre[class*="language-"] { background: ${HTTP_THEME_BACKGROUND} !important; }`

const serveHttpTheme = async (
  t,
  {
    delayMs = 0,
    status = 200,
    hang = false,
    css = HTTP_THEME_CSS,
    cacheControl = 'max-age=3600'
  } = {}
) => {
  const server = http.createServer((req, res) => {
    if (hang) return
    const send = () => {
      res.statusCode = status
      res.setHeader('content-type', 'text/css')
      res.setHeader('cache-control', cacheControl)
      res.end(status === 200 ? css : 'missing')
    }
    if (delayMs > 0) setTimeout(send, delayMs)
    else send()
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.teardown(() => {
    server.closeAllConnections()
    server.close()
  })
  return `http://127.0.0.1:${server.address().port}/theme.css`
}

test('an HTTP theme stylesheet is applied on a JSON navigation', async t => {
  const page = await getPage(t)
  const url = await servePrettyResponse(t, {
    body: JSON.stringify({ hello: 'world' }),
    contentType: 'application/json; charset=utf-8'
  })
  const themeUrl = await serveHttpTheme(t, { delayMs: HTTP_THEME_DELAY_MS })
  const response = await page.goto(url)
  const started = Date.now()

  await pretty(page, response, { codeScheme: themeUrl })

  t.true(Date.now() - started < HTTP_THEME_WRITE_BUDGET_MS)
  const { background, tokens, text } = await prettyPageState(page)
  t.is(background, HTTP_THEME_BACKGROUND)
  t.true(tokens > 0)
  t.false(text.includes('<!DOCTYPE'))
})

test('an already loaded theme stylesheet does not stall the pretty wait', async t => {
  const page = await getPage(t)
  const themeUrl = await serveHttpTheme(t)
  await page.setContent(
    `<!DOCTYPE html><html><head><link rel="stylesheet" href="${themeUrl}"></head><body></body></html>`
  )
  await page.waitForFunction(() => {
    const link = document.querySelector('link[rel="stylesheet"]')
    return Boolean(link && link.sheet)
  })

  let timer
  try {
    await Promise.race([
      evaluateIsolated(page, pretty.waitForStylesheets, HTTP_THEME_WRITE_BUDGET_MS * 2),
      new Promise((resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error('stylesheet wait stalled')),
          HTTP_THEME_WRITE_BUDGET_MS
        )
      })
    ])
  } finally {
    clearTimeout(timer)
  }

  t.true(await page.evaluate(() => Boolean(document.querySelector('link[rel="stylesheet"]').sheet)))
})

test('a missing HTTP theme stylesheet does not stall pretty', async t => {
  const page = await getPage(t)
  const url = await servePrettyResponse(t, {
    body: JSON.stringify({ hello: 'world' }),
    contentType: 'application/json; charset=utf-8'
  })
  const themeUrl = await serveHttpTheme(t, { status: 404 })
  const response = await page.goto(url)

  let timer
  try {
    await Promise.race([
      pretty(page, response, { codeScheme: themeUrl }),
      new Promise((resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error('missing stylesheet stalled pretty')),
          HTTP_THEME_WRITE_BUDGET_MS
        )
      })
    ])
  } finally {
    clearTimeout(timer)
  }

  const { tokens, text } = await prettyPageState(page)
  t.true(tokens > 0)
  t.false(text.includes('<!DOCTYPE'))
  t.regex(text, /"hello": "world"/)
})

test('a hanging HTTP theme stylesheet does not stall pretty past timeout', async t => {
  const page = await getPage(t)
  const url = await servePrettyResponse(t, {
    body: JSON.stringify({ hello: 'world' }),
    contentType: 'application/json; charset=utf-8'
  })
  const themeUrl = await serveHttpTheme(t, { hang: true })
  const response = await page.goto(url)

  let timer
  try {
    await Promise.race([
      pretty(page, response, { timeout: 400, codeScheme: themeUrl }),
      new Promise((resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error('hanging stylesheet stalled pretty')),
          HTTP_THEME_WRITE_BUDGET_MS
        )
      })
    ])
  } finally {
    clearTimeout(timer)
  }

  const { tokens, text } = await prettyPageState(page)
  t.true(tokens > 0)
  t.false(text.includes('<!DOCTYPE'))
})

test('a hanging HTTP theme stylesheet does not stall pretty when timeout is omitted', async t => {
  const page = await getPage(t)
  const url = await servePrettyResponse(t, {
    body: JSON.stringify({ hello: 'world' }),
    contentType: 'application/json; charset=utf-8'
  })
  const themeUrl = await serveHttpTheme(t, { hang: true })
  const response = await page.goto(url)
  const started = Date.now()

  await pretty(page, response, { codeScheme: themeUrl })

  t.true(Date.now() - started < 35000)
  const { tokens, text } = await prettyPageState(page)
  t.true(tokens > 0)
  t.false(text.includes('<!DOCTYPE'))
})

test('a hanging HTTP theme stylesheet returns when timeout is 0', async t => {
  const page = await getPage(t)
  const url = await servePrettyResponse(t, {
    body: JSON.stringify({ hello: 'world' }),
    contentType: 'application/json; charset=utf-8'
  })
  const themeUrl = await serveHttpTheme(t, { hang: true })
  const response = await page.goto(url)

  let timer
  try {
    await Promise.race([
      pretty(page, response, { timeout: 0, codeScheme: themeUrl }),
      new Promise((resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error('timeout 0 stalled pretty')),
          HTTP_THEME_WRITE_BUDGET_MS
        )
      })
    ])
  } finally {
    clearTimeout(timer)
  }

  const { tokens, text } = await prettyPageState(page)
  t.true(tokens > 0)
  t.false(text.includes('<!DOCTYPE'))
})

const PRETTY_PATH_RESPONSES = {
  'text/xml': {},
  'application/xml': {},
  'TEXT/XML': {},
  'image/svg+xml': {},
  'application/xhtml+xml': {},
  'image/png': {},
  'multipart/x-mixed-replace; boundary=x': {},
  'application/json': {
    csp: "require-trusted-types-for 'script'; trusted-types 'none'"
  },
  'application/ld+json': { csp: "default-src 'none'" }
}

for (const [contentType, { csp }] of Object.entries(PRETTY_PATH_RESPONSES)) {
  test(`a \`${contentType}\` response ${csp ?? 'without CSP'} is prettified`, async t => {
    const page = await getPage(t)
    const url = await servePrettyResponse(t, { body: '{"hello":"world"}', contentType, csp })
    const response = await page.goto(url)

    await pretty(page, response, { codeScheme: 'dracula' })

    const { background, tokens } = await prettyPageState(page)
    t.is(background, DRACULA_BACKGROUND)
    t.true(tokens > 0)
  })
}

const PUBLIC_THEME_URL = 'https://theme.example.com/theme.css'

test('an HTTP theme applies when the response CSP blocks external stylesheets', async t => {
  const page = await getPage(t)
  const url = await servePrettyResponse(t, {
    body: '{"hello":"world"}',
    contentType: 'application/json',
    csp: SANDBOXED_RESPONSE_CSP
  })
  const response = await page.goto(url)
  await page.setRequestInterception(true)
  page.on('request', request =>
    request.url() === PUBLIC_THEME_URL
      ? request.respond({ contentType: 'text/css', body: HTTP_THEME_CSS })
      : request.continue()
  )

  await pretty(page, response, { codeScheme: PUBLIC_THEME_URL })

  t.is((await prettyPageState(page)).background, HTTP_THEME_BACKGROUND)
})

test('a response without CSP keeps its URL', async t => {
  const page = await getPage(t)
  const url = await servePrettyResponse(t, { body: '{}', contentType: 'application/json' })
  const response = await page.goto(url)

  await pretty(page, response, { codeScheme: 'dracula' })

  t.is(page.url(), url)
})

const codeOf = html => html.slice(html.indexOf('<code'), html.indexOf('</code>'))

const codeText = html =>
  codeOf(html)
    .replace(/<[^>]*>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')

test('a text line cut at the limit keeps its indentation', async t => {
  const long = 'const hostname = new URL(url).hostname + something + somethingElse + more'
  const text = ['module.exports = () => {', `\t${long}`, `    ${long}`, '}'].join('\n')
  const lines = codeText(await getHtml(text, { contentType: 'text', theme: '' })).split('\n')
  t.is(lines[0], 'module.exports = () => {')
  t.true(lines[1].startsWith('\tconst hostname'))
  t.true(lines[2].startsWith('    const hostname'))
  t.true(lines[1].endsWith('…'))
  t.true(lines[2].endsWith('…'))
  t.false(lines[2].endsWith(' …'))
  t.is(lines[3], '}')
})

test('a JSON string cut at the limit keeps its leading spaces and drops trailing ones', async t => {
  const value = `   ${'a'.repeat(31)}   tail`
  const html = await getHtml({ value }, { contentType: 'json', theme: '' })
  t.true(codeText(html).includes(`"   ${'a'.repeat(31)}…"`))
})

test('markup inside a JSON value stays text', async t => {
  const page = await getPage(t)
  const url = await servePrettyResponse(t, {
    body: JSON.stringify({ a: '</code></pre><img src=x>' }),
    contentType: 'application/json'
  })
  const response = await page.goto(url)

  await pretty(page, response, { codeScheme: 'dracula' })

  t.is(await page.evaluate(() => document.querySelectorAll('img').length), 0)
  t.true((await prettyPageState(page)).text.includes('</code></pre><img src=x>'))
})

const LARGE_JSON = Array.from({ length: 600 }, (_, id) => ({ id, ok: true, tags: ['a', null] }))

const OVERSIZED_JSON = Array.from({ length: 40000 }, (_, id) => ({
  id,
  ok: true,
  tags: ['a', null]
}))

test('highlighting a large payload yields to the event loop without changing its tokens', async t => {
  let ticks = 0
  let pending = true
  const tick = () => {
    ticks++
    if (pending) setImmediate(tick)
  }
  setImmediate(tick)

  const html = await getHtml(LARGE_JSON, { contentType: 'json', theme: '' })
  pending = false

  t.true(ticks > 2)
  const tokensOf = async items => {
    const markup = await getHtml(items, { contentType: 'json', theme: '' })
    return codeOf(markup).match(/class="token/g).length
  }
  const one = await tokensOf(LARGE_JSON.slice(0, 1))
  const perItem = (await tokensOf(LARGE_JSON.slice(0, 2))) - one
  t.is(codeOf(html).match(/class="token/g).length, one + perItem * (LARGE_JSON.length - 1))
})

test('highlighting long lines yields by characters, not by line count', async t => {
  let ticks = 0
  let pending = true
  const tick = () => {
    ticks++
    if (pending) setImmediate(tick)
  }
  setImmediate(tick)
  const items = Object.fromEntries(Array.from({ length: 100 }, (_, id) => [`${id}`.padEnd(900), 1]))

  await getHtml(items, { contentType: 'json', theme: '' })
  pending = false

  t.true(ticks > 5)
})

test('highlighting empty lines yields to the event loop', async t => {
  let ticks = 0
  let pending = true
  const tick = () => {
    ticks++
    if (pending) setImmediate(tick)
  }
  setImmediate(tick)

  await getHtml(`plain${'\n'.repeat(200000)}`, { contentType: 'text', theme: '' })
  pending = false

  t.true(ticks > 2)
})

test('the address bar names the response host when the page was rewritten', t => {
  t.is(addressBarText(true, 'about:blank', 'https://www.example.com/a.json'), 'example.com')
  t.is(addressBarText(true, 'https://other.com/', 'https://example.com/'), 'other.com')
  t.is(addressBarText('custom', 'about:blank', 'https://example.com/'), 'custom')
})

test('user styles still reach the capture when the theme stylesheet hangs', async t => {
  const url = await servePrettyResponse(t, { body: '{}', contentType: 'application/json' })
  const themeUrl = await serveHttpTheme(t, { hang: true })
  const browserless = await getBrowserContext(t)

  const image = await browserless.withPage(
    (page, goto) => async () =>
      createScreenshot({ goto })(page)(url, {
        codeScheme: themeUrl,
        styles: ['html, body, pre { background: rgb(255, 0, 0) !important }']
      })
  )()

  const { data } = await sharp(image).raw().toBuffer({ resolveWithObject: true })
  t.deepEqual([...data.subarray(0, 3)], [255, 0, 0])
})

test('a document that is still parsing is replaced, not appended to', async t => {
  const page = await getPage(t)
  const server = http.createServer((req, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8')
    res.write(`unfinished response ${' '.repeat(64 * 1024)}`)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.teardown(() => {
    server.closeAllConnections()
    server.close()
  })
  const navigation = page.goto(`http://127.0.0.1:${server.address().port}/`).catch(() => {})
  t.teardown(() => navigation)
  await page.waitForFunction(() => document.body?.innerText.includes('unfinished response'))
  const response = {
    headers: () => ({ 'content-type': 'text/plain' }),
    text: async () => 'complete response'
  }

  await pretty(page, response, { codeScheme: 'dracula' })

  const { background, text } = await prettyPageState(page)
  t.is(background, DRACULA_BACKGROUND)
  t.is(text.trim(), 'complete response')
})

test('line by line highlighting matches highlighting the whole payload', async t => {
  const sandbox = { module: { exports: {} } }
  vm.runInNewContext(readFileSync(require.resolve('../src/pretty/prism'), 'utf8'), sandbox)
  const { highlight, languages } = sandbox.module.exports
  const items = Array.from({ length: 500 }, () => ({
    'key /* open': 'a `template` /* comment',
    values: [-1.5e9, null, true, {}]
  }))

  const code = codeOf(await getHtml(items, { contentType: 'json', theme: '' })).replace(
    /^<code class="language-js">/,
    ''
  )
  const plain = code
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&')

  t.true(plain.split('\n').length > 2000)
  t.is(code, highlight(plain, languages.js, 'js'))
})

test('a payload past the highlight budget keeps every line, tokenized only at the top', async t => {
  const code = codeOf(await getHtml(OVERSIZED_JSON, { contentType: 'json', theme: '' })).replace(
    /^<code class="language-js">/,
    ''
  )
  const lines = code.split('\n')
  const plain = code
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
  const linesOf = async items =>
    codeOf(await getHtml(items, { contentType: 'json', theme: '' })).split('\n').length
  const one = await linesOf(OVERSIZED_JSON.slice(0, 1))
  const perItem = (await linesOf(OVERSIZED_JSON.slice(0, 2))) - one

  t.true(lines[1].includes('class="token'))
  t.false(lines.slice(-1000).some(line => line.includes('class="token')))
  t.regex(lines.slice(-10).join('\n'), /"id": 39999/)
  t.is(lines.length, one + perItem * (OVERSIZED_JSON.length - 1))
  t.deepEqual(JSON.parse(plain), OVERSIZED_JSON)
})

test('a payload past the highlight budget splits on a line boundary and escapes markup in the tail', async t => {
  const payload = Object.fromEntries(
    Array.from({ length: 1500 }, (_, id) => [`${id}`.padEnd(100, 'a'), '</code></pre><img src=x>&'])
  )

  const html = await getHtml(payload, { contentType: 'json', theme: '' })
  const code = codeOf(html).replace(/^<code class="language-js">/, '')
  const lines = code.split('\n')
  const lastTokenized = lines.findLastIndex(line => line.includes('class="token'))

  t.true(lastTokenized > 0)
  t.true(lastTokenized < lines.length - 10)
  t.true(lines[lastTokenized + 1].startsWith('<span>    "'))
  t.false(lines.slice(lastTokenized + 1).some(line => line.includes('class="token')))
  t.false(html.includes('<img src=x>'))
  t.true(lines.at(-2).includes('&lt;/code&gt;&lt;/pre&gt;&lt;img src=x&gt;&amp;'))
})

test('a payload past the highlight budget builds markup of about its own size', async t => {
  const text = JSON.stringify(OVERSIZED_JSON, null, 2)

  const html = await getHtml(OVERSIZED_JSON, { contentType: 'json', theme: '' })

  t.true(html.length < text.length * 2)
})

test('a large JSON response keeps the theme and its highlighted top', async t => {
  const page = await getPage(t)
  const url = await servePrettyResponse(t, {
    body: JSON.stringify(OVERSIZED_JSON),
    contentType: 'application/json; charset=utf-8'
  })
  const response = await page.goto(url)

  await pretty(page, response, { codeScheme: 'dracula' })

  const { background, tokens, text } = await prettyPageState(page)
  const typography = await page.evaluate(() => {
    const metrics = el => {
      const style = window.getComputedStyle(el)
      return {
        fontSize: style.fontSize,
        lineHeight: style.lineHeight,
        fontFamily: style.fontFamily
      }
    }
    return {
      head: metrics(document.querySelector('code > span.token')),
      tail: metrics(document.querySelector('code > span:not(.token)'))
    }
  })
  t.is(background, DRACULA_BACKGROUND)
  t.true(tokens > 0)
  t.regex(text, /"id": 39999/)
  t.deepEqual(typography.tail, typography.head)
})

test('a text payload past the highlight budget keeps every line escaped without adding spans', async t => {
  const input = Array.from({ length: 4000 }, (_, i) => `line-${i} </code><img src=x>&`).join('\n')

  const html = await getHtml(input, { contentType: 'text', theme: '' })
  const code = codeOf(html).replace(/^<code class="language-text">/, '')

  t.false(code.includes('<span'))
  t.false(html.includes('<img src=x>'))
  t.is(code.split('\n').length, 4000)
  t.true(code.endsWith('line-3999 &lt;/code&gt;&lt;img src=x&gt;&amp;'))
})

test('a quote in a theme URL cannot leave its attribute', async t => {
  const link = await getTheme('https://example.com/theme.css?a="><script>')

  t.is(
    link,
    '<link rel="stylesheet" type="text/css" href="https://example.com/theme.css?a=&quot;&gt;&lt;script&gt;">'
  )
})

test('a very long line is escaped without being tokenized', async t => {
  const key = '`${<'.repeat(16000)

  const code = codeOf(await getHtml({ [key]: 1 }, { contentType: 'json', theme: '' }))

  t.true(code.includes(`${'`${&lt;'.repeat(16000)}": 1`))
})

test('a screenshot without a timeout still waits for the theme stylesheet', async t => {
  const url = await servePrettyResponse(t, { body: '{}', contentType: 'application/json' })
  const themeUrl = await serveHttpTheme(t, { delayMs: HTTP_THEME_DELAY_MS })
  const browserless = await getBrowserContext(t)

  const image = await browserless.withPage(
    (page, goto) => async () =>
      createScreenshot({ goto })(page)(url, { codeScheme: themeUrl, timeout: 0 })
  )()

  const { data } = await sharp(image).raw().toBuffer({ resolveWithObject: true })
  t.deepEqual([...data.subarray(0, 3)], [1, 2, 3])
})

test('an HTTP theme applies when the response sets COEP require-corp', async t => {
  const page = await getPage(t)
  const url = await servePrettyResponse(t, {
    body: '{"hello":"world"}',
    contentType: 'application/json',
    headers: {
      'cross-origin-opener-policy': 'same-origin',
      'cross-origin-embedder-policy': 'require-corp'
    }
  })
  const response = await page.goto(url)
  t.true(await page.evaluate(() => window.crossOriginIsolated))
  await page.setRequestInterception(true)
  page.on('request', request =>
    request.url() === PUBLIC_THEME_URL
      ? request.respond({ contentType: 'text/css', body: HTTP_THEME_CSS })
      : request.continue()
  )

  await pretty(page, response, { codeScheme: PUBLIC_THEME_URL })

  t.false(await page.evaluate(() => window.crossOriginIsolated))
  t.is((await prettyPageState(page)).background, HTTP_THEME_BACKGROUND)
})

test('a response with COEP unsafe-none keeps its URL', async t => {
  const page = await getPage(t)
  const url = await servePrettyResponse(t, {
    body: '{}',
    contentType: 'application/json',
    headers: { 'cross-origin-embedder-policy': 'unsafe-none' }
  })
  const response = await page.goto(url)

  await pretty(page, response, { codeScheme: 'dracula' })

  t.is(page.url(), url)
})

test('user styles override an HTTP theme stylesheet without !important', async t => {
  const page = await getPage(t)
  const url = await servePrettyResponse(t, {
    body: '{"hello":"world"}',
    contentType: 'application/json'
  })
  const themeUrl = await serveHttpTheme(t, {
    css: `pre[class*="language-"] { background: ${HTTP_THEME_BACKGROUND}; }`
  })
  const response = await page.goto(url)

  await pretty(page, response, {
    codeScheme: themeUrl,
    styles: ['pre[class*="language-"] { background: rgb(255, 0, 0); }']
  })

  t.is((await prettyPageState(page)).background, 'rgb(255, 0, 0)')
})

test('a timed-out hanging HTTP theme stylesheet stops blocking paint', async t => {
  const page = await getPage(t)
  const url = await servePrettyResponse(t, {
    body: JSON.stringify({ hello: 'world' }),
    contentType: 'application/json; charset=utf-8'
  })
  const hangingThemeUrl = await serveHttpTheme(t, { hang: true })
  const response = await page.goto(url)

  await pretty(page, response, { timeout: 200, codeScheme: hangingThemeUrl, animations: true })

  const stats = await sharp(Buffer.from(await page.screenshot())).stats()
  t.true(stats.channels[0].stdev > 0)
})

test('a timed-out stylesheet wait removes only pending stylesheets', async t => {
  const page = await getPage(t)
  const loadedThemeUrl = await serveHttpTheme(t)
  const hangingThemeUrl = await serveHttpTheme(t, { hang: true })
  await page.setContent(
    `<!DOCTYPE html><html><head><link id="loaded" rel="stylesheet" href="${loadedThemeUrl}"></head><body></body></html>`
  )
  await page.waitForFunction(() => Boolean(document.getElementById('loaded')?.sheet))
  await page.evaluate(href => {
    const link = document.createElement('link')
    link.id = 'hanging'
    link.rel = 'stylesheet'
    link.href = href
    document.head.appendChild(link)
  }, hangingThemeUrl)

  await evaluateIsolated(page, pretty.waitForStylesheets, 100)

  t.deepEqual(
    await page.evaluate(() => ({
      loadedPresent: Boolean(document.getElementById('loaded')?.sheet),
      hangingPresent: Boolean(document.getElementById('hanging'))
    })),
    { loadedPresent: true, hangingPresent: false }
  )
})

test('user styles still reach the capture under a short explicit timeout when the theme stylesheet hangs', async t => {
  const url = await servePrettyResponse(t, { body: '{}', contentType: 'application/json' })
  const themeUrl = await serveHttpTheme(t, { hang: true })
  const userCssUrl = await serveHttpTheme(t, {
    delayMs: 200,
    cacheControl: 'no-store',
    css: 'html, body, pre { background: rgb(255, 0, 0) !important; }'
  })
  const browserless = await getBrowserContext(t)

  const image = await browserless.withPage(
    (page, goto) => async () =>
      createScreenshot({ goto })(page)(url, {
        waitUntil: 'load',
        codeScheme: themeUrl,
        timeout: 6000,
        styles: [userCssUrl]
      })
  )()

  const { data } = await sharp(image).raw().toBuffer({ resolveWithObject: true })
  t.deepEqual([...data.subarray(0, 3)], [255, 0, 0])
})

test('the overlay address bar shows the response host when a CSP response was rewritten', async t => {
  const url = await servePrettyResponse(t, {
    body: '{"hello":"world"}',
    contentType: 'application/json',
    csp: SANDBOXED_RESPONSE_CSP
  })
  const browserless = await getBrowserContext(t)
  const capture = overlayUrl =>
    browserless.withPage(
      (page, goto) => async () =>
        createScreenshot({ goto })(page)(url, {
          adblock: false,
          codeScheme: 'dracula',
          viewport: { width: 800, height: 600, deviceScaleFactor: 1 },
          overlay: { browser: 'dark', margin: 0, url: overlayUrl }
        })
    )()

  const [autoBar, explicitBar, emptyBar] = await Promise.all([
    capture(true),
    capture('127.0.0.1'),
    capture(false)
  ])

  t.true(autoBar.equals(explicitBar))
  t.false(autoBar.equals(emptyBar))
})
