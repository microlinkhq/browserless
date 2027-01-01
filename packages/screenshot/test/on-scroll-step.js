'use strict'

const { getBrowserContext, runServer } = require('@browserless/test')
const { CONTEXT_DESTROYED, createGoto, createPage } = require('@browserless/test/fake')
const { default: test } = require('ava')

const createScreenshot = require('..')
const {
  prepareFullDocument,
  remainingScrollDuration,
  tryHydrateScroll
} = require('../src/prepare-full-document')

const TIMEOUT = 30000
const SCROLL_TIMEOUT = 60000
const HYDRATE_MAX_SCROLL_MS = 5000
const IMAGE_EVERY_PX = 2000
const VIEWPORT_IMAGES = 5
const IMAGE_EXTENSION = '.png'
const SLOW_STEP_MS = 120
const STEPS_BEFORE_STOP = 4
const STRIPES = 'repeating-linear-gradient(0deg,#c84,#c84 40px,#26c 40px,#26c 80px)'

const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
)

const stepOf = viewport => Math.floor(viewport * 0.95)

test('remainingScrollDuration charges the rest of the scroll at the pace measured so far', t => {
  const scroll = { pageHeight: 76000, scrolledPx: 7600, viewport: 800, steps: 10, duration: 1000 }
  t.is(remainingScrollDuration(scroll, SCROLL_TIMEOUT), 9000)
  t.is(remainingScrollDuration({ ...scroll, duration: 2290 }, SCROLL_TIMEOUT), 20610)
  t.is(remainingScrollDuration({ ...scroll, pageHeight: 7601 }, SCROLL_TIMEOUT), 100)
})

test('remainingScrollDuration is zero once the scroll reached the end', t => {
  const scroll = { pageHeight: 7600, viewport: 800, steps: 10, duration: 1000 }
  t.is(remainingScrollDuration({ ...scroll, scrolledPx: 7600 }, SCROLL_TIMEOUT), 0)
  t.is(remainingScrollDuration({ ...scroll, scrolledPx: 8360 }, SCROLL_TIMEOUT), 0)
})

test('remainingScrollDuration never passes the time the scroll has left', t => {
  const scroll = { pageHeight: 76000, scrolledPx: 7600, viewport: 800, steps: 10, duration: 1000 }
  t.is(remainingScrollDuration(scroll, 5000), 4000)
  t.is(remainingScrollDuration({ ...scroll, duration: 6000 }, 5000), 0)
})

const pausedScroll = (scrolledPx, steps) => ({
  paused: true,
  pageHeight: 7600,
  viewport: 800,
  scrolledPx,
  steps,
  duration: steps * 100
})

const FINISHED_SCROLL = { hasOverflow: false, pageHeight: 7600, viewport: 800, scrolledPx: 7600 }

const scrollingInSteps = () => {
  const resumes = [pausedScroll(1520, 2), FINISHED_SCROLL]
  const pausesEachStep = []
  const pageFunctions = {
    scrollDocument: (...args) => {
      pausesEachStep.push(args.at(-1))
      return pausedScroll(760, 1)
    },
    resumeScroll: () => resumes.shift()
  }
  return { pageFunctions, pausesEachStep }
}

const preparing = (pageFunctions, opts) => {
  const page = createPage({ pageFunctions })
  const prepared = prepareFullDocument(page, {
    goto: createGoto({ action: SCROLL_TIMEOUT }),
    timeout: SCROLL_TIMEOUT,
    ...opts
  })
  return { page, prepared }
}

const countOf = (list, name) => list.filter(item => item === name).length

test('onScrollStep gets every step of the full document scroll', async t => {
  const { pageFunctions, pausesEachStep } = scrollingInSteps()
  const steps = []
  const { page, prepared } = preparing(pageFunctions, { onScrollStep: step => steps.push(step) })

  await prepared

  t.deepEqual(pausesEachStep, [true])
  t.deepEqual(steps, [
    { height: 7600, scrolled: 760, duration: 100, remainingDuration: 900 },
    { height: 7600, scrolled: 1520, duration: 200, remainingDuration: 800 }
  ])
  t.is(countOf(page.evaluated, 'resumeScroll'), 2)
})

