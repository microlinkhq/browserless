'use strict'

const vm = require('vm')
const { getBrowserContext, runServer } = require('@browserless/test')
const { default: test } = require('ava')

const createScreenshot = require('..')
const { evaluateIsolated } = require('../src/evaluate-isolated')
const {
  minScrollDuration,
  prepareFullDocument,
  tryHydrateScroll,
  waitForDomStability
} = require('../src/prepare-full-document')
const { CONTEXT_DESTROYED, createGoto, createPage } = require('@browserless/test/fake')

test('prepareFullDocument tolerates navigation during the scroll', async t => {
  const navigating = async () => {
    throw new Error(CONTEXT_DESTROYED)
  }
  const page = createPage({
    mainFrame: () => ({ isolatedRealm: () => ({ evaluate: navigating }) })
  })

  const result = await prepareFullDocument(page, { goto: createGoto(), timeout: 1000 })
  t.is(result.expanded, false)
  t.is(result.scrolled, false)
  t.true(typeof result.duration === 'number')
})

const hydrateWith = scroll =>
  tryHydrateScroll(createPage({ pageFunctions: { scrollDocument: () => scroll } }), 2000)

test('a hydrate scroll counts only when it reached the document end', async t => {
  const scroll = { hasOverflow: true, pageHeight: 4000, viewport: 800 }
  t.false((await hydrateWith({ ...scroll, scrolledPx: 800 })).hydrated)
  t.true((await hydrateWith({ ...scroll, scrolledPx: 3200 })).hydrated)
  t.false((await hydrateWith({ ...scroll, hasOverflow: false, scrolledPx: 4000 })).hydrated)
})

test('a hydrate scroll is skipped when too little budget is left', async t => {
  const page = createPage()
  const result = await tryHydrateScroll(page, 1000)
  t.false(result.hydrated)
  t.false(page.evaluated.includes('scrollDocument'))
})

test('prepareFullDocument scrolls the document unless a hydrate scroll already did', async t => {
  const scrolling = ['measureOverflowHeight', 'scrollDocument']

  const fresh = createPage()
  t.is((await prepareFullDocument(fresh, { goto: createGoto(), timeout: 1000 })).scrolled, false)
  t.true(scrolling.every(name => fresh.evaluated.includes(name)))

  const hydrated = createPage()
  const result = await prepareFullDocument(hydrated, {
    goto: createGoto(),
    timeout: 1000,
    scrolled: true
  })
  t.is(result.scrolled, true)
  t.false(scrolling.some(name => hydrated.evaluated.includes(name)))
  t.true(hydrated.evaluated.includes('expandTallestScroller'))
})

test('prepareFullDocument returns to the top after consent', async t => {
  const order = []
  const sandbox = {
    window: {
      scrollY: 2500,
      scrollTo (x, y) {
        this.scrollY = y
      }
    }
  }
  const evaluate = async fn => {
    const source = Function.prototype.toString.call(fn)
    if (source.includes('scrollTo(0, 0)') && !source.includes('scrollBy')) {
      order.push('scroll')
      vm.runInNewContext(`(${source})()`, sandbox)
    }
    return false
  }
  const page = {
    evaluate,
    on: () => {},
    off: () => {},
    waitForNetworkIdle: async () => {},
    mainFrame: () => ({ isolatedRealm: () => ({ evaluate }) })
  }
  const goto = {
    timeouts: {
      postNavigationStep: () => 222,
      goto: () => 1000
    },
    waitForConsent: async (waited, opts) => {
      order.push('consent')
      t.is(waited, page)
      t.is(opts.timeout, 222)
      t.is(opts.detectFor, 0)
    }
  }

  await prepareFullDocument(page, { goto, timeout: 1000, scrolled: true })

  t.deepEqual(order, ['consent', 'scroll'])
  t.is(sandbox.window.scrollY, 0)
})

const INNER_HEIGHT = 800

