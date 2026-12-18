'use strict'

const { default: test } = require('ava')

const { findScrollingLayers, forgetScrollingLayers } = require('../../src/page/scrolling-layers')
const { renderDeferred } = require('../../src/page/deferred')
const { openDocument } = require('./_page')

const KEY = 'probe'
const SETTLE_STEP_MS = 50
const QUIET_STEPS = 6
const TALL = '<div style="height:3000px;background:linear-gradient(#FFFFFF,#000000)"></div>'

const layerPage = (children, script = '') =>
  `<div id="layer" style="position:fixed;inset:0;overflow:hidden">${children}</div>
  <div style="height:4000px"></div>${script}`

const FOLLOWS_SCROLL = `<script>
  window.addEventListener('scroll', () => {
    document.getElementById('content').style.transform = 'translateY(' + -window.scrollY + 'px)'
  })
</script>`

const isScrollingLayer = page =>
  page.evaluate(
    key => globalThis[`${key}:scrolling-layers`].has(document.getElementById('layer')),
    KEY
  )

const findLayers = page => page.evaluate(`(${findScrollingLayers})({ documentKey: '${KEY}' })`)

const countSettleSteps = async page => {
  await page.evaluate(stepMs => {
    const schedule = window.setTimeout
    window.settleSteps = 0
    window.setTimeout = (callback, ms) => {
      if (ms === stepMs) window.settleSteps++
      return schedule(callback, ms)
    }
  }, SETTLE_STEP_MS)
  await findLayers(page)
  return page.evaluate(() => window.settleSteps)
}

const contentTop = page =>
  page.evaluate(() => document.getElementById('content').getBoundingClientRect().top)

test('a layer is followed through its tallest child, wherever that child sits', async t => {
  const { page } = await openDocument(
    t,
    layerPage(
      `<div id="content">${TALL}</div><footer style="height:40px"></footer>`,
      FOLLOWS_SCROLL
    )
  )
  await findLayers(page)
  t.true(await isScrollingLayer(page))
})

const followsScrollAfter = delayMs => `<script>
  window.addEventListener('scroll', () => {
    const top = window.scrollY
    setTimeout(() => {
      document.getElementById('content').style.transform = 'translateY(' + -top + 'px)'
    }, ${delayMs})
  })
</script>`

const latePage = (t, delayMs) =>
  openDocument(t, layerPage(`<div id="content">${TALL}</div>`, followsScrollAfter(delayMs)))

for (const delayMs of [80, 150, 250]) {
  test(`a layer whose scroll handler runs ${delayMs} ms late is followed and left where it was`, async t => {
    const { page } = await latePage(t, delayMs)
    await findLayers(page)
    t.true(await isScrollingLayer(page))
    t.is(await contentTop(page), 0)
  })
}

test('a late layer on a page scrolled to its bottom just before is followed and left where it was', async t => {
  const { page } = await latePage(t, 150)
  const bottom = await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight)
    return window.scrollY
  })
  await page.evaluate(
    () =>
      new Promise(resolve =>
        window.requestAnimationFrame(() => window.requestAnimationFrame(resolve))
      )
  )
  await findLayers(page)
  t.true(await isScrollingLayer(page))
  t.is(await contentTop(page), -bottom)
})

test('a layer that moves part of the way, rests, then moves the rest is followed', async t => {
  const { page } = await openDocument(
    t,
    layerPage(
      `<div id="content">${TALL}</div>`,
      `<script>
        window.addEventListener('scroll', () => {
          const top = window.scrollY
          const moveTo = y => {
            document.getElementById('content').style.transform = 'translateY(' + -y + 'px)'
          }
          setTimeout(() => moveTo(top / 4), 200)
          setTimeout(() => moveTo(top), 400)
        })
      </script>`
    )
  )
  await findLayers(page)
  t.true(await isScrollingLayer(page))
})

test('a layer that follows at once is waited for only before the scroll', async t => {
  const { page } = await openDocument(
    t,
    layerPage(`<div id="content">${TALL}</div>`, FOLLOWS_SCROLL)
  )
  const steps = await countSettleSteps(page)
  t.true(steps < QUIET_STEPS * 2, String(steps))
})

test('a tall fixed layer that stays still is waited for twice, then found at rest at once', async t => {
  const { page } = await openDocument(t, layerPage(TALL))
  t.is(await countSettleSteps(page), QUIET_STEPS * 2 + 1)
  t.false(await isScrollingLayer(page))
})

