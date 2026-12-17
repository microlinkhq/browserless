'use strict'

const { default: test } = require('ava')

const createScreenshot = require('..')
const { CONTEXT_DESTROYED, createGoto, createPage, images } = require('@browserless/test/fake')

const ACTION_BUDGET = 100
const SCROLL_BUDGET = 5000

const expansionsAtCapture = async opts => {
  const { red } = await images()
  let expansions
  const page = createPage({
    screenshot: async () => {
      expansions = page.evaluated.filter(name => name === 'expandTallestScroller').length
      return red
    }
  })
  const goto = createGoto({ action: ACTION_BUDGET })
  await createScreenshot({ goto })(page)('https://example.com', { codeScheme: false, ...opts })
  return expansions
}

test('a viewport capture never expands overflow scrollers', async t => {
  t.is(await expansionsAtCapture({ waitUntil: 'load' }), 0)
  t.is(await expansionsAtCapture({ waitUntil: 'auto' }), 0)
})

test('a full page capture expands overflow scrollers once more before the shot', async t => {
  t.is(await expansionsAtCapture({ waitUntil: 'load', fullPage: true }), 2)
  t.is(await expansionsAtCapture({ waitUntil: 'auto', fullPage: true }), 2)
})

test('a full page capture of a page that never became ready is not expanded', async t => {
  t.is(
    await expansionsAtCapture({ waitUntil: 'auto', fullPage: true, isPageReady: () => false }),
    0
  )
})

const retryBudget = async opts => {
  const { red } = await images()
  let failed = false
  const page = createPage({
    screenshot: async ({ fullPage }) => {
      if (Boolean(fullPage) === Boolean(opts.fullPage) && !failed) {
        failed = true
        throw new Error(CONTEXT_DESTROYED)
      }
      return red
    }
  })
  const goto = createGoto()
  goto.timeouts = { postNavigationStep: () => ACTION_BUDGET, goto: () => SCROLL_BUDGET }
  await createScreenshot({ goto })(page)('https://example.com', { codeScheme: false, ...opts })
  return goto.waits.at(-1).timeout
}

test('a capture retried after a navigation waits inside the action budget', async t => {
  const timeout = await retryBudget({ waitUntil: 'load' })
  t.true(timeout > 0 && timeout <= ACTION_BUDGET, `${timeout}`)
})

test('an auto full page capture retried after a navigation waits inside the scroll budget', async t => {
  const timeout = await retryBudget({ waitUntil: 'auto', fullPage: true })
  t.true(timeout > ACTION_BUDGET && timeout <= SCROLL_BUDGET, `${timeout}`)
})

const watchOffscreenPaint = page => {
  const seen = []
  const evaluate = page.mainFrame().isolatedRealm().evaluate
  page.mainFrame = () => ({
    isolatedRealm: () => ({
      evaluate,
      evaluateHandle: async () => {
        seen.push(page.evaluated.filter(name => name === 'expandTallestScroller').length)
        return { getProperties: async () => new Map(), dispose: async () => {} }
      }
    })
  })
  return seen
}

for (const waitUntil of ['auto', 'load']) {
  test(`a viewport capture does not paint offscreen frames (${waitUntil})`, async t => {
    const page = createPage()
    const seen = watchOffscreenPaint(page)
    const goto = createGoto({ action: ACTION_BUDGET })
    await createScreenshot({ goto })(page)('https://example.com', { codeScheme: false, waitUntil })
    t.deepEqual(seen, [])
  })

  test(`a full page capture paints offscreen frames after overflow is expanded (${waitUntil})`, async t => {
    const page = createPage()
    const seen = watchOffscreenPaint(page)
    const goto = createGoto({ action: ACTION_BUDGET })
    await createScreenshot({ goto })(page)('https://example.com', {
      codeScheme: false,
      fullPage: true,
      waitUntil
    })
    t.deepEqual(seen, [2])
  })
}

test('a full page capture that never became ready does not paint offscreen frames', async t => {
  const page = createPage()
  const seen = watchOffscreenPaint(page)
  const goto = createGoto({ action: ACTION_BUDGET })
  await createScreenshot({ goto })(page)('https://example.com', {
    codeScheme: false,
    fullPage: true,
    waitUntil: 'auto',
    isPageReady: () => false
  })
  t.deepEqual(seen, [])
})

test('a full page capture paints offscreen frames again after a navigation retry', async t => {
  const { red } = await images()
  let failed = false
  const page = createPage({
    screenshot: async () => {
      if (!failed) {
        failed = true
        throw new Error(CONTEXT_DESTROYED)
      }
      return red
    }
  })
  const seen = watchOffscreenPaint(page)
  const goto = createGoto()
  goto.timeouts = { postNavigationStep: () => ACTION_BUDGET, goto: () => SCROLL_BUDGET }
  await createScreenshot({ goto })(page)('https://example.com', {
    codeScheme: false,
    fullPage: true,
    waitUntil: 'load'
  })
  t.deepEqual(seen, [2, 3])
})