const consentWindow = async scenario => {
  const sandbox = {
    window: { innerHeight: INNER_HEIGHT, scrollY: 0, scrollTo () {} },
    document: {}
  }
  let value
  let thrown = false
  let detectFor
  const evaluate = async (fn, minPx) => {
    if (scenario === 'throws') throw new Error('context destroyed')
    const source = Function.prototype.toString.call(fn)
    if (!source.startsWith('function isScrollLocked')) return false
    const inner = sandbox.window.innerHeight
    const documentElement = { scrollHeight: scenario === 'tall-root' ? inner + 2 : inner + 1 }
    const body = {
      scrollHeight: scenario === 'short-body' ? inner + minPx : inner + minPx + 1
    }
    sandbox.document.documentElement = documentElement
    sandbox.document.body = scenario === 'no-body' ? null : body
    sandbox.document.scrollingElement = scenario === 'no-scrolling-element' ? null : documentElement
    try {
      value = vm.runInNewContext(`(${source})(${minPx})`, sandbox)
      return value
    } catch (error) {
      thrown = true
      throw error
    }
  }
  const page = {
    on: () => {},
    off: () => {},
    waitForNetworkIdle: async () => {},
    mainFrame: () => ({ isolatedRealm: () => ({ evaluate }) })
  }
  const goto = {
    timeouts: { postNavigationStep: () => 1000, goto: () => 1000 },
    waitForConsent: async (_page, opts) => {
      detectFor = opts.detectFor
    }
  }
  await prepareFullDocument(page, { goto, timeout: 1000, scrolled: true })
  return { value, thrown, detectFor }
}

test('a viewport-sized root with a taller body asks for the longer detection window', async t => {
  const result = await consentWindow('locked')
  t.false(result.thrown)
  t.true(result.value)
  t.is(result.detectFor, 750)
})

test('a root one pixel past the slack is not scroll-locked', async t => {
  const result = await consentWindow('tall-root')
  t.false(result.thrown)
  t.false(result.value)
  t.is(result.detectFor, 0)
})

test('a body only as tall as the overflow minimum is not scroll-locked', async t => {
  const result = await consentWindow('short-body')
  t.false(result.thrown)
  t.false(result.value)
  t.is(result.detectFor, 0)
})

test('a document with no body is not scroll-locked', async t => {
  const result = await consentWindow('no-body')
  t.false(result.thrown)
  t.false(result.value)
  t.is(result.detectFor, 0)
})

test('a document without a scrolling element uses the document element', async t => {
  const result = await consentWindow('no-scrolling-element')
  t.false(result.thrown)
  t.true(result.value)
  t.is(result.detectFor, 750)
})

test('a scroll-lock check that throws keeps the normal detection window', async t => {
  const result = await consentWindow('throws')
  t.is(result.detectFor, 0)
})

const SANDBOX_OVERFLOW_HTML = `<!doctype html>
<html>
<body style="margin:0">
  <div id="scroller" style="height:400px;overflow-y:auto">
    <div style="height:3000px;background:linear-gradient(#c00,#00c)">tall</div>
  </div>
</body>
</html>`

const openHiddenPage = async (t, url) => {
  const browserless = await getBrowserContext(t)
  const page = await browserless.page()
  t.teardown(() => page.close())
  if (url) await page.goto(url, { waitUntil: 'load' })
  const foreground = await page.browserContext().newPage()
  t.teardown(() => !foreground.isClosed() && foreground.close())
  await foreground.goto('about:blank')
  t.is(await page.evaluate(() => document.visibilityState), 'hidden')
  return { page, foreground, goto: browserless.goto }
}

test('prepareFullDocument expands a hidden CSP sandbox overflow document', async t => {
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.setHeader('content-security-policy', 'sandbox')
    res.end(SANDBOX_OVERFLOW_HTML)
  })
  const { page, goto } = await openHiddenPage(t, url)

  const result = await prepareFullDocument(page, { goto, timeout: 10000 })

  t.true(result.expanded)
  const overflow = await page.$eval('#scroller', el => window.getComputedStyle(el).overflowY)
  t.is(overflow, 'visible')
})

