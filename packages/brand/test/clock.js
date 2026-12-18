'use strict'

const { getBrowserContext } = require('@browserless/test/create')({
  timeout: 120000,
  pipe: (process.env.BRAND_TRANSPORT ?? 'pipe') === 'pipe'
})
const { default: test } = require('ava')
const { setTimeout: wait } = require('timers/promises')

const createBrand = require('..')
const {
  timeweb: { TIMEWEB }
} = require('@browserless/goto')
const { CLOCK_KEY, createClock, patchClock } = require('../src/clock')
const { servePage, LOREM } = require('./_fixture')

const REVEALED = '#7C3AED'
const SLOW_TIMERS_ALLOWANCE_MS = 2000
const FRAME_MS = 16
const EXTRACT_TIMEOUT = 60000

const timerRevealPage = ({ delay = 400, duration = 2000, after = '' } = {}) => `<!doctype html>
<body style="margin:0;background:#FFFFFF;font:16px Helvetica,sans-serif;color:#111111">
  <p>${LOREM.repeat(3)}</p><div style="height:100vh"></div>
  <section class="reveal" style="padding:40px;overflow:hidden">
    <div class="panel" style="height:240px;background:${REVEALED};transform:translateX(120vw)"></div>
  </section>
  <script>
    new IntersectionObserver(([entry], observer) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      const panel = entry.target.querySelector('.panel')
      const startsAt = performance.now() + ${delay}
      const frame = now => {
        const progress = Math.min(1, Math.max(0, (now - startsAt) / ${duration}))
        panel.style.transform = 'translateX(' + 120 * (1 - progress) + 'vw)'
        if (progress < 1) requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
    }).observe(document.querySelector('.reveal'))
  </script>
  ${after}
</body>`

const BUSY_TIMERS = `<script>
  const comment = '/*# sourceURL=data:' + 'u'.repeat(4 * 1024 * 1024) + ' */'
  const added = []
  setInterval(() => {
    for (let index = 0; index < 3; index++) {
      const style = document.createElement('style')
      style.textContent = '.rule' + added.length + '{}' + comment
      document.head.appendChild(style)
      added.push(style)
      window.getComputedStyle(document.body).color
      if (added.length > 40) added.shift().remove()
    }
  }, 0)
</script>`

const assertComplete = (t, { partial }) =>
  t.false(partial, 'the extraction ran out of time before it read the whole page')

const extractComplete = async (t, page) => {
  const result = await createBrand.extract(page, { timeout: EXTRACT_TIMEOUT })
  assertComplete(t, result)
  return result
}

const extractWithinDefault = (t, page) => createBrand.extract(page)

const extractionTime = async (t, html, { clock = true, extract = extractComplete } = {}) => {
  const { page } = await openPage(t)
  if (clock) await createBrand.installClock(page)
  await page.goto(await servePage(t, html))
  const startedAt = Date.now()
  const result = await extract(t, page)
  return { ms: Date.now() - startedAt, result }
}

const openPage = async t => {
  const browserless = await getBrowserContext(t)
  const page = await browserless.page()
  t.teardown(() => page.isClosed() || page.close())
  return { page, brand: createBrand({ goto: browserless.goto }) }
}

const usageOf = (colors, hex) => colors.palette.find(palette => palette.hex === hex)?.usage ?? 0

test('a reveal a script starts a moment after its screen and runs for seconds counts once the clock is installed', async t => {
  const { page } = await openPage(t)
  await createBrand.installClock(page)
  await page.goto(await servePage(t, timerRevealPage()))
  const { colors } = await extractComplete(t, page)
  t.true(usageOf(colors, REVEALED) > 0, JSON.stringify(colors.palette))
})

test('without the clock the same reveal is read as its screens show it, so it does not count', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, timerRevealPage()))
  const { colors } = await extractComplete(t, page)
  t.is(usageOf(colors, REVEALED), 0, JSON.stringify(colors.palette))
})

test('extracting from a url leaves the page on its own clock unless the clock is asked for', async t => {
  const { page, brand } = await openPage(t)
  const result = await brand(page)(await servePage(t, timerRevealPage()), {
    extractTimeout: EXTRACT_TIMEOUT
  })
  assertComplete(t, result)
  const { colors } = result
  t.is(usageOf(colors, REVEALED), 0, JSON.stringify(colors.palette))
  t.false(await page.evaluate(key => Boolean(window[Symbol.for(key)]), CLOCK_KEY))
})

test('extracting from a url with the clock installs it for the page and removes it afterwards', async t => {
  const { page, brand } = await openPage(t)
  const url = await servePage(t, timerRevealPage())
  const result = await brand(page)(url, { clock: true, extractTimeout: EXTRACT_TIMEOUT })
  assertComplete(t, result)
  const { colors } = result
  t.true(usageOf(colors, REVEALED) > 0, JSON.stringify(colors.palette))
  t.true(await page.evaluate(key => Boolean(window[Symbol.for(key)]), CLOCK_KEY))
  await page.goto(url)
  t.false(await page.evaluate(key => Boolean(window[Symbol.for(key)]), CLOCK_KEY))
})

test('extracting from a url with the clock removes it even when the extraction fails', async t => {
  const browserless = await getBrowserContext(t)
  const page = await browserless.page()
  t.teardown(() => page.isClosed() || page.close())
  const failingGoto = Object.assign(async () => {
    throw new Error('navigation failed')
  }, browserless.goto)
  const url = await servePage(t, timerRevealPage())
  await t.throwsAsync(createBrand({ goto: failingGoto })(page)(url, { clock: true }), {
    message: 'navigation failed'
  })
  await page.goto(url)
  t.false(await page.evaluate(key => Boolean(window[Symbol.for(key)]), CLOCK_KEY))
})

const countJumps = (page, onJumped) => {
  const frame = page.mainFrame()
  const evaluate = frame.evaluate.bind(frame)
  const jumps = { count: 0 }
  frame.evaluate = async (fn, ...args) => {
    if (fn.name !== 'jump') return evaluate(fn, ...args)
    jumps.count++
    const result = await evaluate(fn, ...args)
    onJumped()
    return result
  }
  return jumps
}

const shiftNodeClock = t => {
  const nativeNow = Date.now
  let shiftMs = 0
  Date.now = () => nativeNow() + shiftMs
  t.teardown(() => {
    Date.now = nativeNow
  })
  return by => {
    shiftMs = by
  }
}

test.serial(
  'the clock does not jump for the late read once its cutoff has passed, so the result comes back partial instead of waiting on the page',
  async t => {
    const { page } = await openPage(t)
    await createBrand.installClock(page)
    await page.goto(await servePage(t, timerRevealPage()))
    const shiftBy = shiftNodeClock(t)
    const jumps = countJumps(page, () => shiftBy(EXTRACT_TIMEOUT))
    const result = await createBrand.extract(page, { timeout: EXTRACT_TIMEOUT })
    t.is(jumps.count, 1)
    t.true(result.partial)
  }
)

const UNSETTLED_REMOVAL_GUARD_MS = EXTRACT_TIMEOUT + 8000

test('extracting from a url with the clock returns even when removing the clock never settles', async t => {
  const { page, brand } = await openPage(t)
  let removals = 0
  page.removeScriptToEvaluateOnNewDocument = () => {
    removals++
    return new Promise(() => {})
  }
  const extraction = brand(page)(await servePage(t, timerRevealPage()), {
    clock: true,
    extractTimeout: EXTRACT_TIMEOUT
  })
  const stillWaiting = Symbol('still waiting')
  const guard = wait(UNSETTLED_REMOVAL_GUARD_MS, stillWaiting, { ref: false })
  const result = await Promise.race([extraction, guard])
  t.not(result, stillWaiting, 'the extraction waited on the clock removal')
  assertComplete(t, result)
  t.true(usageOf(result.colors, REVEALED) > 0, JSON.stringify(result.colors.palette))
  t.is(removals, 1)
})

test('a page loaded without the clock is never jumped', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, timerRevealPage()))
  const clock = createClock(page)
  await clock.start()
  t.false(clock.isPresent())
  t.false(await clock.advance())
})

test('a page loaded with the clock is jumped', async t => {
  const { page } = await openPage(t)
  await createBrand.installClock(page)
  await page.goto(await servePage(t, timerRevealPage()))
  const clock = createClock(page)
  await clock.start()
  t.true(clock.isPresent())
})

const countingPage = (jumps = [], resumes = []) => {
  const evaluated = []
  const answers = {
    jump: () => jumps.shift() ?? null,
    resumeIn: () => (resumes.length ? resumes.shift() : true)
  }
  return {
    evaluated,
    mainFrame: () => ({
      evaluate: async fn => {
        evaluated.push(fn.name)
        return answers[fn.name]?.() ?? null
      }
    })
  }
}

const jumped = (spent, advanced) => ({ outcome: 'jumped', spent, advanced })

test('a clock that is not on the page makes no round trip to jump', async t => {
  const page = countingPage()
  const clock = createClock(page, { present: false })
  t.false(await clock.advance())
  t.deepEqual(page.evaluated, [])
})

const SPENT_PAST_BUDGETS = {
  'real time past its budget': [jumped(400, 100), jumped(400, 100)],
  'page time past its lead': [jumped(10, 2000), jumped(10, 2000)]
}

