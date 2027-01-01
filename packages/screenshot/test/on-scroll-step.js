'use strict'

const { getBrowserContext, runServer } = require('@browserless/test')
const { CONTEXT_DESTROYED, createGoto, createPage } = require('@browserless/test/fake')
const { default: test } = require('ava')

const createScreenshot = require('..')
const {
  prepareFullDocument,
  remainingScrollDuration,
  scrollFullPageToLoadContent,
  tryHydrateScroll
} = require('../src/prepare-full-document')

const TIMEOUT = 30000
const SCROLL_TIMEOUT = 60000
const HYDRATE_MAX_SCROLL_MS = 5000
const IMAGE_EVERY_PX = 2000
const VIEWPORT_IMAGES = 5
const IMAGE_EXTENSION = '.png'
const SLOW_STEP_MS = 120
const SHORT_SCROLL_MS = 3000
const LATE_SCROLLER_MS = 500
const BUSY_HOOK_MS = 400
const STEPS_BEFORE_STOP = 4
const STRIPES = 'repeating-linear-gradient(0deg,#c84,#c84 40px,#26c 40px,#26c 80px)'

const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
)

const stepOf = viewport => Math.floor(viewport * 0.95)

const measuredScroll = scroll => ({
  scrolledPx: 7600,
  viewport: 800,
  steps: 10,
  duration: 1000,
  steppingDuration: 1000,
  ...scroll
})

test('remainingScrollDuration does not charge the time before the first step to each step', t => {
  const scroll = measuredScroll({ pageHeight: 76000, duration: 2000 })
  t.is(remainingScrollDuration(scroll, SCROLL_TIMEOUT), 9000)
})

test('remainingScrollDuration charges the rest of the scroll at the pace measured so far', t => {
  const scroll = measuredScroll({ pageHeight: 76000 })
  t.is(remainingScrollDuration(scroll, SCROLL_TIMEOUT), 9000)
  t.is(remainingScrollDuration({ ...scroll, steppingDuration: 2290 }, SCROLL_TIMEOUT), 20610)
  t.is(remainingScrollDuration({ ...scroll, pageHeight: 7601 }, SCROLL_TIMEOUT), 100)
})

test('remainingScrollDuration is zero once the scroll reached the end', t => {
  const scroll = measuredScroll({ pageHeight: 7600 })
  t.is(remainingScrollDuration({ ...scroll, scrolledPx: 7600 }, SCROLL_TIMEOUT), 0)
  t.is(remainingScrollDuration({ ...scroll, scrolledPx: 8360 }, SCROLL_TIMEOUT), 0)
})

test('remainingScrollDuration never passes the time the scroll has left', t => {
  const scroll = measuredScroll({ pageHeight: 76000 })
  t.is(remainingScrollDuration(scroll, 5000), 4000)
  t.is(remainingScrollDuration({ ...scroll, duration: 6000 }, 5000), 0)
})

const pausedScroll = (scrolledPx, steps) => ({
  paused: true,
  pageHeight: 7600,
  viewport: 800,
  scrolledPx,
  steps,
  duration: steps * 100,
  steppingDuration: steps * 100
})

const FINISHED_SCROLL = { hasOverflow: false, pageHeight: 7600, viewport: 800, scrolledPx: 7600 }

const scrollingInSteps = () => {
  const resumes = [pausedScroll(1520, 2), FINISHED_SCROLL]
  const pausesEachStep = []
  const stops = []
  const pageFunctions = {
    scrollDocument: (...args) => {
      pausesEachStep.push(args.at(-1))
      return pausedScroll(760, 1)
    },
    resumeScroll: stop => {
      stops.push(stop)
      return stop ? FINISHED_SCROLL : resumes.shift()
    }
  }
  return { pageFunctions, pausesEachStep, stops }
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
  const { pageFunctions, stops } = scrollingInSteps()
  const refusal = new Error('too slow to scroll')
  const { page, prepared } = preparing(pageFunctions, {
    onScrollStep: () => {
      throw refusal
    }
  })

  t.is(await t.throwsAsync(prepared), refusal)
  t.deepEqual(stops, [true], 'the scroll is only resumed to end it')
  t.false(page.evaluated.includes('isScrollLocked'), 'nothing runs after the stop')
})

