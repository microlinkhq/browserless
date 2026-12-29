'use strict'

const { runServer, getBrowserContext } = require('@browserless/test')
const { TimeoutError } = require('p-timeout')
const { default: test } = require('ava')

const createGoto = require('..')

const TIMEOUT = 9000
const { timeouts } = createGoto({ timeout: TIMEOUT })
const BUDGET = timeouts.base(TIMEOUT)
const ACTION_TIMEOUT = timeouts.navigationStep(TIMEOUT)
const TOLERANCE = ACTION_TIMEOUT / 2
const BUSY_UNTIL = BUDGET + 2 * ACTION_TIMEOUT
const ROOMY_TIMEOUT = 30000
const CALLER_WAIT = 2000
const LOAD_HOLD = 1500

const DISABLED_ANIMATIONS = 'animation-duration: 0s'

const SHADOW_TEXT = '<p>shadow text</p>'

const shadowHost = `<x-host></x-host><script>
  document.querySelector('x-host').attachShadow({ mode: 'open' }).innerHTML = '<p>shadow ' + 'text</p>'
</script>`

const lateAndBusyPage = `<html><body><h1>late and busy</h1>${shadowHost}<script>
  addEventListener('DOMContentLoaded', () => setTimeout(() => {
    while (performance.now() < ${BUSY_UNTIL}) {}
  }))
</script><img src="/never-loads.png"></body></html>`

const neverIdlePage = `<html><body><h1>never idle</h1>${shadowHost}<script>
  addEventListener('load', () => {
    const hang = index => fetch('/never?' + index).catch(() => hang(index))
    for (let index = 0; index < 3; index++) hang(index)
  })
</script><img src="/slow.png"></body></html>`

const pageServer = async (t, body) => {
  const pending = []
  const holds = []
  const visit = {}
  t.teardown(() => {
    holds.forEach(clearTimeout)
    pending.forEach(res => res.destroy())
  })
  const url = await runServer(t, ({ req, res }) => {
    if (req.url === '/slow.png') return holds.push(setTimeout(() => res.end(), LOAD_HOLD))
    if (req.url !== '/') return pending.push(res)
    visit.startedAt = performance.now()
    res.setHeader('content-type', 'text/html')
    res.end(body)
  })
  return { url, visit }
}

const countDisabledAnimations = page =>
  page.evaluate(
    text =>
      [...document.querySelectorAll('style')].filter(style => style.textContent.includes(text))
        .length,
    DISABLED_ANIMATIONS
  )

const navigate = async (t, body, opts) => {
  const { url, visit } = await pageServer(t, body)
  const browserless = await getBrowserContext(t)

  return browserless.withPage(
    (page, goto) => async () => {
      const { response, error } = await goto(page, {
        url,
        timeout: TIMEOUT,
        flattenShadowDOM: true,
        keepLateResponse: true,
        ...opts
      })
      const elapsed = performance.now() - visit.startedAt
      const html = await page.content()
      return {
        status: response?.status(),
        error,
        elapsed,
        html,
        disabledAnimations: await countDisabledAnimations(page)
      }
    },
    { timeout: ROOMY_TIMEOUT }
  )()
}

test('the steps after a late `load` run past the navigation budget by default', async t => {
  const { status, elapsed, html } = await navigate(t, lateAndBusyPage)

  t.is(status, 200)
  t.true(elapsed > BUDGET + TOLERANCE, `${elapsed}`)
  t.true(html.includes('late and busy'))
  t.true(html.includes(SHADOW_TEXT))
})

test('`postLoadInBudget` returns the document of a late `load` within the navigation budget', async t => {
  const { status, elapsed, html } = await navigate(t, lateAndBusyPage, { postLoadInBudget: true })

  t.is(status, 200)
  t.true(elapsed <= BUDGET + TOLERANCE, `${elapsed}`)
  t.true(html.includes('late and busy'))
})

test('`postLoadInBudget` never starts a step with no budget left', async t => {
  const { html } = await navigate(t, lateAndBusyPage, { postLoadInBudget: true })

  t.false(html.includes(SHADOW_TEXT))
})

test('`postLoadInBudget` keeps the steps of a page that answers in time', async t => {
  const { status, elapsed, html, disabledAnimations } = await navigate(
    t,
    `<html><body><h1>fast</h1>${shadowHost}</body></html>`,
    { postLoadInBudget: true }
  )

  t.is(status, 200)
  t.true(elapsed < BUDGET, `${elapsed}`)
  t.true(html.includes(SHADOW_TEXT))
  t.is(disabledAnimations, 1)
})

test('`postLoadInBudget` ends the network idle wait in time to flatten the shadow DOM', async t => {
  const { status, elapsed, html } = await navigate(t, neverIdlePage, { postLoadInBudget: true })

  t.is(status, 200)
  t.true(html.includes(SHADOW_TEXT))
  t.true(elapsed <= BUDGET + TOLERANCE, `${elapsed}`)
})

const idleTimeoutOf = async (t, opts) => {
  let idleTimeout
  await navigate(t, '<html><body><h1>fast</h1></body></html>', {
    postLoadInBudget: true,
    waitForTimeout: CALLER_WAIT,
    waitUntilAuto: (page, idle) => {
      idleTimeout = idle.timeout
    },
    ...opts
  })
  return idleTimeout
}

test('`postLoadInBudget` leaves the shadow DOM flattening its action timeout', async t => {
  const withFlatten = await idleTimeoutOf(t, { flattenShadowDOM: true })
  const withoutFlatten = await idleTimeoutOf(t, { flattenShadowDOM: false })
  const left = BUDGET - CALLER_WAIT

  t.true(withFlatten <= left - ACTION_TIMEOUT, `${withFlatten}`)
  t.true(withoutFlatten > left - ACTION_TIMEOUT, `${withoutFlatten}`)
  t.true(withoutFlatten <= left, `${withoutFlatten}`)
})

test('`postLoadInBudget` counts the wait the caller asked for and reports a skipped flattening', async t => {
  const { error, html } = await navigate(t, '', {
    html: `<html><body><h1>inline</h1>${shadowHost}</body></html>`,
    postLoadInBudget: true,
    waitForTimeout: BUDGET
  })

  t.true(error instanceof TimeoutError)
  t.false(html.includes(SHADOW_TEXT))
})