for (const [spent, jumps] of Object.entries(SPENT_PAST_BUDGETS)) {
  test(`a clock whose jumps spend ${spent} resumes the page and jumps no more`, async t => {
    const page = countingPage([...jumps, jumped(10, 10)])
    const clock = createClock(page)
    t.true(await clock.advance())
    t.true(clock.isPresent())
    t.true(await clock.advance())
    t.false(clock.isPresent())
    t.false(await clock.advance())
    t.deepEqual(page.evaluated, ['jump', 'jump', 'resumeIn'])
  })
}

test('a clock that never jumped resumes without a round trip to the page', async t => {
  const page = countingPage()
  const clock = createClock(page, { present: false })
  await clock.start()
  await clock.resume()
  await clock.resume()
  t.deepEqual(page.evaluated, [])
})

test('a clock resumes the page once after each jump', async t => {
  const page = countingPage()
  const clock = createClock(page)
  await clock.advance()
  await clock.resume()
  await clock.resume()
  t.deepEqual(page.evaluated, ['jump', 'resumeIn'])
})

test('a clock whose resume fails on the page resumes it again on the next call', async t => {
  const page = countingPage([jumped(10, 10)], [null])
  const clock = createClock(page)
  await clock.advance()
  await clock.resume()
  await clock.resume()
  await clock.resume()
  t.deepEqual(page.evaluated, ['jump', 'resumeIn', 'resumeIn'])
})

const recordedPage = page => {
  const evaluated = []
  return {
    evaluated,
    mainFrame: () => ({
      evaluate: (fn, args) => {
        evaluated.push(fn.name)
        return page.mainFrame().evaluate(fn, args)
      }
    })
  }
}

test('a clock that resumed a page does not resume it again', async t => {
  const { page } = await openPage(t)
  await createBrand.installClock(page)
  await page.goto(await servePage(t, timerRevealPage()))
  const recorded = recordedPage(page)
  const clock = createClock(recorded)
  await clock.start()
  t.true(await clock.advance())
  await clock.resume()
  await clock.resume()
  t.deepEqual(recorded.evaluated, ['standStillIn', 'jump', 'resumeIn'])
})

test('a clock patch that no longer matches exactly once throws', t => {
  t.throws(() => patchClock(''), { message: /`animations` matches 0 times/ })
  t.throws(() => patchClock(`${TIMEWEB}${TIMEWEB}`), {
    message: /matches 2 times instead of once/
  })
})

test('the page cannot tell its timers from the native ones', async t => {
  const { page } = await openPage(t)
  await createBrand.installClock(page)
  await page.goto(await servePage(t, timerRevealPage()))
  const seen = await page.evaluate(() => ({
    global: 'timeweb' in window,
    names: [setTimeout, setInterval, window.requestAnimationFrame, performance.now, Date].map(
      fn => fn.name
    ),
    sources: [
      setTimeout,
      window.requestAnimationFrame,
      performance.now,
      Function.prototype.toString
    ].map(fn => fn.toString()),
    ownNow: Object.getOwnPropertyNames(performance).includes('now')
  }))
  t.false(seen.global)
  t.deepEqual(seen.names, ['setTimeout', 'setInterval', 'requestAnimationFrame', 'now', 'Date'])
  t.true(
    seen.sources.every(source => source.endsWith('{ [native code] }')),
    JSON.stringify(seen.sources)
  )
  t.false(seen.ownNow)
})

test('a reveal a screen passes before the last one counts, since the clock jumps on every screen', async t => {
  const { result } = await extractionTime(
    t,
    timerRevealPage({ after: `<div style="height:300vh"><p>${LOREM}</p></div>` })
  )
  t.true(usageOf(result.colors, REVEALED) > 0, JSON.stringify(result.colors.palette))
})

test('a page whose timers cost more than they advance is read in about the time it takes without the clock', async t => {
  const html = timerRevealPage({ after: BUSY_TIMERS })
  const cutShort = { extract: extractWithinDefault }
  const plain = await extractionTime(t, html, { ...cutShort, clock: false })
  const clocked = await extractionTime(t, html, cutShort)
  t.true(clocked.ms - plain.ms < SLOW_TIMERS_ALLOWANCE_MS, `${clocked.ms}ms against ${plain.ms}ms`)
})

test('a timer is never shorter than a frame under the clock', async t => {
  const { page } = await openPage(t)
  await createBrand.installClock(page)
  await page.goto(await servePage(t, timerRevealPage()))
  const delay = await page.evaluate(
    () =>
      new Promise(resolve => {
        const startedAt = performance.now()
        setTimeout(() => resolve(performance.now() - startedAt), 0)
      })
  )
  t.true(delay >= FRAME_MS, `${delay}ms`)
})

test('a second clock leaves the first one in place', async t => {
  const { page } = await openPage(t)
  await createBrand.installClock(page)
  await page.evaluateOnNewDocument(key => {
    window[Symbol.for(key)].installedFirst = true
  }, CLOCK_KEY)
  await createBrand.installClock(page)
  await page.goto(await servePage(t, timerRevealPage()))
  t.true(await page.evaluate(key => window[Symbol.for(key)].installedFirst, CLOCK_KEY))
})

const PLAYING_VIDEO = `<canvas id="source" width="64" height="64"></canvas>
<video id="video" muted autoplay playsinline style="width:320px;height:180px"></video>
<script>
  const source = document.getElementById('source')
  const context = source.getContext('2d')
  let frame = 0
  setInterval(() => {
    context.fillStyle = frame++ % 2 ? '#0F172A' : '#1E293B'
    context.fillRect(0, 0, 64, 64)
  }, 40)
  const video = document.getElementById('video')
  video.srcObject = source.captureStream(25)
  video.play()
</script>`

const SPIN_LOOP = `<canvas id="hero" width="400" height="200"></canvas>
<script>
  const hero = document.getElementById('hero').getContext('2d')
  const draw = () => {
    const startedAt = performance.now()
    while (performance.now() - startedAt < 6) {
      hero.fillStyle = 'rgba(3, 105, 161, 0.05)'
      hero.fillRect(Math.random() * 400, Math.random() * 200, 4, 4)
    }
    requestAnimationFrame(draw)
  }
  requestAnimationFrame(draw)
</script>`

const SLIDE = '#0F766E'
const NEXT_SLIDE = '#BE185D'
const autoplayPage = `<!doctype html>
<body style="margin:0;background:#FFFFFF;font:16px Helvetica,sans-serif;color:#111111">
  <p>${LOREM.repeat(3)}</p>
  <div id="slide" style="height:240px;background:${SLIDE}"></div>
  <p>${LOREM.repeat(3)}</p>
  <script>
    setInterval(() => {
      document.getElementById('slide').style.background = '${NEXT_SLIDE}'
    }, 3000)
  </script>
</body>`

const WORDS = ['#4F46E5', '#0F766E', '#BE185D', '#B45309']
const rotatorPage = ({ rotating = true } = {}) => `<!doctype html>
<body style="margin:0;background:#FFFFFF;font:16px Helvetica,sans-serif;color:#111111">
  <p>${LOREM.repeat(3)}</p>
  <h1 style="font-size:56px">We build
    <span style="display:inline-block;position:relative;overflow:hidden;height:80px;width:420px;vertical-align:bottom">
      ${WORDS.map(
        (hex, index) =>
          `<span class="word" style="position:absolute;left:0;top:0;height:80px;line-height:80px;padding:0 12px;color:#FFFFFF;background:${hex};transform:translateY(${
            index ? 100 : 0
          }%)">word</span>`
      ).join('')}
    </span>
  </h1>
  <p>${LOREM.repeat(3)}</p>
  ${
    rotating
      ? `<script>
    const words = [...document.querySelectorAll('.word')]
    let current = 0
    const slide = (element, from, to) => {
      const startsAt = performance.now()
      const frame = now => {
        const progress = Math.min(1, (now - startsAt) / 600)
        element.style.transform = 'translateY(' + (from + (to - from) * progress) + '%)'
        if (progress < 1) requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
    }
    setInterval(() => {
      slide(words[current], 0, -100)
      current = (current + 1) % words.length
      slide(words[current], 100, 0)
    }, 1600)
  </script>`
      : ''
  }
