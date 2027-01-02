'use strict'

const fs = require('node:fs/promises')
const { mkdir, mkdtemp, readFile, rm, symlink } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')

const { runServer, getBrowserContext } = require('@browserless/test')
const { PDFParse } = require('pdf-parse')
const { default: test } = require('ava')

const {
  CONTEXT_DESTROYED,
  createGoto,
  createPage,
  images,
  withNavigation
} = require('@browserless/test/fake')

const {
  claimOutputPath,
  publishOutput,
  publishedPathCount,
  resolveOutputPath
} = require('@browserless/screenshot')

const createPdf = require('..')

const COMPLETE_SCROLL = { hasOverflow: true, pageHeight: 5000, viewport: 800, scrolledPx: 4200 }

const probeSequence = shots => {
  let calls = 0
  const screenshot = async () => {
    const shot = shots[Math.min(calls++, shots.length - 1)]
    if (shot instanceof Error) throw shot
    return shot
  }
  screenshot.calls = () => calls
  return screenshot
}

const scrollRecorder = (order, scroll) => ({
  waitForDomStability: () => {
    order.push('scroll')
    return { status: 'idle' }
  },
  ...(scroll ? { scrollDocument: () => scroll } : {})
})

test('waitUntil auto re-waits a white page and prints the final pdf once', async t => {
  const { white, red } = await images()
  let pdfCalls = 0
  const screenshot = probeSequence([white, red])
  const page = createPage({ screenshot, pdf: async () => Buffer.from(`pdf-${++pdfCalls}`) })
  const goto = createGoto({ action: 500, loadTimeout: 5000 })

  const buffer = await createPdf({ goto })(page)('https://example.com', { timeout: 500 })

  t.deepEqual(buffer, Buffer.from('pdf-1'))
  t.is(screenshot.calls(), 2)
  t.is(goto.waits.length, 1)
  t.true(goto.waits.every(opts => opts.credit === false))
})

test('the readiness probe is a cheap viewport jpeg that writes no file, even for a transparent pdf', async t => {
  const { red } = await images()
  const probes = []
  const printed = []
  const page = createPage({
    screenshot: async opts => {
      probes.push(opts)
      return red
    },
    pdf: async opts => {
      printed.push(opts)
      return Buffer.from('pdf')
    }
  })

  const dir = await mkdtemp(join(tmpdir(), `pdf-${process.pid}-probe-`))
  t.teardown(() => rm(dir, { recursive: true, force: true }))
  const filepath = join(dir, 'out.pdf')
  await createPdf({ goto: createGoto({ action: 500 }) })(page)('https://example.com', {
    timeout: 500,
    omitBackground: true,
    path: filepath
  })

  t.deepEqual(probes, [
    {
      format: 'jpeg',
      optimizeForSpeed: true,
      fromSurface: true,
      quality: 30,
      captureBeyondViewport: false
    }
  ])
  t.deepEqual(
    page.sent.map(({ method }) => method),
    ['Page.captureScreenshot']
  )
  t.is(printed[0].omitBackground, true)
  t.is(printed[0].path, undefined)
  t.is(await readFile(filepath, 'utf8'), 'pdf')
})

test('a ready page is scrolled as a full document before printing', async t => {
  const order = []
  const page = createPage({
    pageFunctions: scrollRecorder(order),
    pdf: async () => {
      order.push('pdf')
      return Buffer.from('pdf')
    }
  })

  await createPdf({ goto: createGoto({ action: 500 }) })(page)('https://example.com', {
    timeout: 500
  })

  t.true(order.includes('scroll'))
  t.is(order.at(-1), 'pdf')
})

test('retries pdf generation when navigation destroys the execution context', async t => {
  let pdfCalls = 0
  const page = createPage({
    pdf: async () => {
      if (pdfCalls++ === 0) throw new Error(CONTEXT_DESTROYED)
      return Buffer.from('pdf-ok')
    }
  })
  const goto = createGoto({ action: 500 })

  const buffer = await createPdf({ goto })(page)('https://example.com', { timeout: 500 })

  t.deepEqual(buffer, Buffer.from('pdf-ok'))
  t.is(pdfCalls, 2)
  t.is(goto.waits.length, 1)
})

