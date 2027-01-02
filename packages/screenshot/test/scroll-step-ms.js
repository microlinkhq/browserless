'use strict'

const { getBrowserContext, runServer } = require('@browserless/test')
const { default: test } = require('ava')

const { createCapture } = require('..')

const TIMEOUT = 30000
const VIEWPORT = { width: 1280, height: 800 }
const STEP_PX = Math.floor(VIEWPORT.height * 0.95)
const SECTION_PX = 400
const SECTIONS = 50
const HEIGHT = SECTION_PX * SECTIONS
const STEPS = Math.ceil(HEIGHT / STEP_PX)
const DEFAULT_STEP_MS = 50
const SHORT_STEP_MS = 25
const LONG_STEP_MS = 150
const TIMER_SLACK_MS = 5
const STRIPES = 'repeating-linear-gradient(0deg,#c84,#c84 40px,#26c 40px,#26c 80px)'

const LOADERS = {
  'an IntersectionObserver': `
    const observer = new IntersectionObserver(entries => {
      for (const { isIntersecting, target } of entries) if (isIntersecting) load(target)
    })
    for (const section of sections) observer.observe(section)`,
  'a scroll listener': `
    addEventListener('scroll', () => {
      for (const section of sections) {
        const { top, bottom } = section.getBoundingClientRect()
        if (top < innerHeight && bottom > 0) load(section)
      }
    })`
}

const pageOf = loader => `<!doctype html>
<html>
  <body style="margin:0;background:${STRIPES}">
    ${`<div class="section" style="height:${SECTION_PX}px"></div>`.repeat(SECTIONS)}
    <script>
      const sections = document.querySelectorAll('.section')
      const load = section => { section.dataset.loaded = true }
      window.steps = []
      addEventListener('scroll', () => {
        const last = window.steps.at(-1)
        if (!last || scrollY > last.top) window.steps.push({ top: scrollY, at: performance.now() })
      })
      ${loader}
    </script>
  </body>
</html>`

const capture = async (t, opts, loader = LOADERS['an IntersectionObserver']) => {
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(pageOf(loader))
  })
  const browserless = await getBrowserContext(t)
  const minDurations = []
  const page = await browserless.withPage((page, goto) => async () => {
    await createCapture(goto).prepare(page, url, {
      adblock: false,
      fullPage: true,
      timeout: TIMEOUT,
      viewport: VIEWPORT,
      waitUntil: 'load',
      beforeScroll: ({ minDuration }) => minDurations.push(minDuration),
      ...opts
    })
    return page.evaluate(() => ({
      loaded: document.querySelectorAll('[data-loaded]').length,
      waits: window.steps.slice(1).map(({ at }, index) => at - window.steps[index].at)
    }))
  })()
  return { ...page, minDurations: [...new Set(minDurations)] }
}

const notReadyAtFirst = () => {
  let checks = 0
  return () => checks++ > 0
}

const SCROLLS = {
  'the full scroll': () => ({}),
  'the scroll of a page that is not ready': () => ({
    waitUntil: 'auto',
    isPageReady: notReadyAtFirst()
  })
}

for (const [name, optsOf] of Object.entries(SCROLLS)) {
  test(`scrollStepMs is the wait after each step of ${name}`, async t => {
    const { minDurations, waits } = await capture(t, { scrollStepMs: LONG_STEP_MS, ...optsOf() })
    const median = waits.toSorted((a, b) => a - b)[Math.floor(waits.length / 2)]

    t.true(median >= LONG_STEP_MS - TIMER_SLACK_MS, `${median}ms`)
    t.deepEqual(minDurations, [STEPS * LONG_STEP_MS])
  })

  test(`without scrollStepMs ${name} waits 50ms after each step`, async t => {
    const { minDurations } = await capture(t, optsOf())

    t.deepEqual(minDurations, [STEPS * DEFAULT_STEP_MS])
  })
}

for (const [name, loader] of Object.entries(LOADERS)) {
  test(`a shorter scrollStepMs loads every section behind ${name}`, async t => {
    const { loaded, minDurations } = await capture(t, { scrollStepMs: SHORT_STEP_MS }, loader)

    t.is(loaded, SECTIONS)
    t.deepEqual(minDurations, [STEPS * SHORT_STEP_MS])
  })
}
