'use strict'

const { getBrowserContext } = require('@browserless/test/create')({
  timeout: 120000,
  pipe: (process.env.BRAND_TRANSPORT ?? 'pipe') === 'pipe'
})
const { default: test } = require('ava')

const createBrand = require('..')
const { CLOCK_KEY } = require('../src/clock')
const { servePage, LOREM } = require('./_fixture')

const REVEALED = '#7C3AED'
const SLOW_TIMERS_ALLOWANCE_MS = 2000
const FRAME_MS = 16

const timerRevealPage = ({ delay = 1200, duration = 2000, after = '' } = {}) => `<!doctype html>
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

const extractionTime = async (t, html, { clock = true } = {}) => {
  const { page } = await openPage(t)
  if (clock) await createBrand.installClock(page)
  await page.goto(await servePage(t, html))
  const startedAt = Date.now()
  const result = await createBrand.extract(page)
  return { ms: Date.now() - startedAt, result }
}

const openPage = async t => {
  const browserless = await getBrowserContext(t)
  const page = await browserless.page()
  t.teardown(() => page.isClosed() || page.close())
  return { page, brand: createBrand({ goto: browserless.goto }) }
}

const usageOf = (colors, hex) => colors.palette.find(palette => palette.hex === hex)?.usage ?? 0

test('a reveal a script starts seconds after its screen counts once the clock is installed', async t => {
  const { page } = await openPage(t)
  await createBrand.installClock(page)
  await page.goto(await servePage(t, timerRevealPage()))
  const { colors } = await createBrand.extract(page)
  t.true(usageOf(colors, REVEALED) > 0, JSON.stringify(colors.palette))
})

test('without the clock the same reveal is read as its screens show it, so it does not count', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, timerRevealPage()))
  const { colors } = await createBrand.extract(page)
  t.is(usageOf(colors, REVEALED), 0, JSON.stringify(colors.palette))
})

test('extracting from a url installs the clock for the page and removes it afterwards', async t => {
  const { page, brand } = await openPage(t)
  const url = await servePage(t, timerRevealPage())
  const { colors } = await brand(page)(url)
  t.true(usageOf(colors, REVEALED) > 0, JSON.stringify(colors.palette))
  t.true(await page.evaluate(key => Boolean(window[Symbol.for(key)]), CLOCK_KEY))
  await page.goto(url)
  t.false(await page.evaluate(key => Boolean(window[Symbol.for(key)]), CLOCK_KEY))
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

test('a reveal that starts after the jump of its screen counts once the clock jumps again before the late read', async t => {
  const { result } = await extractionTime(t, timerRevealPage({ delay: 4000, duration: 500 }))
  t.true(usageOf(result.colors, REVEALED) > 0, JSON.stringify(result.colors.palette))
})

test('a page whose timers cost more than they advance is read in about the time it takes without the clock', async t => {
  const plain = await extractionTime(t, timerRevealPage({ after: BUSY_TIMERS }), { clock: false })
  const clocked = await extractionTime(t, timerRevealPage({ after: BUSY_TIMERS }))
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