</body>`

const shownWords = colors => WORDS.map(hex => usageOf(colors, hex)).filter(usage => usage > 0)

test('a playing video leaves the clock on, so the reveals around it still count', async t => {
  const { result } = await extractionTime(t, timerRevealPage({ after: PLAYING_VIDEO }))
  t.true(usageOf(result.colors, REVEALED) > 0, JSON.stringify(result.colors.palette))
})

test('page code that waits on time inside one task still sees it pass, so the extraction ends', async t => {
  const { ms, result } = await extractionTime(t, timerRevealPage({ after: SPIN_LOOP }))
  t.true(ms < 5000, `${ms}ms`)
  t.true(usageOf(result.colors, REVEALED) > 0, JSON.stringify(result.colors.palette))
})

test('a timer the page set for seconds later does not fire during the extraction', async t => {
  const { result } = await extractionTime(
    t,
    timerRevealPage({
      after: '<script>setTimeout(() => { location.href = "about:blank" }, 4000)</script>'
    })
  )
  t.true(usageOf(result.colors, REVEALED) > 0, JSON.stringify(result.colors.palette))
})

test('an autoplay slider is read on the slide the page opened with', async t => {
  const { result } = await extractionTime(t, autoplayPage)
  t.true(usageOf(result.colors, SLIDE) > 0, JSON.stringify(result.colors.palette))
  t.is(usageOf(result.colors, NEXT_SLIDE), 0, JSON.stringify(result.colors.palette))
})

test('a looping word rotator is measured and captured on the same frame, so one word counts in full and leads the palette', async t => {
  const still = await extractionTime(t, rotatorPage({ rotating: false }))
  const [stillUsage] = shownWords(still.result.colors)
  t.true(WORDS.includes(still.result.colors.primary))
  for (let run = 0; run < 2; run++) {
    const { colors } = (await extractionTime(t, rotatorPage())).result
    const shown = shownWords(colors)
    t.is(shown.length, 1, JSON.stringify(colors.palette))
    t.true(shown[0] >= stillUsage, `${shown[0]} against ${stillUsage}`)
    t.true(WORDS.includes(colors.primary), JSON.stringify(colors.primary))
  }
})

const CASES = ['#B91C1C', '#0F766E', '#B45309', '#7C3AED']
const stepCarouselPage = ({ stepped = false } = {}) => `<!doctype html>
<body style="margin:0;background:#FFFFFF;font:16px Helvetica,sans-serif;color:#111111">
  <p>${LOREM.repeat(3)}</p><div style="height:100vh"></div>
  <section class="carousel">
    <div style="overflow:hidden;position:relative;height:300px;width:900px">
      ${CASES.map(
        (hex, index) =>
          `<div class="case" style="position:absolute;top:0;left:0;width:290px;height:300px;background:${hex};transform:translateX(${
            (index - (stepped ? 1 : 0)) * 300
          }px)"></div>`
      ).join('')}
    </div>
  </section>
  ${
    stepped
      ? ''
      : `<script>
    new IntersectionObserver(([entry], observer) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      const startsAt = performance.now()
      const frame = now => {
        const progress = Math.min(1, (now - startsAt) / 1000)
        const eased = 1 - Math.pow(1 - progress, 3)
        document.querySelectorAll('.case').forEach((element, index) => {
          element.style.transform = 'translateX(' + (index - eased) * 300 + 'px)'
        })
        if (progress < 1) requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
    }).observe(document.querySelector('.carousel'))
  </script>`
  }
</body>`

const paletteOf = colors =>
  Object.fromEntries(CASES.map(hex => [hex, usageOf(colors, hex)]).filter(([, usage]) => usage > 0))

test('a carousel a script steps on is read as the same carousel at rest, with each slide where it ends', async t => {
  const rest = await extractionTime(t, stepCarouselPage({ stepped: true }))
  const stepping = await extractionTime(t, stepCarouselPage())
  t.deepEqual(paletteOf(stepping.result.colors), paletteOf(rest.result.colors))
  t.is(usageOf(stepping.result.colors, CASES[0]), 0)
})

const nativeShapeProbe = () => {
  const timers = [
    setTimeout,
    setInterval,
    clearTimeout,
    window.requestAnimationFrame,
    performance.now,
    Date.now,
    document.createElement,
    Function.prototype.toString
  ]
  const constructs = fn => {
    try {
      Reflect.construct(fn, [])
      return true
    } catch {
      return false
    }
  }
  return {
    prototypes: timers.map(fn => 'prototype' in fn),
    constructible: timers.map(constructs),
    lengths: [...timers, Date, CustomEvent].map(fn => fn.length),
    dateNow: Date.now.toString(),
    calledDate: typeof Date(),
    wholeMilliseconds: Number.isInteger(Date.now()),
    constructedDate: new Date(2020, 0, 1).getFullYear(),
    parsedDate: Date.parse('2020-01-01T00:00:00Z'),
    utcDate: Date.UTC(2020, 0, 1),
    dateConstructor: new Date().constructor === Date,
    instance: new Date() instanceof Date,
    nowDescriptor: Object.getOwnPropertyDescriptor(Object.getPrototypeOf(performance), 'now')
      .enumerable
  }
}

test('the functions the clock replaces keep the native shape, and Date still works called with or without new', async t => {
  const plain = await openPage(t)
  await plain.page.goto(await servePage(t, `<p>${LOREM}</p>`))
  const clocked = await openPage(t)
  await createBrand.installClock(clocked.page)
  await clocked.page.goto(await servePage(t, `<p>${LOREM}</p>`))
  t.deepEqual(
    await clocked.page.evaluate(nativeShapeProbe),
    await plain.page.evaluate(nativeShapeProbe)
  )
})

const BUSY_FRAME_MS = 40
const REAL_PACE_WINDOW_MS = 1500
const MIN_REAL_PACE = 0.8

const busyFramesPage = `<!doctype html><body><p>${LOREM}</p><script>
  const spin = () => {
    const start = performance.now()
    while (performance.now() - start < ${BUSY_FRAME_MS}) {}
    requestAnimationFrame(spin)
  }
  requestAnimationFrame(spin)
</script></body>`

test('a page busier than its frames runs on the clock at its real pace', async t => {
  const { page } = await openPage(t)
  await createBrand.installClock(page)
  await page.goto(await servePage(t, busyFramesPage))
  const startedAt = await page.evaluate(() => performance.now())
  await wait(REAL_PACE_WINDOW_MS)
  const endedAt = await page.evaluate(() => performance.now())
  const pace = (endedAt - startedAt) / REAL_PACE_WINDOW_MS
  t.true(pace > MIN_REAL_PACE, `page time ran at ${pace} of real time`)
})

const BUSY_TIMER_MS = 300
const BUSY_TIMER_SLACK_MS = 150

test('a timer on a page busier than its frames fires on time', async t => {
  const { page } = await openPage(t)
  await createBrand.installClock(page)
  await page.goto(await servePage(t, busyFramesPage))
  const late = await page.evaluate(
    delay =>
      new Promise(resolve => {
        const setAt = performance.now()
        setTimeout(() => resolve(performance.now() - setAt - delay), delay)
      }),
    BUSY_TIMER_MS
  )
  t.true(late < BUSY_TIMER_SLACK_MS, `fired ${late}ms late`)
})

const busyTasksPage = `<!doctype html><body><p>${LOREM}</p><script>
  const channel = new MessageChannel()
  channel.port1.onmessage = () => {
    const until = new Event('busy').timeStamp + ${BUSY_FRAME_MS}
    while (new Event('busy').timeStamp < until) {}
    channel.port2.postMessage(0)
  }
  channel.port2.postMessage(0)
</script></body>`

test('a timer on a page whose tasks slow its frames without reading the time fires on time', async t => {
  const { page } = await openPage(t)
  await createBrand.installClock(page)
  await page.goto(await servePage(t, busyTasksPage))
  const late = await page.evaluate(
    delay =>
      new Promise(resolve => {
        const setAt = new Event('set').timeStamp
        setTimeout(() => resolve(new Event('fired').timeStamp - setAt - delay), delay)
      }),
    BUSY_TIMER_MS
  )
  t.true(late < BUSY_TIMER_SLACK_MS, `fired ${late}ms late`)
})

test('a clock installed twice on a page replaces its functions once', async t => {
  const plain = await openPage(t)
  await plain.page.goto(await servePage(t, `<p>${LOREM}</p>`))
  const clocked = await openPage(t)
  await createBrand.installClock(clocked.page)
  await createBrand.installClock(clocked.page)
  await clocked.page.goto(await servePage(t, `<p>${LOREM}</p>`))
  t.deepEqual(
    await clocked.page.evaluate(nativeShapeProbe),
    await plain.page.evaluate(nativeShapeProbe)
  )
  t.is(
    await clocked.page.evaluate(() => setTimeout.toString()),
    await plain.page.evaluate(() => setTimeout.toString())
  )
})

const SLIDES = ['#0EA5E9', '#DC2626', '#65A30D']

const SECTION_STYLE = `<style>
  body { margin: 0; font-family: Arial, sans-serif; color: #111111; background: #FFFFFF }
  section { min-height: 100vh; padding: 80px 60px; box-sizing: border-box; position: relative }
  p { font-size: 18px; line-height: 1.6; max-width: 700px }
</style>`

const TEXT_SECTION = `<section><p>${LOREM}</p><p>${LOREM}</p></section>`

const stepSlides = (selector, everyMs) => `<script>
  const slides = [...document.querySelectorAll('${selector}')]
  let shown = 0
  setInterval(() => {
    const next = (shown + 1) % slides.length
    slides[next].style.transition = 'none'
    slides[next].style.transform = 'translateX(100%)'
    slides[next].offsetWidth
    slides[next].style.transition = ''
    slides[shown].style.transform = 'translateX(-100%)'
    slides[next].style.transform = 'none'
    shown = next
  }, ${everyMs})
</script>`

const transitionCarouselPage = ({ stepping = true } = {}) => `<!doctype html>
<html><head>${SECTION_STYLE}<style>
  .frame { position: relative; overflow: hidden; height: 380px }
  .slide { position: absolute; inset: 0; transition: transform .6s; padding: 40px }
</style></head><body>
  ${TEXT_SECTION}${TEXT_SECTION}
  <section><h2>Featured</h2><div class="frame">${SLIDES.map(
    (hex, index) =>
      `<div class="slide" style="background:${hex};transform:translateX(${
        index ? 100 : 0
      }%)"></div>`
  ).join('')}</div></section>
  ${stepping ? stepSlides('.slide', 1500) : ''}
</body></html>`

const slidesOf = colors => SLIDES.map(hex => usageOf(colors, hex)).filter(usage => usage > 0)

test('a carousel that steps with CSS transitions every 1.5 s is read on the slide it opened with, the same on every run', async t => {
  const rest = await extractionTime(t, transitionCarouselPage({ stepping: false }))
  const runs = [
    await extractionTime(t, transitionCarouselPage()),
    await extractionTime(t, transitionCarouselPage())
  ]
  const atRest = usageOf(rest.result.colors, SLIDES[0])
  runs.forEach(({ result }) => {
    t.deepEqual(slidesOf(result.colors), [atRest], JSON.stringify(result.colors.palette))
    t.is(usageOf(result.colors, SLIDES[0]), atRest)
  })
  t.deepEqual(runs[0].result.colors.palette, runs[1].result.colors.palette)
})

const PANEL = '#F59E0B'

const slideshowRevealPage = `<!doctype html>
<html><head>${SECTION_STYLE}<style>
  .s { position: absolute; inset: 0; transition: transform 1s ease }
  .panel { position: relative; width: 520px; height: 260px; background: ${PANEL}; transform: translateX(150vw); transition: transform .8s cubic-bezier(.2, .7, .2, 1) .9s }
  .in .panel { transform: none }
</style></head><body>
  ${TEXT_SECTION}
  <section class="show" style="overflow:hidden;height:100vh;background:#F8FAFC">
    <div class="s" style="background:#E2E8F0"></div>
    <div class="s" style="background:#CBD5E1;transform:translateX(100%)"></div>
    <div class="s" style="background:#E5E7EB;transform:translateX(100%)"></div>
    <div class="panel"></div>
  </section>
  ${TEXT_SECTION}
  <script>
    new IntersectionObserver(([entry], observer) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      entry.target.classList.add('in')
    }, { threshold: 0.3 }).observe(document.querySelector('.show'))
  </script>
  ${stepSlides('.s', 1100)}