test('a navigation retry expands the overflow of the document it prints', async t => {
  const order = []
  let pdfCalls = 0
  const page = createPage({
    pageFunctions: { expandTallestScroller: () => order.push('expand') },
    pdf: async () => {
      order.push('pdf')
      if (pdfCalls++ === 0) throw new Error(CONTEXT_DESTROYED)
      return Buffer.from('pdf-ok')
    }
  })

  await createPdf({ goto: createGoto({ action: 500 }) })(page)('https://example.com', {
    timeout: 500
  })

  const printing = order.slice(order.indexOf('pdf') - 1)
  t.deepEqual(printing, ['expand', 'pdf', 'expand', 'pdf'])
})

test('a probe that keeps racing a navigation gives up within the action budget', async t => {
  const page = createPage({ screenshot: probeSequence([new Error(CONTEXT_DESTROYED)]) })
  const goto = createGoto({ action: 1000, loadTimeout: 20000 })

  const start = Date.now()
  await t.throwsAsync(createPdf({ goto })(page)('https://example.com', { timeout: 1000 }), {
    message: /Execution context was destroyed/
  })
  t.true(Date.now() - start < 1600)
})

test('dialogs are dismissed while preparing and printing, then released', async t => {
  const { red } = await images()
  let dismissed = 0
  const dialog = { dismiss: async () => dismissed++ }
  const page = createPage({
    screenshot: async () => {
      page.listeners.get('dialog')(dialog)
      return red
    },
    pdf: async () => {
      page.listeners.get('dialog')(dialog)
      return Buffer.from('pdf')
    }
  })

  await createPdf({ goto: createGoto({ action: 500 }) })(page)('https://example.com', {
    timeout: 500
  })

  t.is(dismissed, 2)
  t.false(page.listeners.has('dialog'))
})

test('pdf readiness is budgeted by the load timeout goto hands to waitUntilAuto', async t => {
  const { white, red } = await images()
  const screenshot = probeSequence([white, white, white, white, white, red])
  const page = createPage({ screenshot })
  const goto = createGoto({ action: 100, loadTimeout: 5000, waitUntilAutoDelay: 100 })

  await createPdf({ goto })(page)('https://example.com', { timeout: 100 })

  t.is(screenshot.calls(), 6)
})

test('a spent load timeout still settles the pdf for the step budget', async t => {
  const page = createPage({ settles: false })
  const goto = createGoto({ action: 300, loadTimeout: 1 })

  await createPdf({ goto })(page)('https://example.com', { timeout: 300 })

  t.true(page.evaluated.filter(name => name === 'readViewport').length > 1)
})

test('without a load timeout the pdf settles for the step budget', async t => {
  const page = createPage({ settles: false })
  const goto = createGoto({ action: 300 })

  const start = Date.now()
  await createPdf({ goto })(page)('https://example.com', { timeout: 300 })

  t.true(Date.now() - start < 2000)
})

test('an on-screen image that never decodes holds a pdf for the step budget, not the load budget', async t => {
  const page = createPage({
    pageFunctions: {
      scanViewportImages: shouldDecode => (shouldDecode ? new Promise(() => {}) : false)
    }
  })
  const goto = createGoto({ action: 300, loadTimeout: 20000 })

  const start = Date.now()
  await createPdf({ goto })(page)('https://example.com', { timeout: 300 })

  t.true(Date.now() - start < 2000)
})

test('a navigation on the probe after a full idle wait still prints the pdf', async t => {
  const { white, red } = await images()
  const screenshot = probeSequence([white, new Error(CONTEXT_DESTROYED), red])
  const goto = createGoto({ action: 1500 })
  let idleWaits = 0
  goto.waitUntilAuto = async (page, { timeout }) => {
    if (idleWaits++ === 0) await new Promise(resolve => setTimeout(resolve, timeout))
  }

  const buffer = await createPdf({ goto })(createPage({ screenshot }))('https://example.com', {
    timeout: 1500
  })

  t.deepEqual(buffer, Buffer.from('pdf'))
  t.is(screenshot.calls(), 3)
})

