'use strict'

const { getBrowserContext } = require('@browserless/test')
const { setTimeout: delay } = require('timers/promises')
const { default: test } = require('ava')
const { once } = require('events')
const sharp = require('sharp')
const http = require('http')

const createScreenshot = require('..')
const { createGoto, createPage } = require('@browserless/test/fake')

const DRACULA_BACKGROUND = [40, 42, 54]
const RAW_BACKGROUND = [255, 255, 255]
const VIEWPORT = { width: 800, height: 400, deviceScaleFactor: 1 }
const TIMEOUT_MS = 16500
const STEP_MS = TIMEOUT_MS / 11
const LOAD_BUDGET_MS = (TIMEOUT_MS * 2) / 3
const PAST_STEP_MS = STEP_MS * 4
const ITEMS = Array.from({ length: 40 }, (_, id) => ({ id, ok: true }))

const serve = async (t, handler) => {
  const server = http.createServer(handler)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.teardown(() => {
    server.closeAllConnections()
    server.close()
  })
  return `http://127.0.0.1:${server.address().port}/`
}

const serveJson = (t, { delayMs = 0 } = {}) =>
  serve(t, async (req, res) => {
    await delay(delayMs)
    res.setHeader('content-type', 'application/json; charset=utf-8')
    res.end(JSON.stringify(ITEMS))
  })

const withResponseText = (goto, readText) => {
  const patch = response => {
    const text = response.text.bind(response)
    response.text = () => readText(text)
    return response
  }
  const patched = async (page, { waitUntilAuto, ...opts }) => {
    if (waitUntilAuto) {
      return goto(page, {
        ...opts,
        waitUntilAuto: (page, { response, ...rest }) =>
          waitUntilAuto(page, { ...rest, response: patch(response) })
      })
    }
    const result = await goto(page, opts)
    patch(result.response)
    return result
  }
  return Object.assign(patched, goto)
}

const holdPastStep = async text => {
  await delay(PAST_STEP_MS)
  return text()
}

const shoot = async (t, url, { readText = text => text(), ...opts } = {}) => {
  const browserless = await getBrowserContext(t, { retry: 0 })
  return browserless.withPage(
    (page, goto) => () =>
      createScreenshot({ goto: withResponseText(goto, readText) })(page)(url, {
        adblock: false,
        codeScheme: 'dracula',
        colorScheme: 'light',
        timeout: TIMEOUT_MS,
        viewport: VIEWPORT,
        ...opts
      })
  )()
}

const readCorner = async image => {
  const { data, info } = await sharp(image).raw().toBuffer({ resolveWithObject: true })
  const offset = ((info.height - 10) * info.width + info.width - 10) * info.channels
  return { corner: [...data.subarray(offset, offset + 3)], width: info.width, height: info.height }
}

const CLIP = { x: 100, y: 50, width: 300, height: 200 }

const CAPTURES = {
  viewport: { opts: {}, size: VIEWPORT },
  'full page': { opts: { fullPage: true } },
  clip: { opts: { clip: CLIP }, size: CLIP },
  'element only the themed page has': { opts: { element: '#screenshot pre' } },
  'element the raw page has too': { opts: { element: 'pre' } }
}

const CAPTURES_BY_WAIT = { auto: Object.keys(CAPTURES), load: ['viewport', 'full page'] }

for (const [waitUntil, names] of Object.entries(CAPTURES_BY_WAIT)) {
  for (const name of names) {
    const { opts, size } = CAPTURES[name]
    test(`a theme slower than one step reaches the ${name} capture with waitUntil ${waitUntil}`, async t => {
      const url = await serveJson(t)

      const image = await shoot(t, url, { ...opts, waitUntil, readText: holdPastStep })

      const { corner, width, height } = await readCorner(image)
      t.deepEqual(corner, DRACULA_BACKGROUND)
      if (size) t.deepEqual({ width, height }, { width: size.width, height: size.height })
      else t.true(width === VIEWPORT.width && height >= VIEWPORT.height)
    })
  }
}

test('an unknown theme answers the raw page', async t => {
  const url = await serveJson(t)
  const { corner } = await readCorner(await shoot(t, url, { codeScheme: 'missing-theme' }))
  t.deepEqual(corner, RAW_BACKGROUND)
})