</body></html>`

test('a panel sliding in beside an autoplay slideshow in the same clip counts under the clock', async t => {
  const { result } = await extractionTime(t, slideshowRevealPage)
  t.true(usageOf(result.colors, PANEL) > 0, JSON.stringify(result.colors.palette))
})

const framesCountedPage = `<!doctype html>
<body style="margin:0;background:#FFFFFF;font:16px Helvetica,sans-serif;color:#111111">
  <p>${LOREM.repeat(3)}</p><div style="height:150vh"></div><p>${LOREM}</p>
  <script>
    window.frames_ = 0
    const frame = () => {
      window.frames_++
      window.requestAnimationFrame(frame)
    }
    window.requestAnimationFrame(frame)
  </script>
</body>`

test('a page with nothing to reveal is never jumped, so its animation frames follow real time', async t => {
  const { page } = await openPage(t)
  await createBrand.installClock(page)
  await page.goto(await servePage(t, framesCountedPage))
  const before = await page.evaluate(() => window.frames_)
  const startedAt = Date.now()
  await extractComplete(t, page)
  const frames = (await page.evaluate(() => window.frames_)) - before
  const realFrames = (Date.now() - startedAt) / FRAME_MS
  t.true(frames < realFrames * 2 + 10, `${frames} frames in ${Math.round(realFrames)} real ones`)
})

test('the transitions a jump held run on once the extraction ends', async t => {
  const { page } = await openPage(t)
  await createBrand.installClock(page)
  await page.goto(await servePage(t, transitionCarouselPage()))
  await extractComplete(t, page)
  const paused = await page.evaluate(
    () => document.getAnimations().filter(animation => animation.playState === 'paused').length
  )
  t.is(paused, 0)
})

const HELD_ANIMATION_MS = 3000

const jumpedClock = async (t, html, inPage = () => {}, arg) => {
  const { page } = await openPage(t)
  await createBrand.installClock(page)
  await page.goto(await servePage(t, html))
  const clock = createClock(page)
  await clock.start()
  await page.evaluate(inPage, arg)
  t.true(await clock.advance())
  return { page, clock }
}

test('an animation the page pauses after the last jump held it stays paused once the clock resumes', async t => {
  const { page, clock } = await jumpedClock(
    t,
    `<p>${LOREM}</p><i id="paused"></i><i id="held"></i>`,
    duration =>
      setTimeout(() => {
        const keyframes = [{ opacity: 0 }, { opacity: 1 }]
        window.pausedLater = document.getElementById('paused').animate(keyframes, duration)
        window.heldOnly = document.getElementById('held').animate(keyframes, duration)
      }, 100),
    HELD_ANIMATION_MS
  )
  t.deepEqual(
    await page.evaluate(() => [window.pausedLater.playState, window.heldOnly.playState]),
    ['paused', 'paused']
  )
  await page.evaluate(() => window.pausedLater.pause())
  await clock.resume()
  t.deepEqual(
    await page.evaluate(() => [window.pausedLater.playState, window.heldOnly.playState]),
    ['paused', 'running']
  )
})

const SEEK_TO_MS = 1000
const CHANGED_RATE = 0.5
const CHANGE_AFTER_MS = 200
const PLAYING = ['seeked', 'rerated', 'updated', 'finishedThenSeeked', 'retimed']
const LEFT_AS_THE_PAGE_LEFT_THEM = {
  paused: 'paused',
  finished: 'finished',
  cancelled: 'idle',
  cancelledThenSeeked: 'paused',
  unstarted: 'paused'
}
const CHANGED = [...PLAYING, ...Object.keys(LEFT_AS_THE_PAGE_LEFT_THEM)]
const CHANGED_HTML = `<p>${LOREM}</p>${CHANGED.map(name => `<i id="${name}"></i>`).join('')}`

const startChangeableAnimations = ({ names, duration, change, changeAfterMs }) =>
  setTimeout(() => {
    const keyframes = [{ opacity: 0 }, { opacity: 1 }]
    const changeable = Object.fromEntries(
      names.map(name => [name, document.getElementById(name).animate(keyframes, duration)])
    )
    window.changeable = changeable
    window.changeAnimations = ({ seekToMs, rate }) => {
      changeable.seeked.currentTime = seekToMs
      changeable.rerated.playbackRate = rate
      changeable.updated.updatePlaybackRate(rate)
      changeable.paused.pause()
      changeable.finished.finish()
      changeable.cancelled.cancel()
      changeable.finishedThenSeeked.finish()
      changeable.finishedThenSeeked.currentTime = seekToMs
      changeable.cancelledThenSeeked.cancel()
      changeable.cancelledThenSeeked.currentTime = seekToMs
      changeable.retimed.startTime = document.timeline.currentTime - seekToMs - 1
      changeable.unstarted.startTime = null
    }
    if (change) setTimeout(() => window.changeAnimations(change), changeAfterMs)
  }, 100)

const changedAnimations = () =>
  Object.entries(window.changeable).map(([name, animation]) => ({
    name,
    playState: animation.playState,
    currentTime: animation.currentTime,
    playbackRate: animation.playbackRate
  }))

const assertLeftAsChanged = (t, animations) => {
  t.deepEqual(
    animations.map(({ name, playState }) => [name, playState]),
    [...PLAYING.map(name => [name, 'running']), ...Object.entries(LEFT_AS_THE_PAGE_LEFT_THEM)]
  )
  const byName = Object.fromEntries(animations.map(animation => [animation.name, animation]))
  const { seeked, rerated, updated, finishedThenSeeked, cancelledThenSeeked, retimed } = byName
  t.true(seeked.currentTime >= SEEK_TO_MS, JSON.stringify(seeked))
  t.true(retimed.currentTime >= SEEK_TO_MS, JSON.stringify(retimed))
  t.true(finishedThenSeeked.currentTime >= SEEK_TO_MS, JSON.stringify(finishedThenSeeked))
  t.is(cancelledThenSeeked.currentTime, SEEK_TO_MS)
  t.is(rerated.playbackRate, CHANGED_RATE)
  t.is(updated.playbackRate, CHANGED_RATE)
}

const changeableAnimations = change => ({
  names: CHANGED,
  duration: HELD_ANIMATION_MS,
  change,
  changeAfterMs: CHANGE_AFTER_MS
})

const CHANGE = { seekToMs: SEEK_TO_MS, rate: CHANGED_RATE }

test('an animation the page seeks, re-times or changes the rate of after the last jump held it plays on from there once the clock resumes, and one it pauses, finishes, cancels or unsets the start time of is left as the page leaves it, a later seek included', async t => {
  const { page, clock } = await jumpedClock(
    t,
    CHANGED_HTML,
    startChangeableAnimations,
    changeableAnimations(null)
  )
  t.deepEqual(
    (await page.evaluate(changedAnimations)).map(({ playState }) => playState),
    CHANGED.map(() => 'paused')
  )
  await page.evaluate(change => window.changeAnimations(change), CHANGE)
  await clock.resume()
  assertLeftAsChanged(t, await page.evaluate(changedAnimations))
})

test('an animation a timer seeks, re-times or changes the rate of while a jump holds it plays on from there, and one it pauses, finishes, cancels or unsets the start time of is left as the page leaves it, a later seek included', async t => {
  const { page } = await jumpedClock(
    t,
    CHANGED_HTML,
    startChangeableAnimations,
    changeableAnimations(CHANGE)
  )
  assertLeftAsChanged(t, await page.evaluate(changedAnimations))
})

const startHeldAnimations = ({ names, duration, loops }) =>
  setTimeout(() => {
    const keyframes = [{ opacity: 0 }, { opacity: 1 }]
    const iterations = loops ? Infinity : 1
    window.held = Object.fromEntries(
      names.map(name => [
        name,
        document.getElementById(name).animate(keyframes, { duration, iterations })
      ])
    )
  }, 100)

const heldPlayStates = () => Object.values(window.held).map(animation => animation.playState)

const rejectedByAnimation = change => {
  try {
    change()
    return false
  } catch {
    return true
  }
}

test('an animation the page fails to re-time while the clock holds it plays on once the clock resumes', async t => {
  const names = ['rejected', 'untouched']
  const { page, clock } = await jumpedClock(
    t,
    `<p>${LOREM}</p>${names.map(name => `<i id="${name}"></i>`).join('')}`,
    startHeldAnimations,
    { names, duration: HELD_ANIMATION_MS, loops: false }
  )
  t.deepEqual(await page.evaluate(heldPlayStates), ['paused', 'paused'])
  t.true(
    await page.evaluate(`(${rejectedByAnimation})(() => { window.held.rejected.startTime = NaN })`)
  )
  await clock.resume()
  t.deepEqual(await page.evaluate(heldPlayStates), ['running', 'running'])
})

const JUMP_AGAIN_AFTER_MS = 300

test('an animation the page fails to finish or seek while the clock holds it stays held through the next jump and plays on once the clock resumes', async t => {
  const names = ['unfinishable', 'unseekable', 'untouched']
  const { page, clock } = await jumpedClock(
    t,
    `<p>${LOREM}</p>${names.map(name => `<i id="${name}"></i>`).join('')}`,
    startHeldAnimations,
    { names, duration: HELD_ANIMATION_MS, loops: true }
  )
  t.deepEqual(await page.evaluate(heldPlayStates), ['paused', 'paused', 'paused'])
  t.deepEqual(
    await page.evaluate(`[
      (${rejectedByAnimation})(() => window.held.unfinishable.finish()),
      (${rejectedByAnimation})(() => { window.held.unseekable.currentTime = NaN })
    ]`),
    [true, true]
  )
  await page.evaluate(delay => setTimeout(() => {}, delay), JUMP_AGAIN_AFTER_MS)
  t.true(await clock.advance())
  t.deepEqual(await page.evaluate(heldPlayStates), ['paused', 'paused', 'paused'])
  await clock.resume()
  t.deepEqual(await page.evaluate(heldPlayStates), ['running', 'running', 'running'])
})

const startedClock = async (t, html, inPage = () => {}, arg) => {
  const { page } = await openPage(t)
  await createBrand.installClock(page)
  await page.goto(await servePage(t, html))
  await page.evaluate(inPage, arg)
  const clock = createClock(page)
  await clock.start()
  return { page, clock }
}

const KEEPS_JUMPING_MS = 1500

test('a timer a load timer sets once runs during the first jump, so the reveal it times lands', async t => {
  const { page, clock } = await startedClock(t, `<p>${LOREM}</p>`, () =>
    setTimeout(() => setTimeout(() => (window.landed = true), 400), 300)
  )
  t.true(await clock.advance())
  t.true(await page.evaluate(() => window.landed === true))
})

const LOOP_RUNS_BEFORE_MS = 1000

test('a timer loop that sets each next timer from a fresh callback does not run during the jumps', async t => {
  const { page, clock } = await startedClock(
    t,
    `<p>${LOREM}</p>`,
    async waitMs => {
      window.steps = 0
      const next = () => {
        window.steps++
        setTimeout(() => next(), 300)
      }
      setTimeout(next, 300)
      await new Promise(resolve => setTimeout(resolve, waitMs))
    },
    LOOP_RUNS_BEFORE_MS
  )
  const before = await page.evaluate(delay => {
    setTimeout(() => {}, delay)
    return window.steps
  }, KEEPS_JUMPING_MS)
  t.true(await clock.advance())
  t.true(before > 0)
  t.is(await page.evaluate(() => window.steps), before)
})

const STALL_MS = 2000

const stallJump = stallMs => {
  const keyframes = [{ opacity: 0 }, { opacity: 1 }]
  setTimeout(() => {
    window.beforeStall = document.getElementById('before').animate(keyframes, 3000)
  }, 100)
  setTimeout(() => {
    const until = new Event('stall').timeStamp + stallMs
    window.spins = 0
    while (new Event('stall').timeStamp < until) window.spins++
    window.afterStall = document.getElementById('after').animate(keyframes, 3000)
  }, 200)
}

test('a jump the page stalls past its timeout ends before the clock resumes, so nothing it holds stays paused', async t => {
  const { page, clock } = await startedClock(
    t,
    `<p>${LOREM}</p><i id="before"></i><i id="after"></i>`,
    stallJump,
    STALL_MS
  )
  t.false(await clock.advance())
  t.false(clock.isPresent())
  t.deepEqual(
    await page.evaluate(() => [window.beforeStall.playState, window.afterStall.playState]),
    ['running', 'running']
  )
  const lateBy = await page.evaluate(
    delay =>
      new Promise(resolve => {
        const setAt = new Event('set').timeStamp
        setTimeout(() => resolve(new Event('fired').timeStamp - setAt - delay), delay)
      }),
    BUSY_TIMER_MS
  )
  t.true(lateBy < BUSY_TIMER_SLACK_MS, `fired ${lateBy}ms late`)
})

const RATE_CHANGES = {
  'stops it': 'stop',
  'stops it through updatePlaybackRate': 'update',
  'reverses it once the jump holds it': 'reverse'
}

const startChangedAnimation = ({ duration, change }) =>
  setTimeout(() => {
    const animation = document
      .getElementById('changed')
      .animate([{ opacity: 0 }, { opacity: 1 }], duration)
    const changes = {
      stop: () => (animation.playbackRate = 0),
      update: () => animation.updatePlaybackRate(0),
      reverse: () => setTimeout(() => animation.reverse(), 200)
    }
    changes[change]()
    window.changed = animation
  }, 100)

for (const [changed, change] of Object.entries(RATE_CHANGES)) {
  test(`an animation a timer starts and ${changed} during a jump is left running and the clock jumping`, async t => {
    const { page, clock } = await jumpedClock(
      t,
      `<p>${LOREM}</p><i id="changed"></i>`,
      startChangedAnimation,
      { duration: HELD_ANIMATION_MS, change }
    )
    t.is(await page.evaluate(() => window.changed.playState), 'running')
    await page.evaluate(() => setTimeout(() => {}, 100))
    t.true(await clock.advance())
    t.true(clock.isPresent())
  })
}

const SCRIPTED_HOVER = '#9F1239'

const scriptedHoverPage = timerRevealPage({
  after: `<a class="cta" href="/start" style="display:inline-block;margin:40px;padding:12px 24px;background:#E11D48;color:#FFFFFF">Start now</a>
  <script>
    const cta = document.querySelector('.cta')
    const paint = () => {
      cta.style.background = cta.matches(':hover') ? '${SCRIPTED_HOVER}' : '#E11D48'
      requestAnimationFrame(paint)
    }
    requestAnimationFrame(paint)
  </script>`
})

test('the page runs at its own pace while control states are read, so a hover a frame loop paints counts', async t => {
  const { page } = await openPage(t)
  await createBrand.installClock(page)
  await page.goto(await servePage(t, scriptedHoverPage))
  const { components } = await extractComplete(t, page)
  t.deepEqual(
    components.button?.primary?.hover,
    { background: SCRIPTED_HOVER },
    JSON.stringify(components.button)
  )
})

const SNAPPED = '#0891B2'

const snapRevealPage = ({ snapped = false } = {}) => `<!doctype html>
<html><head>${SECTION_STYLE}<style>
  .box { height: 240px; background: ${SNAPPED}; transform: translateX(${
  snapped ? 0 : 120
}vw); transition: transform 2s linear }
</style></head><body>
  ${TEXT_SECTION}
  <section class="clip" style="overflow:hidden"><div class="box"></div></section>
  ${TEXT_SECTION}
  ${
    snapped
      ? ''
      : `<script>
    new IntersectionObserver(([entry], observer) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      const box = entry.target.querySelector('.box')
      setTimeout(() => (box.style.transform = 'none'), 500)
      setTimeout(() => (box.style.transition = 'none'), 1500)
    }).observe(document.querySelector('.clip'))
  </script>`
  }