test('the full document is scrolled after goto returns, where the shadow DOM is flattened', async t => {
  const order = []
  const page = createPage({ pageFunctions: scrollRecorder(order) })
  const goto = withNavigation(createGoto({ action: 500 }), () => order.push('flatten'))

  await createPdf({ goto })(page)('https://example.com', { timeout: 500 })

  t.is(order[0], 'flatten')
  t.true(order.includes('scroll'))
})

test('a completed hydrate scroll is not repeated once the document is already loaded', async t => {
  const { white, red } = await images()
  const order = []
  const page = createPage({
    screenshot: probeSequence([white, red]),
    pageFunctions: scrollRecorder(order, COMPLETE_SCROLL)
  })
  const goto = withNavigation(createGoto({ action: 500, loadTimeout: 5000 }), () =>
    order.push('goto')
  )

  await createPdf({ goto })(page)('https://example.com', { timeout: 5000 })

  const gotoAt = order.indexOf('goto')
  t.is(order.slice(0, gotoAt).filter(event => event === 'scroll').length, 2)
  t.false(order.slice(gotoAt + 1).includes('scroll'))
})

test('flattening after a completed hydrate scroll still scrolls the flattened document', async t => {
  const { white, red } = await images()
  const order = []
  const page = createPage({
    screenshot: probeSequence([white, red]),
    pageFunctions: scrollRecorder(order, COMPLETE_SCROLL)
  })
  const goto = withNavigation(createGoto({ action: 500, loadTimeout: 5000 }), () =>
    order.push('flatten')
  )

  await createPdf({ goto })(page)('https://example.com', {
    timeout: 5000,
    flattenShadowDOM: true
  })

  const flattenAt = order.indexOf('flatten')
  t.true(flattenAt > 0)
  t.true(order.slice(flattenAt + 1).includes('scroll'))
})

test('waitUntil load scrolls the full document before printing', async t => {
  const order = []
  const screenshot = probeSequence([])
  const page = createPage({
    screenshot,
    pageFunctions: scrollRecorder(order),
    pdf: async () => {
      order.push('pdf')
      return Buffer.from('pdf')
    }
  })

  await createPdf({ goto: createGoto({ action: 500 }) })(page)('https://example.com', {
    timeout: 500,
    waitUntil: 'load'
  })

  t.is(screenshot.calls(), 0)
  t.true(order.includes('scroll'))
  t.is(order.at(-1), 'pdf')
})

test('a pending on-screen image keeps the pdf probe from counting as ready', async t => {
  let imageReads = 0
  const screenshot = probeSequence([(await images()).red])
  const page = createPage({
    screenshot,
    pageFunctions: { scanViewportImages: () => ++imageReads === 2 }
  })

  await createPdf({ goto: createGoto({ action: 500 }) })(page)('https://example.com', {
    timeout: 500
  })

  t.is(screenshot.calls(), 2)
})

test('element and codeScheme are not part of preparing a pdf', async t => {
  let textReads = 0
  const seen = []
  const response = {
    headers: () => ({ 'content-type': 'application/json' }),
    text: async () => {
      textReads += 1
      return '{"hello":"world"}'
    }
  }
  const goto = withNavigation(createGoto({ action: 500, response }), opts => seen.push(opts))

  const buffer = await createPdf({ goto })(createPage())('https://example.com', {
    timeout: 500,
    element: '#main',
    codeScheme: 'atom-dark'
  })

  t.deepEqual(buffer, Buffer.from('pdf'))
  t.is(textReads, 0)
  t.false(seen.some(opts => Object.hasOwn(opts, 'element')))
})

test('pdf.prepare and pdf.render still print in two steps', async t => {
  const page = createPage()
  const pdf = createPdf({ goto: createGoto({ action: 500 }) })

  const prepared = await pdf.prepare(page, 'https://example.com', { timeout: 500 })
  const buffer = await pdf.render(page, { timeout: 500 })

  t.true(prepared.isReady)
  t.deepEqual(buffer, Buffer.from('pdf'))
  t.false(page.listeners.has('dialog'))
})

