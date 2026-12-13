'use strict'

const { getBrowserContext } = require('@browserless/test/create')({
  timeout: 120000,
  pipe: (process.env.BRAND_TRANSPORT ?? 'pipe') === 'pipe'
})
const { default: test } = require('ava')

const createBrand = require('..')
const { servePage, LOREM } = require('./_fixture')

const REVEALED = '#7C3AED'
const MAX_HOSTILE_EXTRACTION_MS = 8000

const timerRevealPage = ({ hostile = false } = {}) => `<!doctype html>
<body style="margin:0;background:#FFFFFF;font:16px Helvetica,sans-serif;color:#111111">
  ${
    hostile
      ? '<script>window.timeweb = { stopRealtimeSimulation () {}, startRealtimeSimulation () {}, increment: () => new Promise(() => {}) }</script>'
      : ''
  }
  <p>${LOREM.repeat(3)}</p><div style="height:100vh"></div>
  <section class="reveal" style="padding:40px;overflow:hidden">
    <div class="panel" style="height:240px;background:${REVEALED};transform:translateX(120vw)"></div>
  </section>
  <script>
    new IntersectionObserver(([entry], observer) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      const panel = entry.target.querySelector('.panel')
      const startsAt = performance.now() + 1200
      const frame = now => {
        const progress = Math.min(1, Math.max(0, (now - startsAt) / 2000))
        panel.style.transform = 'translateX(' + 120 * (1 - progress) + 'vw)'
        if (progress < 1) requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
    }).observe(document.querySelector('.reveal'))
  </script>
</body>`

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
  t.is(await page.evaluate(() => typeof window.timeweb), 'object')
  await page.goto(url)
  t.is(await page.evaluate(() => typeof window.timeweb), 'undefined')
})

test('a clock installed twice runs once', async t => {
  const { page } = await openPage(t)
  await createBrand.installClock(page)
  await createBrand.installClock(page)
  await page.goto(await servePage(t, timerRevealPage()))
  const runs = await page.evaluate(async () => {
    const before = performance.now()
    await new Promise(resolve => setTimeout(resolve, 200))
    return performance.now() - before
  })
  t.true(runs >= 150 && runs < 400, `${runs}ms of page time in 200ms`)
})

test('a page that replaces the clock with one that never returns still gets its extraction', async t => {
  const { page } = await openPage(t)
  await createBrand.installClock(page)
  await page.goto(await servePage(t, timerRevealPage({ hostile: true })))
  const startedAt = Date.now()
  const { colors } = await createBrand.extract(page)
  t.true(Date.now() - startedAt < MAX_HOSTILE_EXTRACTION_MS)
  t.is(colors.background, '#FFFFFF')
})