</body></html>`

test('a transition the page cancels during a jump stays cancelled, so the box is read where the page snapped it', async t => {
  const still = await extractionTime(t, snapRevealPage({ snapped: true }))
  const { result } = await extractionTime(t, snapRevealPage())
  t.is(usageOf(result.colors, SNAPPED), usageOf(still.result.colors, SNAPPED))
})

const DRAWER = '#DC2626'

const preparedDrawerPage = `<!doctype html>
<html><head>${SECTION_STYLE}<style>
  .drawer { position: fixed; top: 0; right: 0; width: 420px; height: 100vh; background: ${DRAWER}; transform: translateX(100%) }
</style></head><body>
  ${TEXT_SECTION}${TEXT_SECTION}${TEXT_SECTION}
  <nav class="drawer"></nav>
  <script>
    setTimeout(() => {
      const drawer = document.querySelector('.drawer')
      window.menu = drawer.animate(
        [{ transform: 'translateX(100%)' }, { transform: 'translateX(0)' }],
        { duration: 350, fill: 'both' }
      )
      window.menu.pause()
    }, 600)
  </script>
</body></html>`

test('an animation the page creates paused during a jump stays where the page left it, during and after the extraction', async t => {
  const { page } = await openPage(t)
  await createBrand.installClock(page)
  await page.goto(await servePage(t, preparedDrawerPage))
  const { colors } = await extractComplete(t, page)
  const menu = await page.evaluate(() => ({
    playState: window.menu.playState,
    currentTime: window.menu.currentTime
  }))
  t.is(usageOf(colors, DRAWER), 0, JSON.stringify(colors.palette))
  t.deepEqual(menu, { playState: 'paused', currentTime: 0 })
})

const RAISED = '#0D9488'

const oddAnimationsPage = ({ odd = true } = {}) => `<!doctype html>
<html><head>${SECTION_STYLE}<style>
  .card { height: 200px; background: #EA580C; animation: rise linear both; animation-timeline: view() }
  @keyframes rise { from { opacity: 0 } to { opacity: 1 } }
  .mask { overflow: hidden; height: 90px }
  .line { height: 90px; background: ${RAISED}; transform: translateY(100%) }
</style></head><body>
  ${TEXT_SECTION}${TEXT_SECTION}
  <section><div id="cards"></div></section>
  <section><div class="mask"><div class="line" id="line"></div></div></section>
  ${TEXT_SECTION}
  <script>
    const line = document.getElementById('line')
    new IntersectionObserver(([entry], observer) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      setTimeout(() => {
        const startsAt = performance.now()
        const frame = now => {
          const progress = Math.min(1, (now - startsAt) / 800)
          line.style.transform = 'translateY(' + 100 * (1 - progress) + '%)'
          if (progress < 1) requestAnimationFrame(frame)
        }
        requestAnimationFrame(frame)
      }, 1500)
    }, { threshold: 0.5 }).observe(line.parentNode)
    ${
      odd
        ? `setTimeout(() => {
      const cards = document.getElementById('cards')
      for (let index = 0; index < 3; index++) {
        const card = document.createElement('div')
        card.className = 'card'
        cards.appendChild(card)
      }
      const still = document.body.animate([{ opacity: 1 }, { opacity: 1 }], { duration: 1000 })
      still.playbackRate = 0
    }, 400)`
        : ''
    }
  </script>