test('a pdf does not snapshot offscreen iframes onto the document', async t => {
  const { red } = await images()
  const element = {
    evaluate: async fn => {
      if (fn.name === 'readContentBox') return { x: 4, y: 800, width: 4, height: 4 }
      if (fn.name === 'scrollToFirstRow') return true
      throw new Error(`unexpected evaluate ${fn.name}`)
    },
    contentFrame: async () => ({
      isolatedRealm: () => ({
        evaluate: async fn => fn.name === 'nextPaint'
      })
    })
  }
  let clips = 0
  const page = createPage({
    screenshot: async opts => {
      if (opts.clip) clips += 1
      return red
    },
    pdf: async () => Buffer.from('%PDF-1.4')
  })
  const evaluate = page.mainFrame().isolatedRealm().evaluate
  page.mainFrame = () => ({
    isolatedRealm: () => ({
      evaluate,
      evaluateHandle: async () => ({
        getProperties: async () =>
          new Map([['0', { asElement: () => element, dispose: async () => {} }]]),
        dispose: async () => {}
      })
    })
  })
  const buffer = await createPdf({ goto: createGoto({ action: 500 }) })(page)(
    'https://example.com',
    {
      timeout: 500
    }
  )
  t.deepEqual(buffer, Buffer.from('%PDF-1.4'))
  t.is(clips, 0)
})

test('a page that finishes rendering after load is printed finished', async t => {
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(`<!DOCTYPE html>
<html>
<body style="margin:0;font:16px sans-serif">
  <main id="main" aria-busy="true">
    <div class="skeleton" style="height:400px;margin:24px;background:#e5e5e5;border-radius:8px"></div>
  </main>
  <div style="height:2000px"></div>
  <script>
    window.addEventListener('load', () => setTimeout(() => {
      const main = document.getElementById('main')
      main.removeAttribute('aria-busy')
      main.innerHTML = '<article><h1>Finished article</h1><p>The content the reader came for.</p></article>'
    }, 800))
  </script>
</body>
</html>`)
  })

  const browserless = await getBrowserContext(t)
  const page = await browserless.page()
  t.teardown(() => page.close())

  let printedText
  const pdf = page.pdf.bind(page)
  page.pdf = async opts => {
    printedText = await page.evaluate(() => document.body.innerText)
    return pdf(opts)
  }

  const buffer = await createPdf({ goto: browserless.goto })(page)(url, { timeout: 15000 })

  t.true(buffer.length > 0)
  t.true(printedText.includes('Finished article'))
})

test('a pdf retried after a navigation prints the expanded document', async t => {
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(`<!DOCTYPE html>
<html>
<body style="margin:0">
  <div id="scroller" style="height:400px;overflow-y:auto">
    <div style="height:3000px;background:linear-gradient(#c00,#00c)">tall content</div>
  </div>
</body>
</html>`)
  })

  const browserless = await getBrowserContext(t)
  const page = await browserless.page()
  t.teardown(() => page.close())

  let attempts = 0
  let printedOverflow
  const pdf = page.pdf.bind(page)
  page.pdf = async opts => {
    if (attempts++ === 0) {
      await page.reload()
      throw new Error(CONTEXT_DESTROYED)
    }
    printedOverflow = await page.evaluate(
      () => window.getComputedStyle(document.getElementById('scroller')).overflowY
    )
    return pdf(opts)
  }

  const buffer = await createPdf({ goto: browserless.goto })(page)(url, { timeout: 15000 })

  t.true(buffer.length > 0)
  t.is(attempts, 2)
  t.is(printedOverflow, 'visible')
})

