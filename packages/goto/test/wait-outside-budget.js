'use strict'

const { runServer, getBrowserContext } = require('@browserless/test')
const { default: test } = require('ava')

const createGoto = require('..')

const STEPS_TIMEOUT = 6000
const WAIT = 4000
const TIMEOUT = STEPS_TIMEOUT + WAIT
const { timeouts } = createGoto({ timeout: STEPS_TIMEOUT })
const BUDGET = timeouts.base(STEPS_TIMEOUT)
const NAVIGATION_TIMEOUT = timeouts.goto(BUDGET)
const LONGER_NAVIGATION_TIMEOUT = timeouts.goto(timeouts.base(TIMEOUT))
const ROOMY_TIMEOUT = 30000

const LONG_WAIT = 60000
const LONG_TIMEOUT = STEPS_TIMEOUT + LONG_WAIT
const LONGER_ACTION_TIMEOUT = timeouts.navigationStep(LONG_TIMEOUT)

const SHORT_WAIT = 1000
const UNBOUNDED = 10000

const REFUSED_URL = 'http://127.0.0.1:1/'
const NEVER_LOADS = '/never-loads.png'
const LATE_PAGE = `<html><body><h1>late</h1><img src="${NEVER_LOADS}"></body></html>`
const FAST_PAGE = '<html><body><h1>fast</h1></body></html>'
const SCRIPT = 'document.body.dataset.scripted = "true"'
const SCRIPTED = 'data-scripted="true"'

const HUNG_SETUP_STEP = {
  authenticate: { username: 'user', password: 'pass' },
  onPage: page => {
    page.authenticate = () => new Promise(() => {})
  }
}

const blockEventLoop = milliseconds =>
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds)

const navigate = async (t, body, { onPage = () => {}, html, ...opts } = {}) => {
  const pending = []
  t.teardown(() => pending.forEach(res => res.destroy()))
  const url = await runServer(t, ({ req, res }) => {
    if (req.url !== '/' || !body) return pending.push(res)
    res.setHeader('content-type', 'text/html')
    res.end(body)
  })
  const browserless = await getBrowserContext(t)

  return browserless.withPage(
    (page, goto) => async () => {
      onPage(page)
      let idleTimeout
      const startedAt = performance.now()
      const { response } = await goto(page, {
        url,
        html: html?.replace(NEVER_LOADS, new URL(NEVER_LOADS, url)),
        adblock: false,
        keepLateResponse: true,
        timeout: TIMEOUT,
        waitForTimeout: WAIT,
        waitUntilAuto: async (page, { timeout }) => {
          idleTimeout = timeout
        },
        ...opts
      })
      const elapsed = performance.now() - startedAt
      return {
        response,
        status: response?.status(),
        elapsed,
        idleTimeout,
        html: await page.content()
      }
    },
    { timeout: ROOMY_TIMEOUT }
  )()
}

test('a longer `timeout` also gives a late `load` longer by default', async t => {
  const { status, elapsed } = await navigate(t, LATE_PAGE)

  t.is(status, 200)
  t.true(elapsed >= LONGER_NAVIGATION_TIMEOUT + WAIT, `${elapsed}`)
})

test('`waitOutsideBudget` gives a late `load` the time left without the wait', async t => {
  const { status, elapsed } = await navigate(t, LATE_PAGE, { waitOutsideBudget: true })

  t.is(status, 200)
  t.true(elapsed >= NAVIGATION_TIMEOUT + WAIT, `${elapsed}`)
  t.true(elapsed < LONGER_NAVIGATION_TIMEOUT + WAIT, `${elapsed}`)
})

test('`waitOutsideBudget` gives a setup step the time left without the wait', async t => {
  const { status, elapsed } = await navigate(t, undefined, {
    url: REFUSED_URL,
    ...HUNG_SETUP_STEP,
    timeout: LONG_TIMEOUT,
    waitForTimeout: LONG_WAIT,
    waitOutsideBudget: true
  })

  t.is(status, undefined)
  t.true(elapsed < LONGER_ACTION_TIMEOUT, `${elapsed}`)
})

test('`waitOutsideBudget` counts the wait against no budget', async t => {
  const { elapsed, html } = await navigate(t, FAST_PAGE, {
    postLoadInBudget: true,
    scripts: SCRIPT,
    waitOutsideBudget: true
  })

  t.true(elapsed >= WAIT, `${elapsed}`)
  t.true(html.includes(SCRIPTED))
})