test('a scroll without onScrollStep never pauses', async t => {
  const { pageFunctions, pausesEachStep } = scrollingInSteps()
  pageFunctions.scrollDocument = (...args) => {
    pausesEachStep.push(args.at(-1))
    return FINISHED_SCROLL
  }
  const { page, prepared } = preparing(pageFunctions)

  await prepared

  t.deepEqual(pausesEachStep, [false])
  t.false(page.evaluated.includes('resumeScroll'))
})

test('an onScrollStep that throws stops the prepare with its own error', async t => {
  const { pageFunctions } = scrollingInSteps()
  const refusal = new Error('too slow to scroll')
  const { page, prepared } = preparing(pageFunctions, {
    onScrollStep: () => {
      throw refusal
    }
  })

  t.is(await t.throwsAsync(prepared), refusal)
  t.false(page.evaluated.includes('resumeScroll'), 'the scroll is never resumed')
  t.false(page.evaluated.includes('isScrollLocked'), 'nothing runs after the stop')
})

test('an async onScrollStep that rejects on a later step stops the prepare', async t => {
  const { pageFunctions } = scrollingInSteps()
  const refusal = new Error('too slow to scroll')
  const { page, prepared } = preparing(pageFunctions, {
    onScrollStep: async ({ scrolled }) => {
      if (scrolled > 760) throw refusal
    }
  })

  t.is(await t.throwsAsync(prepared), refusal)
  t.is(countOf(page.evaluated, 'resumeScroll'), 1)
})

test('a navigation while the scroll is paused is tolerated as before', async t => {
  const { pageFunctions } = scrollingInSteps()
  pageFunctions.resumeScroll = () => {
    throw new Error(CONTEXT_DESTROYED)
  }
  let steps = 0
  const { page, prepared } = preparing(pageFunctions, {
    onScrollStep: () => {
      steps += 1
    }
  })

  const result = await prepared

  t.is(steps, 1)
  t.is(result.scrolled, false)
  t.true(page.evaluated.includes('isScrollLocked'), 'the prepare goes on after the scroll')
})

test('an onScrollStep that throws stops the hydrate scroll', async t => {
  const { pageFunctions } = scrollingInSteps()
  const refusal = new Error('too slow to scroll')
  const seen = []
  const page = createPage({ pageFunctions })

  const error = await t.throwsAsync(
    tryHydrateScroll(page, 2 * HYDRATE_MAX_SCROLL_MS + 1000, {
      scrollTimeout: SCROLL_TIMEOUT,
      onScrollStep: step => {
        seen.push(step)
        throw refusal
      }
    })
  )

  t.is(error, refusal)
  t.deepEqual(seen, [{ height: 7600, scrolled: 760, duration: 100, remainingDuration: 900 }])
})

const lazyImages = height => {
  const images = []
  for (let top = IMAGE_EVERY_PX; top < height; top += IMAGE_EVERY_PX) {
    images.push(
      `<img loading="lazy" src="/${top}${IMAGE_EXTENSION}" width="600" height="400" style="position:absolute;top:${top}px;left:0">`
    )
  }
  return images.join('')
}

const SLOW_SCROLL_SCRIPT = `<script>
  window.addEventListener('scroll', () => {
    const until = performance.now() + ${SLOW_STEP_MS}
    while (performance.now() < until) {}
  })
</script>`

const tallPage = ({ height, background, slow }) =>
  `<!doctype html><html><body style="margin:0;position:relative;height:${height}px;background:${background}">${lazyImages(
    height
  )}${slow ? SLOW_SCROLL_SCRIPT : ''}</body></html>`

const serve = async (t, { height, background = STRIPES, slow = false }) => {
  const images = new Set()
  const html = tallPage({ height, background, slow })
  const url = await runServer(t, ({ req, res }) => {
    if (req.url.endsWith(IMAGE_EXTENSION)) {
      images.add(req.url)
      res.setHeader('content-type', 'image/png')
      return res.end(PIXEL)
    }
    if (req.url !== '/') return res.writeHead(404).end()
    res.setHeader('content-type', 'text/html')
    res.end(html)
  })
  return { url, images }
}

const openPage = async (t, url) => {
  const browserless = await getBrowserContext(t)
  const page = await browserless.page()
  t.teardown(() => page.close())
  await page.goto(url, { waitUntil: 'load' })
  const viewport = await page.evaluate(() => window.innerHeight)
  return { page, goto: browserless.goto, viewport }
}