const renderedRules = async (t, body, head) => {
  const { page } = await openDocument(t, body, head)
  await page.evaluate(`(${renderDeferred})({ documentKey: '${KEY}' })`)
  return page.evaluate(key => {
    const sheet = globalThis[`${key}:render-deferred`]
    return sheet ? [...sheet.cssRules].map(rule => rule.cssText) : []
  }, KEY)
}

test('deferred sections sharing a class but not their containment get no shared rule', async t => {
  t.deepEqual(
    await renderedRules(
      t,
      '<section class="panel" style="contain:size;height:100px"></section><section class="panel"><div style="height:100px"></div></section><section id="lone"></section>',
      '<style>.panel, #lone { content-visibility: auto }</style>'
    ),
    ['#lone { content-visibility: visible !important; contain: layout style paint !important; }']
  )
})

test('deferred sections sharing a class and their containment get one rule', async t => {
  t.deepEqual(
    await renderedRules(
      t,
      '<section class="panel"></section><section class="panel"></section>',
      '<style>.panel { content-visibility: auto; contain: size }</style>'
    ),
    [
      'section.panel { content-visibility: visible !important; contain: size layout style paint !important; }'
    ]
  )
})

test('a class shared with a section that is not deferred gets no rule', async t => {
  t.deepEqual(
    await renderedRules(
      t,
      '<section class="panel" style="content-visibility:auto"></section><section class="panel"></section>',
      ''
    ),
    []
  )
})

test('a deferred section the page does not show gets no rule', async t => {
  t.deepEqual(
    await renderedRules(
      t,
      '<div hidden><section id="hidden"></section></div>',
      '<style>#hidden { content-visibility: auto }</style>'
    ),
    []
  )
})

test('rules stop at the section cap', async t => {
  const rules = await renderedRules(
    t,
    Array.from({ length: 501 }, (_, index) => `<section id="s${index}"></section>`).join(''),
    '<style>section { content-visibility: auto; height: 1px }</style>'
  )
  t.is(rules.length, 500)
})

test('judging stops at the selector cap, rejected selectors included', async t => {
  const rejected = Array.from(
    { length: 1000 },
    (_, index) =>
      `<section class="r${index}"></section><section class="r${index}" style="content-visibility:visible"></section>`
  ).join('')
  t.deepEqual(
    await renderedRules(
      t,
      `${rejected}<section id="late"></section>`,
      '<style>section { content-visibility: auto; height: 1px }</style>'
    ),
    []
  )
})

test('thousands of deferred sections sharing a class are judged once', async t => {
  const { page } = await openDocument(
    t,
    '<section class="panel"></section>'.repeat(2000),
    '<style>.panel { content-visibility: auto; height: 1px }</style>'
  )
  const queries = await page.evaluate(`(() => {
    let count = 0
    const query = Document.prototype.querySelectorAll
    Document.prototype.querySelectorAll = function (...args) { count++; return query.apply(this, args) }
    ;(${renderDeferred})({ documentKey: '${KEY}' })
    Document.prototype.querySelectorAll = query
    return count
  })()`)
  t.is(queries, 1)
})

const forgetLayers = page => page.evaluate(`(${forgetScrollingLayers})({ documentKey: '${KEY}' })`)

const RECORDS_SCROLL = `<script>
  window.scrollTops = []
  window.addEventListener('scroll', () => window.scrollTops.push(window.scrollY))
</script>`

const probeForgottenAfter = async (t, waitMs) => {
  const { page } = await openDocument(
    t,
    layerPage(`<div id="content">${TALL}</div>`, `${FOLLOWS_SCROLL}${RECORDS_SCROLL}`)
  )
  const probing = findLayers(page)
  await new Promise(resolve => setTimeout(resolve, waitMs))
  await forgetLayers(page)
  await probing
  return page.evaluate(
    key => ({
      scrollTops: window.scrollTops,
      kept: `${key}:scrolling-layers` in globalThis || `${key}:scrolling-probe` in globalThis
    }),
    KEY
  )
}

test('a probe forgotten before it scrolls never scrolls and publishes nothing', async t => {
  t.deepEqual(await probeForgottenAfter(t, 0), { scrollTops: [], kept: false })
})

const DRIFTS = '<style>@keyframes drift { to { transform: translateY(-40px) } }</style>'
const DRIFTING = '<div id="content" style="animation:drift 0.2s linear infinite alternate">'