test('prepareFullDocument completes on a short hidden CSP sandbox document', async t => {
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/plain')
    res.setHeader(
      'content-security-policy',
      "default-src 'none'; style-src 'unsafe-inline'; sandbox"
    )
    res.end("module.exports = n => typeof n === 'number'\n")
  })
  const { page, goto } = await openHiddenPage(t, url)

  const result = await prepareFullDocument(page, { goto, timeout: 6000 })

  t.false(result.expanded)
  t.true(result.duration < 5000)
})

test('a fullPage screenshot captures a CSP sandbox document', async t => {
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.setHeader('content-security-policy', 'sandbox')
    res.end(SANDBOX_OVERFLOW_HTML)
  })
  const browserless = await getBrowserContext(t)
  const page = await browserless.page()
  t.teardown(() => page.close())

  const buffer = await createScreenshot({ goto: browserless.goto })(page)(url, {
    fullPage: true,
    timeout: 10000,
    adblock: false,
    codeScheme: false
  })

  t.true(buffer.length > 0)
})

test('waitForDomStability resolves on the shorter of idle and timeout while hidden', async t => {
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.setHeader('content-security-policy', 'sandbox')
    res.end('<!doctype html><html><body>quiet</body></html>')
  })
  const { page } = await openHiddenPage(t, url)

  const idleStarted = Date.now()
  const idle = await evaluateIsolated(page, waitForDomStability, { idle: 50, timeout: 2000 })
  t.is(idle.status, 'idle')
  t.true(Date.now() - idleStarted < 1000)

  const timeoutStarted = Date.now()
  const timedOut = await evaluateIsolated(page, waitForDomStability, { idle: 2000, timeout: 50 })
  t.is(timedOut.status, 'timeout')
  t.true(Date.now() - timeoutStarted < 1000)
})

test('a timed-out hidden nudge cancels its pending animation frame', async t => {
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.setHeader('content-security-policy', 'sandbox')
    res.end('<!doctype html><html><body style="margin:0;height:4000px">tall</body></html>')
  })
  const { page, foreground, goto } = await openHiddenPage(t)
  const client = page._client()
  const send = client.send.bind(client)
  let revealed = false
  client.send = async (method, ...args) => {
    if (method === 'Page.captureScreenshot' && !revealed) {
      revealed = true
      t.is(await evaluateIsolated(page, () => document.visibilityState), 'hidden')
      await evaluateIsolated(page, () => window.scrollTo(0, 1000))
      await foreground.close()
    }
    return send(method, ...args)
  }

  await createScreenshot({ goto })(page)(url, {
    timeout: 10000,
    adblock: false,
    codeScheme: false
  })

  t.is(await evaluateIsolated(page, () => window.scrollY), 1000)
})

const SCROLL_TIMEOUT = 60000
const TALL = { height: 76000, viewport: 800 }

const preparing = (pageFunctions, beforeScroll, opts) => {
  const page = createPage({ pageFunctions })
  const prepared = prepareFullDocument(page, {
    goto: createGoto({ action: SCROLL_TIMEOUT }),
    timeout: SCROLL_TIMEOUT,
    beforeScroll,
    ...opts
  })
  return { page, prepared }
}

test('minScrollDuration charges one 50ms step for each 95% of the viewport', t => {
  t.is(minScrollDuration({ height: 7600, viewport: 800 }, SCROLL_TIMEOUT), 500)
  t.is(minScrollDuration({ height: 7601, viewport: 800 }, SCROLL_TIMEOUT), 550)
  t.is(minScrollDuration({ height: 1900, viewport: 200 }, SCROLL_TIMEOUT), 500)
  t.is(minScrollDuration({ height: 10, viewport: 1 }, SCROLL_TIMEOUT), 500)
})

test('minScrollDuration never passes the time the scroll is given', t => {
  t.is(minScrollDuration({ height: 10_000_000, viewport: 800 }, 10000), 9750)
  t.is(minScrollDuration({ height: 10_000_000, viewport: 800 }, 100), 90)
})