test('a frozen path still prints to the resolved file', async t => {
  const dir = await mkdtemp(join(tmpdir(), `pdf-${process.pid}-`))
  t.teardown(() => rm(dir, { recursive: true, force: true }))
  const real = join(dir, 'real')
  await mkdir(real)
  const link = join(dir, 'link')
  await symlink(real, link)
  const requested = join(link, 'out.pdf')
  const opts = Object.freeze({ path: requested, timeout: 500 })
  let seen
  const page = createPage({
    pdf: async options => {
      seen = options.path
      return Buffer.from('pdf')
    }
  })

  await createPdf({ goto: createGoto({ action: 500 }) }).render(page, opts)

  t.is(opts.path, requested)
  t.is(seen, undefined)
  t.is(await readFile(join(real, 'out.pdf'), 'utf8'), 'pdf')
})

test('an older pdf does not overwrite a newer one', async t => {
  const dir = await mkdtemp(join(tmpdir(), `pdf-${process.pid}-race-`))
  t.teardown(() => rm(dir, { recursive: true, force: true }))
  const filepath = join(dir, 'out.pdf')
  let releaseOlder
  const olderHeld = new Promise(resolve => {
    releaseOlder = resolve
  })
  let olderWaiting
  const olderIsWaiting = new Promise(resolve => {
    olderWaiting = resolve
  })
  let older = true
  const page = createPage({
    pdf: async () => {
      if (older) {
        older = false
        olderWaiting()
        await olderHeld
        return Buffer.from('older')
      }
      return Buffer.from('newer')
    }
  })
  const render = createPdf({ goto: createGoto({ action: 500 }) }).render
  const first = render(page, { path: filepath, timeout: 500 })
  await olderIsWaiting
  await render(page, { path: filepath, timeout: 500 })
  releaseOlder()
  await first
  t.is(await readFile(filepath, 'utf8'), 'newer')
})

test('a pdf whose path cannot be resolved releases its reservation', async t => {
  const dir = await mkdtemp(join(tmpdir(), `pdf-${process.pid}-denied-`))
  t.teardown(() => rm(dir, { recursive: true, force: true }))
  const filepath = join(dir, 'out.pdf')
  const destination = await resolveOutputPath(filepath)
  const before = publishedPathCount()
  const realRealpath = fs.realpath
  fs.realpath = async () => {
    const error = new Error('EACCES')
    error.code = 'EACCES'
    throw error
  }
  try {
    const error = await createPdf({ goto: createGoto({ action: 500 }) })(createPage())(
      'https://example.com',
      { path: filepath, timeout: 500 }
    ).then(
      () => null,
      reason => reason
    )
    t.is(error.code, 'EACCES')
  } finally {
    fs.realpath = realRealpath
  }
  await publishOutput(destination, Buffer.from('a'), claimOutputPath(destination))
  t.true(publishedPathCount() <= before)
})

test('a pdf claims its file before navigation', async t => {
  const dir = await mkdtemp(join(tmpdir(), `pdf-${process.pid}-nav-`))
  t.teardown(() => rm(dir, { recursive: true, force: true }))
  const filepath = join(dir, 'out.pdf')
  let releaseNavigation
  const navigationHeld = new Promise(resolve => {
    releaseNavigation = resolve
  })
  let navigationWaiting
  const navigationIsWaiting = new Promise(resolve => {
    navigationWaiting = resolve
  })
  const goto = createGoto({ action: 500 })
  const run = goto.run
  let stalled = false
  goto.run = async options => {
    if (!stalled) {
      stalled = true
      navigationWaiting()
      await navigationHeld
    }
    return run(options)
  }
  const older = createPage({
    pdf: async () => Buffer.from('older')
  })
  const pdf = createPdf({ goto })
  const first = pdf(older)('https://example.com', { path: filepath, timeout: 500 })
  await navigationIsWaiting
  await pdf.render(
    createPage({
      pdf: async () => Buffer.from('newer')
    }),
    { path: filepath, timeout: 500 }
  )
  releaseNavigation()
  await first
  t.is(await readFile(filepath, 'utf8'), 'newer')
})

