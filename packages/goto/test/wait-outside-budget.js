'use strict'

const { runServer, getBrowserContext } = require('@browserless/test')
const { default: test } = require('ava')

const createGoto = require('..')

const STEPS_TIMEOUT = 6000
const WAIT = 4000
const TIMEOUT = STEPS_TIMEOUT + WAIT
const { timeouts } = createGoto({ timeout: STEPS_TIMEOUT })
const NAVIGATION_TIMEOUT = timeouts.goto(timeouts.base(STEPS_TIMEOUT))
const LONGER_NAVIGATION_TIMEOUT = timeouts.goto(timeouts.base(TIMEOUT))
const ROOMY_TIMEOUT = 30000

const LATE_PAGE = '<html><body><h1>late</h1><img src="/never-loads.png"></body></html>'
const FAST_PAGE = '<html><body><h1>fast</h1></body></html>'
const SCRIPT = 'document.body.dataset.scripted = "true"'
const SCRIPTED = 'data-scripted="true"'

const navigate = async (t, body, opts) => {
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
      const startedAt = performance.now()
      const { response } = await goto(page, {
        url,
        adblock: false,
        keepLateResponse: true,
        timeout: TIMEOUT,
        waitForTimeout: WAIT,
        ...opts
      })
      const elapsed = performance.now() - startedAt
      return { status: response?.status(), elapsed, html: await page.content() }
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
  let idleTimeout
  await navigate(t, FAST_PAGE, {
    idleWaitInBudget: true,
    waitOutsideBudget: true,
    waitUntilAuto: async (page, { timeout }) => {
      idleTimeout = timeout
    }
  })

  t.true(idleTimeout > 1, `${idleTimeout}`)
  t.true(idleTimeout <= NAVIGATION_TIMEOUT, `${idleTimeout}`)
})

test('`waitOutsideBudget` skips the wait when no document came', async t => {
  const { status, elapsed } = await navigate(t, undefined, { waitOutsideBudget: true })

  t.is(status, undefined)
  t.true(elapsed < NAVIGATION_TIMEOUT + WAIT, `${elapsed}`)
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

test('`waitOutsideBudget` does not set aside a wait as long as the `timeout`', async t => {
  const { status, elapsed } = await navigate(t, FAST_PAGE, {
    timeout: WAIT,
    waitOutsideBudget: true
  })

  t.is(status, 200)
  t.true(elapsed >= WAIT, `${elapsed}`)
})

test('`waitOutsideBudget` without a wait changes no timeout', async t => {
  let idleTimeout
  await navigate(t, FAST_PAGE, {
    waitForTimeout: undefined,
    waitOutsideBudget: true,
    waitUntilAuto: async (page, { timeout }) => {
      idleTimeout = timeout
    }
  })

  t.is(idleTimeout, LONGER_NAVIGATION_TIMEOUT)
})