test('a probe forgotten while its scroll settles leaves the scroll to whoever forgot it', async t => {
  const { page } = await openDocument(
    t,
    layerPage(`${DRIFTING}${TALL}</div>`, `${DRIFTS}${RECORDS_SCROLL}`)
  )
  const probing = findLayers(page)
  await page.waitForFunction(() => window.scrollY > 0)
  await page.evaluate(
    `(${forgetScrollingLayers})({ documentKey: '${KEY}', home: { top: 50, left: 0 } })`
  )
  await probing
  t.deepEqual(
    await page.evaluate(
      key => ({
        scrollY: window.scrollY,
        kept: `${key}:scrolling-layers` in globalThis || `${key}:scrolling-probe` in globalThis
      }),
      KEY
    ),
    { scrollY: 50, kept: false }
  )
})

test('a deferred section with no selector of its own adds no rule', async t => {
  const { page } = await openDocument(
    t,
    '<section class="wrap"><div>anonymous</div></section>',
    '<style>.wrap > div { content-visibility: auto; height: 100px }</style>'
  )
  await page.evaluate(`(${renderDeferred})({ documentKey: '${KEY}' })`)
  t.false(await page.evaluate(key => `${key}:render-deferred` in globalThis, KEY))
})

const GLIDE_MS = 300

test('forgetting the probe waits out a scroll the page is still animating, then scrolls home', async t => {
  const { page } = await openDocument(
    t,
    `<div style="height:5000px"></div>
    <script>
      window.glide = to => {
        const from = window.scrollY
        const start = performance.now()
        ;(function step (now) {
          const progress = Math.min(1, (now - start) / ${GLIDE_MS})
          window.scrollTo(0, from + (to - from) * progress)
          if (progress < 1) requestAnimationFrame(step)
        })(start)
      }
    </script>`
  )
  await page.evaluate(() => window.glide(1000))
  await page.waitForFunction(() => window.scrollY > 0)
  await page.evaluate(
    `(${forgetScrollingLayers})({ documentKey: '${KEY}', home: { top: 0, left: 0 }, waitsForRest: true })`
  )
  await new Promise(resolve => setTimeout(resolve, GLIDE_MS))
  t.is(await page.evaluate(() => window.scrollY), 0)
})

test('forgetting the probe scrolls home again when the page answers that scroll with one of its own', async t => {
  const { page } = await openDocument(
    t,
    `<div style="height:5000px"></div>
    <script>
      window.glide = to => {
        const from = window.scrollY
        const start = performance.now()
        ;(function step (now) {
          const progress = Math.min(1, (now - start) / ${GLIDE_MS})
          window.scrollTo(0, from + (to - from) * progress)
          if (progress < 1) requestAnimationFrame(step)
        })(start)
      }
    </script>`
  )
  await page.evaluate(async () => {
    window.scrollTo(0, 1000)
    await new Promise(resolve =>
      window.requestAnimationFrame(() => window.requestAnimationFrame(resolve))
    )
    let answered = false
    window.addEventListener('scroll', () => {
      if (answered) return
      answered = true
      window.glide(400)
    })
  })
  await page.evaluate(
    `(${forgetScrollingLayers})({ documentKey: '${KEY}', home: { top: 0, left: 0 }, waitsForRest: true })`
  )
  await new Promise(resolve => setTimeout(resolve, GLIDE_MS))
  t.is(await page.evaluate(() => window.scrollY), 0)
})

test('forgetting the probe leaves the scroll alone once its time is up, even when a blocked page wakes it late', async t => {
  const { page } = await openDocument(
    t,
    `<div style="height:5000px"></div>
    <script>
      window.scrollTo(0, 1000)
      requestAnimationFrame(() => requestAnimationFrame(() => {
        window.addEventListener('scroll', () => {
          const blockedUntil = Date.now() + 1100
          while (Date.now() < blockedUntil) {}
          window.scrollTo(0, 500)
        }, { once: true })
      }))
    </script>`
  )
  await page.waitForFunction(() => window.scrollY === 1000)
  await new Promise(resolve => setTimeout(resolve, 100))
  await page.evaluate(
    `(${forgetScrollingLayers})({ documentKey: '${KEY}', home: { top: 0, left: 0 }, waitsForRest: true })`
  )
  t.is(await page.evaluate(() => window.scrollY), 500)
})

test('forgetting the probe of a replaced document deletes its globals and leaves the scroll at once', async t => {
  const { page } = await openDocument(
    t,
    `<div style="height:5000px"></div>
    <script>
      ;(function drift () {
        window.scrollBy(0, 1)
        requestAnimationFrame(drift)
      })()
    </script>`
  )
  const started = Date.now()
  await page.evaluate(
    `(${forgetScrollingLayers})({ documentKey: '${KEY}', home: null, waitsForRest: true })`
  )
  t.true(Date.now() - started < 500, `took ${Date.now() - started}ms`)
})