test('an unknown theme does not matter on an HTML page', async t => {
  const url = await serve(t, (req, res) => {
    res.setHeader('content-type', 'text/html')
    res.end('<!doctype html><html><body style="background: rgb(1, 2, 3)">hello</body></html>')
  })
  const { corner } = await readCorner(await shoot(t, url, { codeScheme: 'missing-theme' }))
  t.deepEqual(corner, [1, 2, 3])
})

test('a body Chrome no longer holds answers the raw page', async t => {
  const url = await serveJson(t)
  const readText = async () => {
    throw new Error('Request content was evicted from inspector cache')
  }
  const { corner } = await readCorner(await shoot(t, url, { readText }))
  t.deepEqual(corner, RAW_BACKGROUND)
})

for (const waitUntil of ['auto', 'load']) {
  for (const fullPage of [false, true]) {
    test(`a theme that never arrives answers the raw page before the timeout, navigation included, with waitUntil ${waitUntil} and fullPage ${fullPage}`, async t => {
      const url = await serveJson(t, { delayMs: STEP_MS * 5 })
      const started = performance.now()

      const image = await shoot(t, url, {
        waitUntil,
        fullPage,
        readText: () => new Promise(() => {})
      })

      t.true(performance.now() - started < TIMEOUT_MS)
      t.deepEqual((await readCorner(image)).corner, RAW_BACKGROUND)
    })
  }
}

test('a user style that never loads holds the themed page for one step only', async t => {
  const styleUrl = await serve(t, () => {})
  const url = await serveJson(t)
  const started = performance.now()

  const image = await shoot(t, url, { styles: [`${styleUrl}style.css`] })

  t.true(performance.now() - started < LOAD_BUDGET_MS)
  t.deepEqual((await readCorner(image)).corner, DRACULA_BACKGROUND)
})

const SLOW_FONT_MS = 1000

const serveSlowFont = async t => {
  const font = { isServed: false }
  font.url = await serve(t, async (req, res) => {
    await delay(SLOW_FONT_MS)
    res.setHeader('access-control-allow-origin', '*')
    res.setHeader('content-type', 'font/woff2')
    res.end('font')
    font.isServed = true
  })
  return font
}

for (const waitUntil of ['auto', 'load']) {
  test(`the themed page waits for its web font with waitUntil ${waitUntil}`, async t => {
    const url = await serveJson(t)
    const font = await serveSlowFont(t)
    const styles = [
      `@font-face{font-family:late;src:url(${font.url})} code *{font-family:late!important}`
    ]

    await shoot(t, url, { styles, waitUntil, readText: holdPastStep })

    t.true(font.isServed)
  })
}

const jsonResponse = ({ headers, text = async () => '{"hello":"world"}' } = {}) => ({
  headers: () => ({ 'content-type': 'application/json', ...headers }),
  text,
  url: () => 'https://example.com'
})

const shootFake = (goto, page) =>
  createScreenshot({ goto })(page)('https://example.com', { animations: true, waitUntil: 'load' })

test('the themed page is written before anything on it is measured', async t => {
  const goto = createGoto({ response: jsonResponse() })
  const page = createPage()

  await shootFake(goto, page)

  t.deepEqual(page.evaluated.slice(0, 3), [
    'writePrettyHtml',
    'document.fonts.ready',
    'scanViewportImages'
  ])
})

test('a theme whose time ran out neither holds the capture nor touches the page', async t => {
  let isRead = false
  let isReadOnCapture
  const goto = createGoto({
    action: 200,
    response: jsonResponse({
      headers: { 'content-security-policy': "default-src 'none'" },
      text: async () => {
        await delay(300)
        isRead = true
        return '{"hello":"world"}'
      }
    })
  })
  goto.timeouts.base = () => 0
  const touched = []
  const page = createPage({
    goto: async url => touched.push(url),
    pageFunctions: { writePrettyHtml: () => touched.push('write') },
    screenshot: async () => {
      isReadOnCapture = isRead
      return Buffer.from('shot')
    }
  })

  await shootFake(goto, page)
  await delay(300)

  t.false(isReadOnCapture)
  t.true(isRead)
  t.deepEqual(touched, [])
})

const captureDuringWrite = async ({ write, headers, navigate = async () => {} }) => {
  const goto = createGoto({ action: 200, response: jsonResponse({ headers }) })
  goto.timeouts.base = () => 0
  let isWritten = false
  let isWrittenOnCapture
  const page = createPage({
    goto: navigate,
    pageFunctions: {
      writePrettyHtml: async () => {
        await write()
        isWritten = true
      }
    },
    screenshot: async () => {
      isWrittenOnCapture = isWritten
      return Buffer.from('shot')
    }
  })

  await shootFake(goto, page)
  return isWrittenOnCapture
}