</body></html>`

test('a scroll-driven or stopped animation started during a jump leaves the clock on, so a later script reveal still counts', async t => {
  const plain = await extractionTime(t, oddAnimationsPage({ odd: false }))
  const odd = await extractionTime(t, oddAnimationsPage())
  t.true(usageOf(plain.result.colors, RAISED) > 0, JSON.stringify(plain.result.colors.palette))
  t.is(usageOf(odd.result.colors, RAISED), usageOf(plain.result.colors, RAISED))
})

const brokenObserverPage = `<!doctype html>
<html><head>${SECTION_STYLE}</head><body>
  ${TEXT_SECTION}
  <script>
    window.MutationObserver = class extends MutationObserver {
      observe () {
        throw new Error('broken')
      }
    }
  </script>
</body></html>`

const LATE_TIMER_MS = 2400
const TIMER_SLACK_MS = 600

test('a jump the page breaks after it postponed the timers fails and puts them back on time', async t => {
  const { page } = await openPage(t)
  await createBrand.installClock(page)
  await page.goto(await servePage(t, brokenObserverPage))
  const clock = createClock(page)
  await clock.start()
  await page.evaluate(delay => {
    const setAt = new Event('set').timeStamp
    window.lateBy = new Promise(resolve =>
      setTimeout(() => resolve(new Event('fired').timeStamp - setAt - delay), delay)
    )
  }, LATE_TIMER_MS)
  t.false(await clock.advance())
  t.false(clock.isPresent())
  const lateBy = await page.evaluate(() => window.lateBy)
  t.true(Math.abs(lateBy) < TIMER_SLACK_MS, `fired ${lateBy}ms off its delay`)
})

const LATE_FADE = '#9333EA'
const JUMPS_BEFORE_THE_LATE_READ = 2

const brokenLastJumpPage = `<!doctype html>
<html><head>${SECTION_STYLE}<style>
  .late { height: 160px; background: ${LATE_FADE}; opacity: 0 }
  .late.in { opacity: 1 }
</style></head><body>
  ${TEXT_SECTION}
  <section><div class="late"></div></section>
  <script>
    const clockKey = Object.getOwnPropertySymbols(window).find(key => key.description.startsWith('brand:clock:'))
    const clock = window[clockKey]
    const stop = clock.stopRealtimeSimulation
    let jumps = 0
    clock.stopRealtimeSimulation = (...args) => {
      if (++jumps <= ${JUMPS_BEFORE_THE_LATE_READ}) return stop(...args)
      setTimeout(() => document.querySelector('.late').classList.add('in'), 200)
      throw new Error('broken')
    }
  </script>
</body></html>`

test('a last jump that turns the clock off makes the late read wait as without the clock', async t => {
  const { result } = await extractionTime(t, brokenLastJumpPage)
  t.true(usageOf(result.colors, LATE_FADE) > 0, JSON.stringify(result.colors.palette))
})

const neverRevealedPage = `<!doctype html>
<html><head>${SECTION_STYLE}</head><body>
  ${TEXT_SECTION}
  <section><div style="height:160px;background:${LATE_FADE};opacity:0"></div></section>
