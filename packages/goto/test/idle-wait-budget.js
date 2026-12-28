'use strict'

const { runServer, getBrowserContext } = require('@browserless/test')
const { default: test } = require('ava')

const createGoto = require('..')

const TIMEOUT = 12000
const { timeouts } = createGoto({ timeout: TIMEOUT })
const BUDGET = timeouts.base(TIMEOUT)
const GOTO_TIMEOUT = timeouts.goto(BUDGET)
const LOAD_HOLD = 4000
const ROOMY_TIMEOUT = 90000
const TIMER_GRANULARITY = 10

const busyPage = `<html><body><h1>busy</h1><script>
  addEventListener('DOMContentLoaded', () => {
    const hang = index => fetch('/never?' + index).catch(() => hang(index))
    for (let index = 0; index < 3; index++) hang(index)
  })
</script><img src="/subresource"></body></html>`

const busyServer = async (t, { loadHold }) => {
  const pending = []
  const holds = []
  const visit = {}
  t.teardown(() => {
    holds.forEach(clearTimeout)
    pending.forEach(res => res.destroy())
  })
  const url = await runServer(t, ({ req, res }) => {
    if (req.url === '/') {
      visit.startedAt = performance.now()
      res.setHeader('content-type', 'text/html')
      return res.end(busyPage)
    }
    pending.push(res)
    if (req.url === '/subresource' && loadHold !== undefined) {
      holds.push(setTimeout(() => res.end(), loadHold))
    }
  })
  return { url, visit }
}

const navigate = async (t, { loadHold, ...opts }) => {
  const { url, visit } = await busyServer(t, { loadHold })
  const browserless = await getBrowserContext(t)

  return browserless.withPage((page, goto) => async () => {
    visit.calledAt = performance.now()
    const { response } = await goto(page, { url, timeout: TIMEOUT, adblock: false, ...opts })
    const elapsed = performance.now() - visit.startedAt
    return { status: response?.status(), elapsed, calledAt: visit.calledAt }
  })()
}

const idleTimeoutOf = async (t, opts) => {
  let idleTimeout
  let waitedAt
  const { status, calledAt } = await navigate(t, {
    ...opts,
    waitUntilAuto: (page, idle) => {
      waitedAt = performance.now()
      idleTimeout = idle.timeout
    }
  })
  return { status, idleTimeout, sinceCall: waitedAt - calledAt }
}

test('the network idle wait gets the navigation timeout again by default', async t => {
  const { status, elapsed } = await navigate(t, { loadHold: LOAD_HOLD })

  t.is(status, 200)
  t.true(elapsed >= LOAD_HOLD + GOTO_TIMEOUT, `${elapsed}`)
})

test('`waitUntilAuto` gets the navigation timeout by default, however long `load` took', async t => {
  const { idleTimeout } = await idleTimeoutOf(t, { loadHold: LOAD_HOLD })

  t.is(idleTimeout, GOTO_TIMEOUT)
})

test('`idleWaitInBudget` ends the network idle wait with the navigation budget', async t => {
  const { status, elapsed } = await navigate(t, { loadHold: LOAD_HOLD, idleWaitInBudget: true })

  t.is(status, 200)
  t.true(elapsed < LOAD_HOLD + GOTO_TIMEOUT, `${elapsed}`)
})

test('`idleWaitInBudget` gives `waitUntilAuto` the time left', async t => {
  const { idleTimeout, sinceCall } = await idleTimeoutOf(t, {
    loadHold: LOAD_HOLD,
    idleWaitInBudget: true
  })

  t.true(idleTimeout >= Math.floor(BUDGET - sinceCall), `${idleTimeout} ${sinceCall}`)
  t.true(Number.isInteger(idleTimeout), `${idleTimeout}`)
  t.true(idleTimeout > 0 && idleTimeout <= BUDGET - LOAD_HOLD + TIMER_GRANULARITY, `${idleTimeout}`)
})

test('`idleWaitInBudget` never waits longer than without it', async t => {
  const { idleTimeout } = await idleTimeoutOf(t, {
    loadHold: 0,
    idleWaitInBudget: true,
    timeout: ROOMY_TIMEOUT
  })

  t.is(idleTimeout, timeouts.goto(timeouts.base(ROOMY_TIMEOUT)))
})

test('`idleWaitInBudget` counts the steps between the navigation and the wait', async t => {
  const { idleTimeout } = await idleTimeoutOf(t, {
    loadHold: 0,
    idleWaitInBudget: true,
    waitForTimeout: BUDGET
  })

  t.is(idleTimeout, 1)
})

test('`idleWaitInBudget` applies to an `html` navigation too', async t => {
  const { idleTimeout } = await idleTimeoutOf(t, {
    html: '<h1>inline</h1>',
    idleWaitInBudget: true,
    waitForTimeout: BUDGET
  })

  t.is(idleTimeout, 1)
})

test('`idleWaitInBudget` leaves a late `load` almost nothing to wait', async t => {
  const { status, elapsed } = await navigate(t, { idleWaitInBudget: true })

  t.is(status, undefined)
  t.true(elapsed < 1.5 * GOTO_TIMEOUT, `${elapsed}`)
})

test('`idleWaitInBudget` composes with `keepLateResponse`', async t => {
  const { status, idleTimeout } = await idleTimeoutOf(t, {
    idleWaitInBudget: true,
    keepLateResponse: true
  })

  t.is(status, 200)
  t.true(
    idleTimeout > 0 && idleTimeout <= BUDGET - GOTO_TIMEOUT + TIMER_GRANULARITY,
    `${idleTimeout}`
  )
})