test('beforeScroll gets the overflow height and the fastest scroll before the scroll starts', async t => {
  const calls = []
  const { page, prepared } = preparing({ measureOverflowHeight: () => TALL }, info =>
    calls.push({ ...info, scrolled: page.evaluated.includes('scrollDocument') })
  )

  await prepared

  t.deepEqual(calls, [{ height: 76000, minDuration: 5000, scrolled: false }])
  t.true(page.evaluated.includes('scrollDocument'))
})

test('a beforeScroll that throws stops the prepare before the scroll', async t => {
  const refusal = new Error('too tall')
  const { page, prepared } = preparing({ measureOverflowHeight: () => TALL }, () => {
    throw refusal
  })

  t.is(await t.throwsAsync(prepared), refusal)
  t.false(page.evaluated.includes('scrollDocument'))
})

test('beforeScroll is not called when a hydrate scroll already ran', async t => {
  let called = false
  const { prepared } = preparing(
    { measureOverflowHeight: () => TALL },
    () => {
      called = true
    },
    { scrolled: true }
  )

  await prepared

  t.false(called)
})

test('beforeScroll is not called when the overflow height cannot be read', async t => {
  let called = false
  const { page, prepared } = preparing(
    {
      measureOverflowHeight: () => {
        throw new Error(CONTEXT_DESTROYED)
      }
    },
    () => {
      called = true
    }
  )

  await prepared

  t.false(called)
  t.true(page.evaluated.includes('scrollDocument'), 'the scroll runs as before')
})

test('an async beforeScroll that rejects stops the prepare before the scroll', async t => {
  const refusal = new Error('too tall')
  const { page, prepared } = preparing({ measureOverflowHeight: () => TALL }, async () => {
    throw refusal
  })

  t.is(await t.throwsAsync(prepared), refusal)
  t.false(page.evaluated.includes('scrollDocument'))
})

const HYDRATE_BUDGET = 2000

const hydrating = (pageFunctions, beforeScroll, remaining = HYDRATE_BUDGET) => {
  const page = createPage({ pageFunctions })
  const hydrated = tryHydrateScroll(page, remaining, {
    beforeScroll,
    scrollTimeout: SCROLL_TIMEOUT
  })
  return { page, hydrated }
}

test('beforeScroll gets the full scroll floor before a hydrate scroll starts', async t => {
  const calls = []
  const { page, hydrated } = hydrating({ measureOverflowHeight: () => TALL }, info =>
    calls.push({ ...info, scrolled: page.evaluated.includes('scrollDocument') })
  )

  await hydrated

  t.deepEqual(calls, [{ height: 76000, minDuration: 5000, scrolled: false }])
  t.true(page.evaluated.includes('scrollDocument'))
})

test('a beforeScroll that rejects stops the hydrate scroll', async t => {
  const refusal = new Error('too tall')
  const { page, hydrated } = hydrating({ measureOverflowHeight: () => TALL }, async () => {
    throw refusal
  })

  t.is(await t.throwsAsync(hydrated), refusal)
  t.false(page.evaluated.includes('scrollDocument'))
})

test('beforeScroll is not called when there is no budget for a hydrate scroll', async t => {
  let called = false
  const { hydrated } = hydrating(
    { measureOverflowHeight: () => TALL },
    () => {
      called = true
    },
    1000
  )

  await hydrated

  t.false(called)
})

test('a hydrate scroll measures nothing without beforeScroll', async t => {
  const { page, hydrated } = hydrating({})

  await hydrated

  t.false(page.evaluated.includes('measureOverflowHeight'))
  t.true(page.evaluated.includes('scrollDocument'))
})

test('beforeScroll is not called for a page with no height', async t => {
  let called = false
  const { prepared } = preparing(
    { measureOverflowHeight: () => ({ height: 0, viewport: 800 }) },
    () => {
      called = true
    }
  )

  await prepared

  t.false(called)
})