const PAST_EVERY_BUDGET_MS = 600
const REQUEST_TIMEOUT_MS = 8000

test('a write in flight when the time runs out lands before the capture', async t => {
  t.true(await captureDuringWrite({ write: () => delay(PAST_EVERY_BUDGET_MS) }))
})

test('a CSP navigation in flight when the time runs out ends written before the capture', async t => {
  t.true(
    await captureDuringWrite({
      headers: { 'content-security-policy': "default-src 'none'" },
      navigate: () => delay(PAST_EVERY_BUDGET_MS),
      write: async () => {}
    })
  )
})

const PROTOCOL_TIMEOUT_MESSAGE = 'Runtime.callFunctionOn timed out'
const THEME_BUDGET_MS = 1500
const REJECTION_MS = { within: 0, after: THEME_BUDGET_MS * 2 }

const withThemeBudget = (goto, milliseconds) =>
  Object.assign((...args) => goto(...args), goto, {
    timeouts: { ...goto.timeouts, base: () => milliseconds }
  })

const shootBrokenCsp = async (t, { navigateToBlank, waitUntil, themeBudgetMs }) => {
  const url = await serve(t, (req, res) => {
    res.setHeader('content-type', 'application/json')
    res.setHeader('content-security-policy', "default-src 'none'")
    res.end(JSON.stringify(ITEMS))
  })
  const browserless = await getBrowserContext(t, { retry: 0 })
  const sent = { captures: 0 }

  sent.run = browserless.withPage(
    (page, goto) => () => {
      const navigate = page.goto.bind(page)
      page.goto = (target, opts) =>
        target === 'about:blank' ? navigateToBlank() : navigate(target, opts)
      const client = page._client()
      const send = client.send.bind(client)
      client.send = (method, params) => {
        if (method === 'Page.captureScreenshot') sent.captures++
        return send(method, params)
      }
      const budgeted = themeBudgetMs === undefined ? goto : withThemeBudget(goto, themeBudgetMs)
      return createScreenshot({ goto: budgeted })(page)(url, {
        adblock: false,
        codeScheme: 'dracula',
        timeout: REQUEST_TIMEOUT_MS,
        waitUntil
      })
    },
    { timeout: REQUEST_TIMEOUT_MS }
  )()

  return sent
}

for (const waitUntil of ['auto', 'load']) {
  test(`a theme write that never settles fails the request without capturing, with waitUntil ${waitUntil}`, async t => {
    const sent = await shootBrokenCsp(t, {
      waitUntil,
      navigateToBlank: () => new Promise(() => {})
    })

    await t.throwsAsync(sent.run, { code: 'EBRWSRTIMEOUT' })
    t.is(sent.captures, 0)
  })

  for (const [moment, waitMs] of Object.entries(REJECTION_MS)) {
    test(`a started theme write that fails ${moment} its budget fails the capture, with waitUntil ${waitUntil}`, async t => {
      const sent = await shootBrokenCsp(t, {
        waitUntil,
        themeBudgetMs: moment === 'after' ? THEME_BUDGET_MS : undefined,
        navigateToBlank: async () => {
          await delay(waitMs)
          throw new Error(PROTOCOL_TIMEOUT_MESSAGE)
        }
      })

      await t.throwsAsync(sent.run, { message: new RegExp(PROTOCOL_TIMEOUT_MESSAGE) })
      t.is(sent.captures, 0)
    })
  }
}

test('a capture without a theme does not read the theme budget', async t => {
  const goto = createGoto({ response: jsonResponse() })
  delete goto.timeouts.base

  await t.notThrowsAsync(
    createScreenshot({ goto })(createPage())('https://example.com', {
      codeScheme: false,
      waitUntil: 'load'
    })
  )
})

test('a navigation that spent the whole budget still leaves the theme one step', async t => {
  const goto = createGoto({
    action: 1000,
    response: jsonResponse({
      text: async () => {
        await delay(100)
        return '{"hello":"world"}'
      }
    })
  })
  goto.timeouts.base = () => 0
  let isThemed = false
  let isThemedOnCapture
  const page = createPage({
    pageFunctions: {
      writePrettyHtml: () => {
        isThemed = true
      }
    },
    screenshot: async () => {
      isThemedOnCapture = isThemed
      return Buffer.from('shot')
    }
  })

  await shootFake(goto, page)

  t.true(isThemedOnCapture)
})