test('onScrollStep measures the pace of a page that is slow to scroll and can stop it', async t => {
  const height = 150000
  const { url, images } = await serve(t, { height, slow: true })
  const { page, goto, viewport } = await openPage(t, url)
  const refusal = new Error('too slow to scroll')
  const seen = []

  const error = await t.throwsAsync(
    prepareFullDocument(page, {
      goto,
      timeout: TIMEOUT * 2,
      onScrollStep: step => {
        seen.push(step)
        if (seen.length === STEPS_BEFORE_STOP) throw refusal
      }
    })
  )

  t.is(error, refusal)
  t.is(seen.length, STEPS_BEFORE_STOP)
  for (const { height: seenHeight, scrolled, duration, remainingDuration } of seen) {
    const stepsLeft = Math.ceil((seenHeight - scrolled) / stepOf(viewport))
    t.is(seenHeight, height)
    t.true(duration >= (scrolled / stepOf(viewport)) * SLOW_STEP_MS, `${duration}ms so far`)
    t.true(
      remainingDuration >= stepsLeft * SLOW_STEP_MS,
      `${remainingDuration}ms left for ${stepsLeft} steps`
    )
  }
  t.true(images.size < VIEWPORT_IMAGES, `the rest of the page was not scrolled (${images.size})`)
})

test('a page that scrolls fast is scrolled to the end with onScrollStep', async t => {
  const height = 40000
  const { url, images } = await serve(t, { height })
  const { page, goto, viewport } = await openPage(t, url)
  const seen = []

  await prepareFullDocument(page, {
    goto,
    timeout: TIMEOUT * 2,
    onScrollStep: step => seen.push(step)
  })

  t.is(seen.length, Math.ceil(height / stepOf(viewport)))
  t.is(seen.at(-1).remainingDuration, 0)
  t.is(images.size, Math.floor((height - 1) / IMAGE_EVERY_PX), 'the scroll loaded every image')
})

const screenshot = (browserless, url, opts) =>
  browserless.withPage(
    (page, goto) => async () =>
      createScreenshot({ goto })(page)(url, { adblock: false, fullPage: true, ...opts })
  )()

const stopAtFirstStep = seen => step => {
  seen.push(step)
  throw Object.assign(new Error('too slow to scroll'), { code: 'ETOOSLOW' })
}

test('a fullPage screenshot hands onScrollStep to the full document scroll', async t => {
  const browserless = await getBrowserContext(t)
  const { url, images } = await serve(t, { height: 150000 })
  const seen = []

  const error = await t.throwsAsync(
    screenshot(browserless, url, { timeout: TIMEOUT, onScrollStep: stopAtFirstStep(seen) })
  )

  t.is(error.code, 'ETOOSLOW')
  t.is(seen.length, 1)
  t.true(seen[0].remainingDuration > HYDRATE_MAX_SCROLL_MS, 'not the capped hydrate scroll')
  t.true(images.size < VIEWPORT_IMAGES, `the page was not scrolled (${images.size} images)`)
})

test('a page that is not ready yet hands onScrollStep to its hydrate scroll', async t => {
  const browserless = await getBrowserContext(t)
  const { url, images } = await serve(t, { height: 150000, background: '#fff' })
  const seen = []

  const error = await t.throwsAsync(
    screenshot(browserless, url, { timeout: TIMEOUT, onScrollStep: stopAtFirstStep(seen) })
  )

  t.is(error.code, 'ETOOSLOW')
  t.is(seen.length, 1)
  t.true(seen[0].remainingDuration <= HYDRATE_MAX_SCROLL_MS, 'the capped hydrate scroll')
  t.true(images.size < VIEWPORT_IMAGES, `the page was not scrolled (${images.size} images)`)
})

test('a fullPage screenshot that does not wait for the page hands onScrollStep to its scroll', async t => {
  const browserless = await getBrowserContext(t)
  const { url, images } = await serve(t, { height: 150000 })
  const seen = []

  const error = await t.throwsAsync(
    screenshot(browserless, url, {
      timeout: TIMEOUT,
      waitUntil: 'load',
      onScrollStep: stopAtFirstStep(seen)
    })
  )

  t.is(error.code, 'ETOOSLOW')
  t.is(seen.length, 1)
  t.true(images.size < VIEWPORT_IMAGES, `the page was not scrolled (${images.size} images)`)
})