test('a document whose CSP sandbox disables scripts is printed', async t => {
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/plain')
    res.setHeader(
      'content-security-policy',
      "default-src 'none'; style-src 'unsafe-inline'; sandbox"
    )
    res.end("module.exports = n => typeof n === 'number'\n")
  })

  const browserless = await getBrowserContext(t)
  const page = await browserless.page()
  t.teardown(() => page.close())

  const buffer = await createPdf({ goto: browserless.goto })(page)(url, { timeout: 15000 })

  t.is(Buffer.from(buffer).subarray(0, 5).toString(), '%PDF-')
})

const VIEWER_TEXT = 'The document the reader asked for.'
const HEADER_TEXT = 'Always on the page.'

const HIDDEN_WHEN_PRINTED = `<!DOCTYPE html>
<html>
<head><style>@media print { .viewer { opacity: 0 } }</style></head>
<body style="margin:0;font:16px sans-serif">
  <p>${HEADER_TEXT}</p>
  <canvas id="canvas" width="1024" height="480"></canvas>
  <main class="viewer"><p>${VIEWER_TEXT}</p></main>
  <script>
    const context = document.getElementById('canvas').getContext('2d')
    context.fillStyle = '#c00'
    context.fillRect(0, 0, 1024, 480)
  </script>
</body>
</html>`

const printedText = async buffer => {
  const parser = new PDFParse({ data: buffer })
  try {
    return (await parser.getText()).text
  } finally {
    await parser.destroy()
  }
}

const viewerPage = async t => {
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(HIDDEN_WHEN_PRINTED)
  })

  const browserless = await getBrowserContext(t)
  const page = await browserless.page()
  t.teardown(() => page.isClosed() || page.close())

  return { url, page, pdf: createPdf({ goto: browserless.goto }) }
}

test('a pdf with mediaType screen keeps screen styles after the settle probe detaches its session', async t => {
  const { url, page, pdf } = await viewerPage(t)

  const buffer = await pdf(page)(url, { mediaType: 'screen', timeout: 15000 })

  t.true((await printedText(buffer)).includes(VIEWER_TEXT))
})

test('pdf.prepare and pdf.render keep mediaType screen after the settle probe detaches its session', async t => {
  const { url, page, pdf } = await viewerPage(t)
  const opts = { mediaType: 'screen', timeout: 15000 }

  await pdf.prepare(page, url, opts)
  const buffer = await pdf.render(page, opts)

  t.true((await printedText(buffer)).includes(VIEWER_TEXT))
})

test('pdf.render keeps mediaType after the caller detaches a session', async t => {
  const { url, page, pdf } = await viewerPage(t)
  const opts = { mediaType: 'screen', timeout: 15000 }
  await pdf.prepare(page, url, opts)
  const session = await page.createCDPSession()
  await session.detach()

  const buffer = await pdf.render(page, opts)

  t.true((await printedText(buffer)).includes(VIEWER_TEXT))
})

test('a pdf without mediaType still prints with print styles', async t => {
  const { url, page, pdf } = await viewerPage(t)

  const text = await printedText(await pdf(page)(url, { timeout: 15000 }))

  t.true(text.includes(HEADER_TEXT))
  t.false(text.includes(VIEWER_TEXT))
})

test('pdf.render without mediaType keeps the media type already emulated on the page', async t => {
  const { url, page, pdf } = await viewerPage(t)
  await page.goto(url)
  await page.emulateMediaType('screen')

  const buffer = await pdf.render(page)

  t.true((await printedText(buffer)).includes(VIEWER_TEXT))
})

test('a mediaType Chrome cannot emulate is ignored, as goto ignores it', async t => {
  const { url, page, pdf } = await viewerPage(t)

  const text = await printedText(await pdf(page)(url, { mediaType: 'tv', timeout: 15000 }))

  t.true(text.includes(HEADER_TEXT))
  t.false(text.includes(VIEWER_TEXT))
})

test('rendering a closed page with mediaType rejects as it does without one', async t => {
  const { page, pdf } = await viewerPage(t)
  await page.close()

  const { message } = await t.throwsAsync(pdf.render(page))

  await t.throwsAsync(pdf.render(page, { mediaType: 'screen' }), { message })
})
