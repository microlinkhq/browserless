'use strict'

const { runServer, getBrowserContext } = require('@browserless/test')
const { TimeoutError } = require('p-timeout')
const { default: test } = require('ava')

const adblock = require('../src/adblock')
const dismiss = require('../src/dismiss')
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

for (const idleWaitInBudget of [false, true]) {
  test(`\`postLoadInBudget\` ends the network idle wait in time to flatten the shadow DOM, \`idleWaitInBudget: ${idleWaitInBudget}\``, async t => {
    const { status, elapsed, html } = await navigate(t, neverIdlePage, {
      postLoadInBudget: true,
      idleWaitInBudget
    })

    t.is(status, 200)
    t.true(html.includes(SHADOW_TEXT))
    t.true(elapsed <= BUDGET + TOLERANCE, `${elapsed}`)
  })
}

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

test('`idleWaitInBudget` alone leaves the shadow DOM flattening nothing', async t => {
  const idleTimeout = await idleTimeoutOf(t, {
    postLoadInBudget: false,
    idleWaitInBudget: true,
    flattenShadowDOM: true
  })

  t.true(idleTimeout > BUDGET - CALLER_WAIT - ACTION_TIMEOUT, `${idleTimeout}`)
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

const stepsPage = `<html><body style="margin:0"><button onclick="document.body.dataset.clicked = 'true'">go</button>
<div style="height:4000px"></div><footer>end</footer>${shadowHost}</body></html>`

const replaceMethod = (t, target, method, wrap) => {
  const original = target[method]
  t.teardown(() => {
    target[method] = original
  })
  target[method] = wrap(original)
}

const spyOnConsentSteps = t => {
  const calls = []
  const spy = (target, method) =>
    replaceMethod(t, target, method, original => (page, ...args) => {
      calls.push({ page, method })
      return original(page, ...args)
    })
  spy(adblock, 'runAutoConsent')
  spy(adblock, 'waitForConsent')
  spy(dismiss, 'run')
  return page => calls.filter(call => call.page === page).map(call => call.method)
}

const openPage = async t => {
  const browserless = await getBrowserContext(t)
  const page = await browserless.page()
  t.teardown(() => page.close())
  return page
}

const spendBudgetOnNavigation = (t, page) => {
  const now = performance.now.bind(performance)
  const setContent = page.setContent.bind(page)
  let spent = 0
  t.teardown(() => {
    delete performance.now
  })
  performance.now = () => now() + spent
  page.setContent = (...args) => {
    spent = BUDGET
    return setContent(...args)
  }
}

const postLoadStepsRun = async (t, goto, { onPage = () => {}, ...opts }) => {
  const consentStepsOf = spyOnConsentSteps(t)
  const page = await openPage(t)
  onPage(page)

  await goto(page, {
    url: 'about:blank',
    html: stepsPage,
    mediaType: 'print',
    modules: 'window.moduleRan = true',
    scripts: 'window.scriptRan = true',
    styles: 'body { --styled: true }',
    click: 'button',
    scroll: 'footer',
    flattenShadowDOM: true,
    ...opts
  })

  const observed = await page.evaluate(() => ({
    mediaType: window.matchMedia('print').matches,
    modules: window.moduleRan === true,
    scripts: window.scriptRan === true,
    styles: window.getComputedStyle(document.body).getPropertyValue('--styled') === 'true',
    click: document.body.dataset.clicked === 'true',
    scroll: window.scrollY > 0
  }))

  return {
    ...observed,
    animations: (await countDisabledAnimations(page)) > 0,
    flattenShadowDOM: (await page.content()).includes(SHADOW_TEXT),
    consent: consentStepsOf(page).sort()
  }
}

const EVERY_STEP = {
  animations: true,
  mediaType: true,
  modules: true,
  scripts: true,
  styles: true,
  click: true,
  scroll: true,
  flattenShadowDOM: true,
  consent: ['run', 'runAutoConsent', 'waitForConsent']
}

const NO_STEP = {
  animations: false,
  mediaType: false,
  modules: false,
  scripts: false,
  styles: false,
  click: false,
  scroll: false,
  flattenShadowDOM: false,
  consent: []
}

test.serial('`postLoadInBudget` runs every post-load step while budget is left', async t => {
  const steps = await postLoadStepsRun(t, createGoto({ timeout: ROOMY_TIMEOUT }), {
    postLoadInBudget: true
  })

  t.deepEqual(steps, EVERY_STEP)
})

test.serial('`postLoadInBudget` skips every post-load step with no budget left', async t => {
  const steps = await postLoadStepsRun(t, createGoto({ timeout: TIMEOUT }), {
    postLoadInBudget: true,
    onPage: page => spendBudgetOnNavigation(t, page)
  })

  t.deepEqual(steps, NO_STEP)
})

test.serial(
  '`postLoadInBudget` caps a hung step at the action timeout while budget is left',
  async t => {
    const page = await openPage(t)
    replaceMethod(
      t,
      dismiss,
      'run',
      run =>
        (target, ...args) =>
          target === page ? new Promise(() => {}) : run(target, ...args)
    )
    const startedAt = performance.now()

    await createGoto({ timeout: TIMEOUT })(page, {
      url: 'about:blank',
      html: stepsPage,
      postLoadInBudget: true
    })
    const elapsed = performance.now() - startedAt

    t.true(elapsed < BUDGET / 2, `${elapsed}`)
  }
)

for (const postLoadInBudget of [false, true]) {
  test.serial(
    `every post-load step runs without a timeout to budget, \`postLoadInBudget: ${postLoadInBudget}\``,
    async t => {
      const steps = await postLoadStepsRun(t, createGoto({}), { postLoadInBudget })

      t.deepEqual(steps, EVERY_STEP)
    }
  )
}

test('`inject` rejects, rather than throws, on a value it cannot inject', async t => {
  const injection = createGoto.inject({}, { scripts: 1 })

  await t.throwsAsync(injection, { instanceOf: TypeError })
})