test('an onScrollStep that throws on a page that is gone keeps its own error', async t => {
  const { pageFunctions } = scrollingInSteps()
  pageFunctions.resumeScroll = () => {
    throw new Error(CONTEXT_DESTROYED)
  }
  const refusal = new Error('too slow to scroll')
  const { prepared } = preparing(pageFunctions, {
    onScrollStep: () => {
      throw refusal
    }
  })

  t.is(await t.throwsAsync(prepared), refusal)
})

test('an async onScrollStep that rejects on a later step stops the prepare', async t => {
  const { pageFunctions, stops } = scrollingInSteps()
  const refusal = new Error('too slow to scroll')
  const { prepared } = preparing(pageFunctions, {
    onScrollStep: async ({ scrolled }) => {
      if (scrolled > 760) throw refusal
    }
  })

  t.is(await t.throwsAsync(prepared), refusal)
  t.deepEqual(stops, [false, true])
})

test('an onScrollStep that never settles ends the scroll at its timeout', async t => {
  const { pageFunctions, stops } = scrollingInSteps()
  const page = createPage({ pageFunctions })
  let steps = 0

  const result = await scrollFullPageToLoadContent(page, SHORT_SCROLL_MS, {
    onScrollStep: () => {
      steps += 1
      return new Promise(() => {})
    }
  })

  t.is(steps, 1)
  t.deepEqual(stops, [true])
  t.true(result.duration < SHORT_SCROLL_MS * 2, `${result.duration}ms`)
})

const timers = () => process.getActiveResourcesInfo().filter(name => name === 'Timeout').length

test('an answered onScrollStep leaves no timer behind', async t => {
  const { pageFunctions } = scrollingInSteps()
  const page = createPage({ pageFunctions })
  const before = timers()

  await scrollFullPageToLoadContent(page, SCROLL_TIMEOUT, { onScrollStep: () => {} })

  t.is(timers(), before)
})

test('a step past the scroll timeout still takes the throw of onScrollStep', async t => {
  const { pageFunctions } = scrollingInSteps()
  pageFunctions.scrollDocument = () => pausedScroll(760, 40)
  const refusal = new Error('too slow to scroll')
  const warnings = []
  const onWarning = warning => warnings.push(warning.name)
  process.on('warning', onWarning)
  t.teardown(() => process.off('warning', onWarning))

  const error = await t.throwsAsync(
    scrollFullPageToLoadContent(createPage({ pageFunctions }), SHORT_SCROLL_MS, {
      onScrollStep: async () => {
        throw refusal
      }
    })
  )
  await new Promise(resolve => setImmediate(resolve))

  t.is(error.reason, refusal)
  t.deepEqual(warnings, [])
})

test('onScrollStep is only waited for as long as the scroll has left', async t => {
  const { pageFunctions } = scrollingInSteps()
  pageFunctions.scrollDocument = () => pausedScroll(760, 25)
  const started = Date.now()

  await scrollFullPageToLoadContent(
    createPage({ pageFunctions }),
    SHORT_SCROLL_MS,
    { onScrollStep: () => new Promise(() => {}) }
  )

  t.true(Date.now() - started < SHORT_SCROLL_MS / 2, `${Date.now() - started}ms`)
})

test('the time onScrollStep holds the thread counts against its wait', async t => {
  const { pageFunctions } = scrollingInSteps()
  pageFunctions.scrollDocument = () => pausedScroll(760, 23)
  const started = Date.now()

  await scrollFullPageToLoadContent(createPage({ pageFunctions }), SHORT_SCROLL_MS, {
    onScrollStep: () => {
      const until = Date.now() + BUSY_HOOK_MS
      while (Date.now() < until) continue
      return new Promise(() => {})
    }
  })

  t.true(Date.now() - started < 2 * BUSY_HOOK_MS - 50, `${Date.now() - started}ms`)
})