test('`waitOutsideBudget` leaves the network idle wait its time', async t => {
  const { idleTimeout } = await navigate(t, FAST_PAGE, {
    idleWaitInBudget: true,
    waitOutsideBudget: true
  })

  t.true(idleTimeout > 1, `${idleTimeout}`)
  t.true(idleTimeout <= NAVIGATION_TIMEOUT, `${idleTimeout}`)
})

test('`waitOutsideBudget` leaves the network idle wait its time when the wait ends late', async t => {
  const { elapsed, idleTimeout } = await navigate(t, FAST_PAGE, {
    onPage: page =>
      page.once('load', () => setTimeout(blockEventLoop, WAIT / 2, WAIT / 2 + BUDGET)),
    idleWaitInBudget: true,
    waitOutsideBudget: true
  })

  t.true(elapsed >= WAIT + BUDGET, `${elapsed}`)
  t.true(idleTimeout > 1, `${idleTimeout}`)
})

test('`waitOutsideBudget` skips the wait when no document came, and adds no time for it', async t => {
  const { status, elapsed, idleTimeout } = await navigate(t, undefined, {
    idleWaitInBudget: true,
    waitOutsideBudget: true
  })

  t.is(status, undefined)
  t.true(elapsed < NAVIGATION_TIMEOUT + WAIT, `${elapsed}`)
  t.true(idleTimeout <= BUDGET - NAVIGATION_TIMEOUT, `${idleTimeout}`)
})

test('a page with no document still waits by default', async t => {
  const { status, elapsed } = await navigate(t, undefined)

  t.is(status, undefined)
  t.true(elapsed >= LONGER_NAVIGATION_TIMEOUT + WAIT, `${elapsed}`)
})

test('`waitOutsideBudget` waits on an inline document', async t => {
  const { elapsed } = await navigate(t, undefined, { html: FAST_PAGE, waitOutsideBudget: true })

  t.true(elapsed >= WAIT, `${elapsed}`)
})

test('`waitOutsideBudget` waits on an inline document with a late `load`', async t => {
  const { elapsed } = await navigate(t, undefined, { html: LATE_PAGE, waitOutsideBudget: true })

  t.true(elapsed >= NAVIGATION_TIMEOUT + WAIT, `${elapsed}`)
})

test('`waitOutsideBudget` waits on a navigation that succeeds with no response', async t => {
  const { response, elapsed } = await navigate(t, undefined, {
    url: 'about:blank',
    waitOutsideBudget: true
  })

  t.is(response, null)
  t.true(elapsed >= WAIT, `${elapsed}`)
})

test('`waitOutsideBudget` does not set aside a wait as long as the `timeout`', async t => {
  const { status, elapsed } = await navigate(t, FAST_PAGE, {
    timeout: WAIT,
    waitOutsideBudget: true
  })

  t.is(status, 200)
  t.true(elapsed >= WAIT, `${elapsed}`)
})

test('`waitOutsideBudget` still bounds a setup step when the wait takes almost all the `timeout`', async t => {
  const { elapsed } = await navigate(t, FAST_PAGE, {
    ...HUNG_SETUP_STEP,
    timeout: SHORT_WAIT + 3,
    waitForTimeout: SHORT_WAIT,
    waitOutsideBudget: true
  })

  t.true(elapsed < UNBOUNDED, `${elapsed}`)
})

test('`waitOutsideBudget` still bounds the idle wait when the wait takes almost all the `timeout`', async t => {
  const { idleTimeout } = await navigate(t, FAST_PAGE, {
    timeout: SHORT_WAIT + 0.5,
    waitForTimeout: SHORT_WAIT,
    waitOutsideBudget: true
  })

  t.is(idleTimeout, 1)
})

for (const waitForTimeout of [undefined, -WAIT]) {
  test(`\`waitOutsideBudget\` with \`waitForTimeout: ${waitForTimeout}\` changes no timeout`, async t => {
    const { idleTimeout } = await navigate(t, FAST_PAGE, {
      waitForTimeout,
      waitOutsideBudget: true
    })

    t.is(idleTimeout, LONGER_NAVIGATION_TIMEOUT)
  })
}