</body></html>`

const LATE_WAIT_SAVED_MS = 300

const fastestExtraction = async (t, html, options) => {
  const runs = [await extractionTime(t, html, options), await extractionTime(t, html, options)]
  return Math.min(...runs.map(({ ms }) => ms))
}

test('a page the clock jumps until the late read does not wait for late reveals', async t => {
  const plain = await fastestExtraction(t, neverRevealedPage, { clock: false })
  const clocked = await fastestExtraction(t, neverRevealedPage)
  t.true(
    plain - clocked > LATE_WAIT_SAVED_MS,
    `${clocked}ms with the clock against ${plain}ms without`
  )
})

test('the clock installs without a page error', async t => {
  const { page } = await openPage(t)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await createBrand.installClock(page)
  await page.goto(await servePage(t, `<p>${LOREM}</p>`))
  t.deepEqual(errors, [])
})

const BAND = '#B91C1C'
const MODAL = '#1D4ED8'

const frameTickerPage = after => `<!doctype html>
<html><head>${SECTION_STYLE}<style>
  .band { height: 300px; background: ${BAND} }
  .faded { height: 120px; background: #F59E0B; opacity: 0; transition: opacity .6s }
  .faded.in { opacity: 1 }
  .modal { display: none; position: fixed; inset: 0; background: ${MODAL} }
</style></head><body>
  <div id="ticker" style="white-space:nowrap">${LOREM}</div>
  ${TEXT_SECTION}
  <section><div class="faded"></div><div class="band"></div></section>
  <section><div class="band"></div></section>
  <div class="modal" id="modal"></div>
  <script>
    new IntersectionObserver(entries => entries.forEach(entry => entry.isIntersecting && entry.target.classList.add('in')))
      .observe(document.querySelector('.faded'))
    const startedAt = performance.now()
    const calls = []
    const ticker = document.getElementById('ticker')
    const tick = now => {
      const elapsed = now - startedAt
      ticker.style.transform = 'translateX(' + -((elapsed / 20) % 600) + 'px)'
      for (let index = calls.length - 1; index >= 0; index--) {
        if (elapsed >= calls[index].at) calls.splice(index, 1)[0].fn()
      }
      window.requestAnimationFrame(tick)
    }
    window.requestAnimationFrame(tick)
    const delayedCall = (seconds, fn) => calls.push({ at: performance.now() - startedAt + seconds * 1000, fn })
    ${after}
  </script>
</body></html>`

test('a popup a frame loop opens seconds after load stays closed while the clock jumps', async t => {
  const { result } = await extractionTime(
    t,
    frameTickerPage(
      "delayedCall(6, () => (document.getElementById('modal').style.display = 'block'))"
    )
  )
  t.true(usageOf(result.colors, BAND) > 0, JSON.stringify(result.colors.palette))
  t.is(usageOf(result.colors, MODAL), 0, JSON.stringify(result.colors.palette))
})

test('a redirect a frame loop runs seconds after load does not fire during the extraction', async t => {
  const { result } = await extractionTime(
    t,
    frameTickerPage("delayedCall(6, () => (location.href = 'about:blank'))")
  )
  t.true(usageOf(result.colors, BAND) > 0, JSON.stringify(result.colors.palette))
})

const POLLED_POPUPS = {
  'the time on the page passes 2 s': `const openedAt = Date.now()
    setInterval(() => Date.now() - openedAt > 2000 && openModal(), 100)`,
  'a 100 ms interval has ticked 20 times': `let ticks = 0
    setInterval(() => ++ticks >= 20 && openModal(), 100)`
}

const SUBSCRIBE = '#EA580C'

const RISING_CARDS = `<section>${'<div class="card"></div>'.repeat(3)}</section>`

const polledPopupPage = script => `<!doctype html>
<html><head>${SECTION_STYLE}<style>
  .band { height: 300px; background: ${BAND} }
  .card { display: inline-block; width: 260px; height: 160px; margin: 10px; background: #0F766E; opacity: 0; transform: translateY(40px); transition: opacity .6s, transform .6s }
  .card.in { opacity: 1; transform: none }
  .modal { display: none; position: fixed; inset: 0; background: rgba(0, 0, 0, .65) }
  .modal .box { position: absolute; left: 50%; top: 50%; width: 520px; height: 340px; margin: -170px 0 0 -260px; background: #FFFFFF }
  .modal button { width: 100%; margin-top: 200px; padding: 18px; border: 0; background: ${SUBSCRIBE} }
</style></head><body>
  <div id="ticker" style="white-space:nowrap">${LOREM}</div>
  ${TEXT_SECTION}
  ${RISING_CARDS}
  <section><div class="band"></div>${RISING_CARDS}</section>
  <section><div class="band"></div></section>
  <div class="modal" id="modal"><div class="box"><button>Subscribe</button></div></div>
  <script>
    const cards = new IntersectionObserver(entries => entries.forEach(entry => entry.isIntersecting && entry.target.classList.add('in')), { threshold: 0.2 })
    document.querySelectorAll('.card').forEach(card => cards.observe(card))
    const ticker = document.getElementById('ticker')
    const startedAt = performance.now()
    const tick = now => {
      ticker.style.transform = 'translateX(' + -(((now - startedAt) / 20) % 600) + 'px)'
      window.requestAnimationFrame(tick)
    }
    window.requestAnimationFrame(tick)
    const openModal = () => (document.getElementById('modal').style.display = 'block')
    ${script}
  </script>
</body></html>`

for (const [trigger, script] of Object.entries(POLLED_POPUPS)) {
  test(`a popup a page opens once ${trigger} stays closed while the clock jumps`, async t => {
    const still = await extractionTime(t, polledPopupPage(''))
    const { result } = await extractionTime(t, polledPopupPage(script))
    const palette = JSON.stringify(result.colors.palette)
    t.is(usageOf(result.colors, SUBSCRIBE), 0, palette)
    t.true(usageOf(result.colors, BAND) >= usageOf(still.result.colors, BAND) * 0.95, palette)
  })
}

const frameAutoplayPage = `<!doctype html>
<html><head>${SECTION_STYLE}<style>
  .frame { position: relative; overflow: hidden; height: 380px }
  .slide { position: absolute; inset: 0; transition: transform .6s }
  .faded { height: 120px; background: #F59E0B; opacity: 0; transition: opacity .6s }
  .faded.in { opacity: 1 }
</style></head><body>
  ${TEXT_SECTION}
  <section><div class="faded"></div></section>
  ${TEXT_SECTION}
  <section><div class="frame">${SLIDES.map(
    (hex, index) =>
      `<div class="slide" style="background:${hex};transform:translateX(${
        index ? 100 : 0
      }%)"></div>`
  ).join('')}</div></section>
  <script>
    new IntersectionObserver(entries => entries.forEach(entry => entry.isIntersecting && entry.target.classList.add('in')))
      .observe(document.querySelector('.faded'))
    const slides = [...document.querySelectorAll('.slide')]
    let shown = 0
    let lastStep = performance.now()
    const frame = now => {
      if (now - lastStep >= 5000) {
        lastStep = now
        const next = (shown + 1) % slides.length
        slides[shown].style.transform = 'translateX(-100%)'
        slides[next].style.transform = 'none'
        shown = next
      }
      window.requestAnimationFrame(frame)
    }
    window.requestAnimationFrame(frame)
  </script>
</body></html>`

test('an autoplay slider timed by animation frames lower on the page is read on its first slide', async t => {
  const { result } = await extractionTime(t, frameAutoplayPage)
  t.deepEqual(slidesOf(result.colors), [usageOf(result.colors, SLIDES[0])])
  t.true(usageOf(result.colors, SLIDES[0]) > 0, JSON.stringify(result.colors.palette))
})

const pageControlledPage = `<!doctype html>
<html><head>${SECTION_STYLE}<style>
  .faded { height: 120px; background: #F59E0B; opacity: 0; transition: opacity .6s }
  .faded.in { opacity: 1 }
  .bar { height: 40px; background: #DC2626; transform-origin: 0 0; transform: scaleX(0) }
</style></head><body>
  ${TEXT_SECTION}
  <section id="upload"><div class="faded"></div><div class="bar" id="stalled"></div><div class="bar" id="skipped"></div></section>
  ${TEXT_SECTION}
  <script>
    window.log = { finishedSkipped: 0 }
    new IntersectionObserver(([entry], observer) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      entry.target.querySelector('.faded').classList.add('in')
      setTimeout(() => {
        const keyframes = [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }]
        const stalled = document.getElementById('stalled').animate(keyframes, { duration: 4000, fill: 'forwards' })
        setTimeout(() => {
          stalled.pause()
          window.log.pausedAt = stalled.currentTime
        }, 500)
        const skipped = document.getElementById('skipped').animate(keyframes, { duration: 2000, fill: 'forwards' })
        skipped.onfinish = () => window.log.finishedSkipped++
        setTimeout(() => skipped.finish(), 300)
        window.stalled = stalled
      }, 100)
    }, { threshold: 0.2 }).observe(document.getElementById('upload'))
  </script>
</body></html>`

const SETTLE_AFTER_MS = 1500

test('an animation the page pauses or finishes itself keeps what the page did, after the extraction too', async t => {
  const { page } = await openPage(t)
  await createBrand.installClock(page)
  await page.goto(await servePage(t, pageControlledPage))
  await extractComplete(t, page)
  await new Promise(resolve => setTimeout(resolve, SETTLE_AFTER_MS))
  const seen = await page.evaluate(() => ({
    stalled: window.stalled?.playState,
    stalledAt: window.stalled?.currentTime === window.log.pausedAt,
    finishedSkipped: window.log.finishedSkipped
  }))
  t.deepEqual(seen, { stalled: 'paused', stalledAt: true, finishedSkipped: 1 })
})

const IDLE_TICKER = `<script>
  const tick = () => window.requestAnimationFrame(tick)
  window.requestAnimationFrame(tick)
</script>`

const deepRevealPage = `<!doctype html>
<html><head>${SECTION_STYLE}</head><body>
  ${TEXT_SECTION}${TEXT_SECTION}${TEXT_SECTION}${TEXT_SECTION}
  <section class="reveal" style="overflow:hidden">
    <div class="panel" style="height:240px;background:${REVEALED};transform:translateX(120vw)"></div>
  </section>
  ${TEXT_SECTION}
  <script>
    new IntersectionObserver(([entry], observer) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      const panel = entry.target.querySelector('.panel')
      const startsAt = performance.now()
      const frame = now => {
        const progress = Math.min(1, (now - startsAt) / 600)
        panel.style.transform = 'translateX(' + 120 * (1 - progress) + 'vw)'
        if (progress < 1) window.requestAnimationFrame(frame)
      }
      window.requestAnimationFrame(frame)
    }).observe(document.querySelector('.reveal'))
  </script>
  ${IDLE_TICKER}
</body></html>`

test('an idle frame loop costs each jump little page time, so a reveal four screens down still lands', async t => {
  const { result } = await extractionTime(t, deepRevealPage)
  t.true(usageOf(result.colors, REVEALED) > 0, JSON.stringify(result.colors.palette))
})

const FRAME_CHANGES = {
  'its text': 'counter.firstChild.data = String(Math.round(elapsed))',
  'its children': "counter.appendChild(document.createElement('i'))",
  'an attribute': 'counter.dataset.progress = String(Math.round(elapsed))'
}

const changingRevealPage = change => `<!doctype html>
<body style="margin:0;background:#FFFFFF;font:16px Helvetica,sans-serif;color:#111111">
  <p>${LOREM.repeat(3)}</p><div style="height:100vh"></div>
  <section class="reveal" style="padding:40px;overflow:hidden">
    <span id="counter">0</span>
    <div class="panel" style="height:240px;background:${REVEALED};transform:translateX(120vw)"></div>
  </section>
  <script>
    const counter = document.getElementById('counter')
    new IntersectionObserver(([entry], observer) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      const startedAt = performance.now()
      const frame = now => {
        const elapsed = now - startedAt
        if (elapsed >= 1400) {
          entry.target.querySelector('.panel').style.transform = 'none'
          return
        }
        ${change}
        requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
    }).observe(document.querySelector('.reveal'))
  </script>
</body>`

for (const [changed, change] of Object.entries(FRAME_CHANGES)) {
  test(`a frame loop that changes ${changed} keeps the jump going, so the reveal it ends with counts`, async t => {
    const { result } = await extractionTime(t, changingRevealPage(change))
    t.true(usageOf(result.colors, REVEALED) > 0, JSON.stringify(result.colors.palette))
  })
}

const shadowRevealPage = `<!doctype html>
<body style="margin:0;background:#FFFFFF;font:16px Helvetica,sans-serif;color:#111111">
  <p>${LOREM.repeat(3)}</p><div style="height:100vh"></div>
  <shadow-reveal></shadow-reveal>
  <script>
    const host = document.querySelector('shadow-reveal')
    const shadow = host.attachShadow({ mode: 'open' })
    shadow.innerHTML = \`<section class="reveal" style="padding:40px;overflow:hidden">
      <span id="counter">0</span>
      <div class="panel" style="height:240px;background:${REVEALED};transform:translateX(120vw)"></div>
    </section>\`
    const counter = shadow.getElementById('counter')
    new IntersectionObserver(([entry], observer) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      const startedAt = performance.now()
      const frame = now => {
        const elapsed = now - startedAt
        if (elapsed >= 1400) {
          shadow.querySelector('.panel').style.transform = 'none'
          return
        }
        counter.firstChild.data = String(Math.round(elapsed))
        requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
    }).observe(host)
  </script>
</body>`

test('a frame loop that changes the text inside a shadow root keeps the jump going, so the reveal it ends with counts', async t => {
  const { result } = await extractionTime(t, shadowRevealPage)
  t.true(usageOf(result.colors, REVEALED) > 0, JSON.stringify(result.colors.palette))
})

const LEAD_GAP_MS = 600

const writerPage = writes => `<!doctype html>
<html><head>${SECTION_STYLE}<style>
  .faded { height: 120px; background: #F59E0B; opacity: 0 }
</style></head><body>
  ${TEXT_SECTION}<section><div class="faded"></div></section>${TEXT_SECTION}
  <div id="cells">${'<i></i>'.repeat(10)}</div>
  <script>
    const cells = [...document.querySelectorAll('#cells i')]
    let tick = 0
    const frame = () => {
      cells[tick % cells.length].setAttribute('data-state', ${writes})
      tick++
      window.requestAnimationFrame(frame)
    }
    window.requestAnimationFrame(frame)
  </script>
</body></html>`

const leadAfterExtraction = async (t, html) => {
  const { page } = await openPage(t)
  await createBrand.installClock(page)
  await page.goto(await servePage(t, html))
  await extractComplete(t, page)
  return (await page.evaluate(() => Date.now())) - Date.now()
}

test('a frame loop that rewrites the same values does not stretch the jumps as one that changes them does', async t => {
  const same = await leadAfterExtraction(t, writerPage("'idle'"))
  const changing = await leadAfterExtraction(t, writerPage('String(tick)'))
  t.true(changing - same > LEAD_GAP_MS, `page time ${same}ms ahead against ${changing}ms`)
})

const runningBeforePage = timerRevealPage({
  after:
    '<style>@keyframes slow { to { opacity: .99 } } #slow { animation: slow 60s linear }</style><div id="slow">Slow</div>'
})

const BROWSER_CLOCK_SLACK_MS = 500

test('a CSS animation running before the extraction stays on the browser clock while the page jumps', async t => {
  const { page } = await openPage(t)
  await createBrand.installClock(page)
  await page.goto(await servePage(t, runningBeforePage))
  const currentTime = () =>
    page.evaluate(() => document.getElementById('slow').getAnimations()[0].currentTime)
  const [before, startedAt] = [await currentTime(), Date.now()]
  const { colors } = await extractComplete(t, page)
  const [after, endedAt] = [await currentTime(), Date.now()]
  t.true(usageOf(colors, REVEALED) > 0, JSON.stringify(colors.palette))
  t.true(
    Math.abs(after - before - (endedAt - startedAt)) < BROWSER_CLOCK_SLACK_MS,
    `${after - before}ms of animation in ${endedAt - startedAt}ms`
  )
})

const pausedCssPage = timerRevealPage({
  after: `<style>@keyframes grow { to { width: 200px } } .grow { width: 0; height: 20px; background: #111111; animation: grow 1s both paused }</style>
  <div id="grown"></div>
  <script>
    new IntersectionObserver(([entry], observer) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      setTimeout(() => document.getElementById('grown').classList.add('grow'), 100)
    }).observe(document.querySelector('.reveal'))
  </script>`
})

test('a CSS animation a jump starts paused stays paused after the extraction', async t => {
  const { page } = await openPage(t)
  await createBrand.installClock(page)
  await page.goto(await servePage(t, pausedCssPage))
  await extractComplete(t, page)
  const states = await page.evaluate(() =>
    document
      .getElementById('grown')
      .getAnimations()
      .map(animation => animation.playState)
  )
  t.deepEqual(states, ['paused'])
})

const droppedAnimationPage = timerRevealPage({
  after: `<style>@keyframes slide { to { transform: translateX(200px) } } .sliding { animation: slide 20s linear }</style>
  <div id="dropped" style="width:20px;height:20px;background:#111111"></div>
  <script>
    new IntersectionObserver(([entry], observer) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      const dropped = document.getElementById('dropped')
      setTimeout(() => dropped.classList.add('sliding'), 100)
      setTimeout(() => dropped.classList.remove('sliding'), 300)
    }).observe(document.querySelector('.reveal'))
  </script>`
})

test('a CSS animation the page drops during a jump stays dropped after the extraction', async t => {
  const { page } = await openPage(t)
  await createBrand.installClock(page)
  await page.goto(await servePage(t, droppedAnimationPage))
  await extractComplete(t, page)
  t.is(await page.evaluate(() => document.getElementById('dropped').getAnimations().length), 0)
})

const shortTransitionPage = timerRevealPage({
  after: `<div id="faded" style="width:20px;height:20px;background:#111111;transition:opacity .2s"></div>
  <script>
    new IntersectionObserver(([entry], observer) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      setTimeout(() => (document.getElementById('faded').style.opacity = '0.5'), 100)
    }).observe(document.querySelector('.reveal'))
  </script>`
})

test('a transition that ends during a jump stays finished after the extraction', async t => {
  const { page } = await openPage(t)
  await createBrand.installClock(page)
  await page.goto(await servePage(t, shortTransitionPage))
  await extractComplete(t, page)
  t.is(await page.evaluate(() => document.getElementById('faded').getAnimations().length), 0)
})

const COSTLY_FRAMES = `<div id="costly"></div>
<script>
  const costly = document.getElementById('costly')
  let drawn = 0
  const draw = () => {
    const startedAt = performance.now()
    while (performance.now() - startedAt < 20) {}
    costly.textContent = String(drawn++)
    requestAnimationFrame(draw)
  }
  requestAnimationFrame(draw)
</script>`

test('a page whose frames are costly still jumps on later screens, since each jump spends a share of the budget', async t => {
  const { result } = await extractionTime(
    t,
    timerRevealPage({ delay: 0, duration: 600, after: COSTLY_FRAMES })
  )
  t.true(usageOf(result.colors, REVEALED) > 0, JSON.stringify(result.colors.palette))
})

const SNAP_BACK = `
      panel.style.transition = 'none'
      panel.style.transform = 'translateX(120vw)'`

const HELD_TIMERS = {
  'set before the jump': `setInterval(() => {
      if (!revealing) return${SNAP_BACK}
    }, 300)`,
  'set while it settles': `let armed = false
    const frame = () => {
      const left = new DOMMatrix(getComputedStyle(panel).transform).m41
      if (revealing && !armed && left < window.innerWidth * 0.6) {
        armed = true
        setTimeout(() => {${SNAP_BACK}
        }, 100)
      }
      requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)`
}

const heldTimersPage = timers => `<!doctype html>
<html><head>${SECTION_STYLE}</head><body>
  ${TEXT_SECTION}
  <section class="watched" style="overflow:hidden">
    <div class="panel" style="height:240px;background:${REVEALED};transform:translateX(120vw);transition:transform 2s"></div>
  </section>
  <script>
    const panel = document.querySelector('.panel')
    let revealing = false
    new IntersectionObserver(([entry], observer) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      setTimeout(() => {
        revealing = true
        panel.style.transform = 'none'
      }, 100)
    }, { threshold: 0.5 }).observe(document.querySelector('.watched'))
    ${timers}
  </script>
</body></html>`

for (const [when, timers] of Object.entries(HELD_TIMERS)) {
  test(`the timers a jump holds back while a transition it started settles do not fire, ${when}`, async t => {
    const { result } = await extractionTime(t, heldTimersPage(timers))
    t.true(usageOf(result.colors, REVEALED) > 0, JSON.stringify(result.colors.palette))
  })
}

const slowFadePage = timerRevealPage({
  after: `<div id="slow" style="width:20px;height:20px;background:#111111;transition:opacity 10s linear"></div>
  <script>
    new IntersectionObserver(([entry], observer) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      setTimeout(() => (document.getElementById('slow').style.opacity = '0.2'), 100)
    }).observe(document.querySelector('.reveal'))
  </script>`
})

test('a transition a jump holds midway runs on once the extraction ends', async t => {
  const { page } = await openPage(t)
  await createBrand.installClock(page)
  await page.goto(await servePage(t, slowFadePage))
  await extractComplete(t, page)
  const states = await page.evaluate(() =>
    document
      .getElementById('slow')
      .getAnimations()
      .map(animation => animation.playState)
  )
  t.deepEqual(states, ['running'])
})