test('the pixels scrolled an onScrollStep gets never pass the height', async t => {
  const { pageFunctions } = scrollingInSteps()
  pageFunctions.scrollDocument = () => pausedScroll(8360, 11)
  pageFunctions.resumeScroll = () => FINISHED_SCROLL
  const steps = []
  const { prepared } = preparing(pageFunctions, { onScrollStep: step => steps.push(step) })

  await prepared

  t.is(steps[0].scrolled, 7600)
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

test('a stopped scroll leaves the page at the top', async t => {
  const { url } = await serve(t, { height: 40000 })
  const { page, goto } = await openPage(t, url)

  await t.throwsAsync(
    prepareFullDocument(page, {
      goto,
      timeout: TIMEOUT,
      onScrollStep: stopAtFirstStep([])
    })
  )

  t.is(await page.evaluate(() => window.scrollY), 0)
})

const navigate = page => page.goto('about:blank')

const close = page => page.close()

for (const [name, leave] of Object.entries({ navigates: navigate, closes: close })) {
  test(`a page that ${name} while the scroll is paused ends the scroll`, async t => {
    const { url } = await serve(t, { height: 40000 })
    const browserless = await getBrowserContext(t)
    const page = await browserless.page()
    t.teardown(() => page.isClosed() || page.close())
    await page.goto(url, { waitUntil: 'load' })
    let steps = 0

    const result = await scrollFullPageToLoadContent(page, TIMEOUT, {
      onScrollStep: async () => {
        steps += 1
        await leave(page)
      }
    }).catch(error => error)

    t.is(steps, 1)
    t.true(result instanceof Error, 'the resume fails instead of waiting')
  })
}

const LATE_SCROLLER_PAGE = `<!doctype html><body style="margin:0;height:100vh;overflow:hidden"><script>
  setTimeout(() => {
    document.body.innerHTML = '<div style="height:100vh;overflow:auto"><div style="height:40000px"></div></div>'
  }, ${LATE_SCROLLER_MS})
</script></body>`

test('the wait for a scroller to appear is not charged to each step', async t => {
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(LATE_SCROLLER_PAGE)
  })
  const { page, viewport } = await openPage(t, url)
  const seen = []

  await scrollFullPageToLoadContent(page, TIMEOUT, { onScrollStep: step => seen.push(step) })

  const [first] = seen
  const stepsLeft = Math.ceil((first.height - first.scrolled) / stepOf(viewport))
  t.true(first.duration >= LATE_SCROLLER_MS / 2, `${first.duration}ms waited`)
  t.true(
    first.remainingDuration < (stepsLeft * LATE_SCROLLER_MS) / 2,
    `${first.remainingDuration}ms left for ${stepsLeft} steps`
  )
})

const GROWING_PAGE = `<!doctype html><body style="margin:0;height:3000px"><script>
  window.addEventListener('scroll', () => { document.body.style.height = '40000px' }, { once: true })
</script></body>`

test('onScrollStep gets the height the page has after the step', async t => {
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(GROWING_PAGE)
  })
  const { page } = await openPage(t, url)
  const seen = []

  await t.throwsAsync(scrollFullPageToLoadContent(page, TIMEOUT, { onScrollStep: stopAtFirstStep(seen) }))

  t.is(seen[0].height, 40000)
})

test('a scroll without onScrollStep reaches the end of a page that grew', async t => {
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(GROWING_PAGE)
  })
  const { page } = await openPage(t, url)

  const { scrolledPx } = await scrollFullPageToLoadContent(page, TIMEOUT)

  t.true(scrolledPx >= 40000, `${scrolledPx}px scrolled`)
})
