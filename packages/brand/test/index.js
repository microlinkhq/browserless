'use strict'

const sessionModule = require('../src/session')
const { MAX_SESSION_BYTES } = require('../src')
const EMPTY_RAW = require('../src/derive/empty-raw')
const { MAX_TALLY_ENTRIES, MAX_FAMILY_LENGTH, MAX_FONT_FACES } = require('../src/limits')

const { MAX_MESSAGE_BYTES } = sessionModule

const TRANSPORT = process.env.BRAND_TRANSPORT ?? 'pipe'
const { withOfflineArgs } = require('@browserless/test/offline')
const { runServer } = require('@browserless/test')
const { demuxPipe } = require('../src/session/demux')
const { getBrowserContext } = require('@browserless/test/create')({
  timeout: 120000,
  pipe: TRANSPORT === 'pipe'
})
const { monitorEventLoopDelay } = require('perf_hooks')
const { default: test } = require('ava')

const createBrand = require('..')
const { extractComplete, serveFixture, servePage, serveRoutes, LOREM } = require('./_fixture')
const { findScrollingLayers } = require('../src/page/scrolling-layers')
const { candidateBoxes, probeCandidates, measureScreen } = require('../src/page/screen')
const { finishForcedTransitions } = require('../src/page/transitions')

const WITH_CLOCK = process.env.BRAND_CLOCK !== 'off'
const clockTest = WITH_CLOCK ? test : test.skip

const openPage = async t => {
  const browserless = await getBrowserContext(t)
  const page = await browserless.page()
  t.teardown(() => page.isClosed() || page.close())
  if (WITH_CLOCK) await createBrand.installClock(page)
  return { page, brand: createBrand({ goto: browserless.goto }) }
}

const extract = async (t, url, opts) => {
  const { page, brand } = await openPage(t)
  return brand(page)(url, opts)
}

const html = body => `<!doctype html><html><head><meta charset="utf-8"><style>
  body { margin: 0; font-family: Helvetica, sans-serif; color: #111111; }
  .button { display: inline-block; padding: 12px 24px; color: #FFFFFF; text-decoration: none; }
</style></head><body><p>${LOREM.repeat(4)}</p>${body}</body></html>`

test('colors: roles from paint, text and controls', async t => {
  const { colors } = await extract(t, await serveFixture(t))
  t.like(colors, {
    primary: '#533AFD',
    accent: null,
    background: '#FFFFFF',
    surface: '#F8FAFD',
    inverse: '#0D1738',
    text: '#061B31',
    textMuted: '#50617A',
    border: '#E5EDF5'
  })
  t.is(colors.palette[0].hex, '#FFFFFF')
  t.false(colors.palette.some(({ hex }) => hex.startsWith('#000000')))
  t.deepEqual(colors.variables, {
    '--border': '#E5EDF5',
    '--brand-font': 'Georgia, serif',
    '--page-max-width': '1080px'
  })
})

test('typography: scale by characters and fonts by usage', async t => {
  const { typography } = await extract(t, await serveFixture(t))
  t.like(typography.scale, {
    h1: { font: 'Helvetica', size: 48, weight: 300, lineHeight: 55.2, letterSpacing: -0.96 },
    h2: { size: 32 },
    lead: { size: 22 },
    body: { font: 'Helvetica', size: 16, weight: 300, lineHeight: 22.4, letterSpacing: 0 },
    code: { font: 'Menlo', size: 14 }
  })
  t.is(typography.scale.h3, null)
  t.deepEqual(
    typography.fonts.map(({ family, role }) => [family, role]),
    [
      ['Helvetica', 'sans'],
      ['Menlo', 'mono']
    ]
  )
})

test('layout: spacing, radius, shadows, width, and breakpoints from a cross-origin sheet', async t => {
  const { layout } = await extract(t, await serveFixture(t))
  t.deepEqual(layout, {
    spacing: { base: 8, scale: [8, 16, 24, 32, 48, 64] },
    radius: { scale: [4, 6, 8], full: true },
    shadows: ['0 16px 32px 0 #32325D1F'],
    maxWidth: 1080,
    breakpoints: [768, 1024, 1440],
    motion: { durations: [150], easings: ['ease'] }
  })
})

test('components: buttons with forced hover, input with forced focus, card and nav', async t => {
  const { components } = await extract(t, await serveFixture(t))
  t.deepEqual(components.button.primary, {
    background: '#533AFD',
    color: '#FFFFFF',
    radius: 4,
    padding: [15.5, 24, 16.5, 24],
    size: 16,
    weight: 400,
    border: null,
    hover: { background: '#4434D4' }
  })
  t.like(components.button.secondary, {
    background: '#FFFFFF',
    color: '#533AFD',
    border: '1px solid #B9B9F9'
  })
  t.deepEqual(components.link, { color: '#533AFD', decoration: 'none' })
  t.like(components.input, {
    border: '1px solid #E5EDF5',
    radius: 8,
    focus: { borderColor: '#533AFD' }
  })
  t.deepEqual(components.card, {
    background: null,
    radius: 6,
    padding: [24, 24, 24, 24],
    border: '1px solid #E5EDF5',
    shadow: '0 16px 32px 0 #32325D1F'
  })
  t.deepEqual(components.nav, { height: 64, background: '#FFFFFF', sticky: true })
})

test('hidden controls never count, a control revealed once it is scrolled into view does', async t => {
  const url = await servePage(
    t,
    html(`
      <nav style="display:none"><a class="button" style="background:#E11D48" href="/a">Hidden</a></nav>
      <div style="visibility:hidden"><a class="button" style="background:#F59E0B" href="/b">Closed</a></div>
      <div style="opacity:0"><a class="button" style="background:#22C55E" href="/c">Faded</a></div>
      <div class="aos-init" style="opacity:0"><a class="button" style="background:#A855F7" href="/e">Never revealed</a></div>
      <div style="height:2000px"></div>
      <div class="aos-init" id="reveal" style="opacity:0"><a class="button" style="background:#0EA5E9" href="/d">Reveal</a></div>
      <script>
        new IntersectionObserver(entries => entries.forEach(entry => {
          if (entry.isIntersecting) entry.target.style.opacity = '1'
        })).observe(document.getElementById('reveal'))
      </script>
    `)
  )
  const { colors, components } = await extract(t, url)
  t.is(colors.primary, '#0EA5E9')
  t.is(components.button.primary.background, '#0EA5E9')
  t.is(components.button.secondary, null)
})

test('the browser default link blue is never primary', async t => {
  const url = await servePage(t, html('<p><a href="/docs">Read the docs</a></p>'))
  const { colors, components } = await extract(t, url)
  t.is(colors.primary, null)
  t.is(components.link.color, '#0000EE')
})

test('extraction leaves the page as it found it', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      html(`<style>.cta { transition: background 200ms ease } .cta:hover { background: #4434D4 }</style>
        <a class="button cta" style="background:#533AFD" href="/x">Start now</a>`)
    )
  )
  await createBrand.extract(page)
  const leftovers = await page.evaluate(() => {
    const cta = document.querySelector('.cta')
    return {
      transition: window.getComputedStyle(cta).transitionDuration,
      hovered: document.querySelectorAll(':hover:not(html):not(body)').length,
      focused: document.activeElement === document.body
    }
  })
  t.deepEqual(leftovers, { transition: '0.2s', hovered: 0, focused: true })
  const candidates = await page
    .mainFrame()
    .isolatedRealm()
    .evaluate(() =>
      Object.keys(globalThis).some(key => key.startsWith('__browserlessBrandCandidates'))
    )
  t.false(candidates)
})

test('a disabled group is left out of the result', async t => {
  const brand = await extract(t, await serveFixture(t), {
    groups: { components: false, layout: false }
  })
  t.deepEqual(Object.keys(brand), ['colors', 'typography', 'partial'])
})

test('extract reads a page that is already prepared', async t => {
  const { page } = await openPage(t)
  await page.goto(await serveFixture(t))
  const { colors, partial } = await createBrand.extract(page)
  t.is(colors.primary, '#533AFD')
  t.false(partial)
})

test('a control mid entrance animation counts on a page whose animations still run', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      html(`<style>@keyframes enter { from { opacity: 0 } to { opacity: 1 } }</style>
        <div style="opacity:0;animation:enter 1s 60s forwards"><a class="button" style="background:#0EA5E9" href="/d">Enter</a></div>
        <div style="opacity:0"><a class="button" style="background:#22C55E" href="/c">Faded</a></div>`)
    )
  )
  const { colors } = await createBrand.extract(page)
  t.is(colors.primary, '#0EA5E9')
})

const HTML = { 'content-type': 'text/html' }
const CSS = { 'content-type': 'text/css' }

test('hover is forced on a page whose Content-Security-Policy blocks inline styles', async t => {
  const url = await serveRoutes(t, {
    '/': {
      headers: { ...HTML, 'content-security-policy': "style-src 'self'" },
      body: '<!doctype html><link rel="stylesheet" href="/site.css"><a class="button" href="/x">Start now</a>'
    },
    '/site.css': {
      headers: CSS,
      body: '.button { display: inline-block; padding: 12px 24px; background: #E11D48; color: #FFFFFF; transition: background-color 5s; } .button:hover { background: #9F1239; }'
    }
  })
  const { components } = await extract(t, url)
  t.deepEqual(components.button.primary.hover, { background: '#9F1239' })
})

test('the page never sees the extraction', async t => {
  const { page } = await openPage(t)
  const url = await servePage(
    t,
    html(`<a class="button" style="background:#E11D48" href="/x">Start now</a>
      <script>
        window.records = []
        new MutationObserver(records => window.records.push(...records.map(r => r.type + ':' + (r.attributeName || r.target.nodeName))))
          .observe(document, { subtree: true, childList: true, attributes: true })
      </script>`)
  )
  await page.goto(url)
  await createBrand.extract(page)
  t.deepEqual(await page.evaluate(() => window.records), [])
})

test('an SVG document returns a result instead of throwing', async t => {
  const url = await serveRoutes(t, {
    '/logo.svg': {
      headers: { 'content-type': 'image/svg+xml' },
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="#E11D48"/></svg>'
    }
  })
  const { page } = await openPage(t)
  await page.goto(url.replace(/\/$/, '') + '/logo.svg')
  const { colors } = await createBrand.extract(page)
  t.is(colors.text, null)
})

test('SVG paths do not use up the element budget', async t => {
  const paths = '<path d="M0 0h1v1z"/>'.repeat(6000)
  const url = await servePage(
    t,
    html(
      `<svg width="10" height="10">${paths}</svg><a class="button" style="background:#E11D48" href="/x">Start now</a>`
    )
  )
  const { colors } = await extract(t, url)
  t.is(colors.primary, '#E11D48')
})

test('controls inside an open shadow root count', async t => {
  const url = await servePage(
    t,
    html(`<brand-cta></brand-cta><script>
      customElements.define('brand-cta', class extends HTMLElement {
        connectedCallback () {
          this.attachShadow({ mode: 'open' }).innerHTML =
            '<style>a { display: inline-block; padding: 12px 24px; background: #E11D48; color: #FFFFFF } a:hover { background: #9F1239 }</style><a href="/x">Start now</a>'
        }
      })
    </script>`)
  )
  const { colors, components } = await extract(t, url)
  t.is(colors.primary, '#E11D48')
  t.deepEqual(components.button.primary.hover, { background: '#9F1239' })
})

test('a visually hidden heading is not the h1', async t => {
  const url = await servePage(
    t,
    html(`<h1 style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);font-size:32px">Skip</h1>
      <h1 style="font-size:56px">Real hero</h1>`)
  )
  const { typography } = await extract(t, url)
  t.is(typography.scale.h1.size, 56)
})

test('a call to action after many navigation pills is still the primary button', async t => {
  const pills = Array.from(
    { length: 14 },
    (_, index) =>
      `<a class="button" style="background:#202020;padding-left:${
        10 + index
      }px" href="/${index}">Item</a>`
  ).join('')
  const url = await servePage(
    t,
    html(`<nav>${pills}</nav><a class="button" style="background:#E11D48" href="/x">Start now</a>`)
  )
  const { components } = await extract(t, url)
  t.is(components.button.primary.background, '#E11D48')
})

test('a transparent focus outline is not reported', async t => {
  const url = await servePage(
    t,
    html(`<style>
      input { border: 1px solid #DDDDDD; padding: 8px 16px }
      input:focus { outline: 2px solid transparent; border-color: #E11D48 }
    </style><input type="email">`)
  )
  const { components } = await extract(t, url)
  t.deepEqual(components.input.focus, { borderColor: '#E11D48' })
})

test('a translucent modern color keeps the channels of its opaque form', async t => {
  const url = await servePage(
    t,
    html(`<div style="height:400px;background:oklch(0.6 0.2 270 / 0.5)"></div>
      <div style="height:400px;background:oklch(0.6 0.2 270)"></div>`)
  )
  const { colors } = await extract(t, url)
  const hexes = colors.palette.map(({ hex }) => hex)
  t.true(hexes.includes('#5471F5'))
  t.true(hexes.includes('#5471F580'))
})

test('unresolvable variables are dropped, not painted black', async t => {
  const url = await servePage(
    t,
    html('<style>:root { --a: currentColor; --b: CanvasText; --c: #E11D48 }</style>')
  )
  const { colors } = await extract(t, url)
  t.deepEqual(colors.variables, { '--c': '#E11D48' })
})

test('stylesheets of a child frame are not the page design', async t => {
  const url = await serveRoutes(t, {
    '/': { headers: HTML, body: html('<iframe src="/child"></iframe>') },
    '/child': {
      headers: HTML,
      body: '<style>@media (min-width: 777px) { a { color: red } } a { transition: color 9s }</style><a>child</a>'
    }
  })
  const { layout } = await extract(t, url)
  t.deepEqual(layout.breakpoints, [])
  t.is(layout.motion, null)
})

test('line-height normal is measured from the rendered line', async t => {
  const url = await servePage(t, html(''))
  const { page, brand } = await openPage(t)
  const { typography } = await brand(page)(url)
  const rendered = await page.evaluate(() => {
    const range = document.createRange()
    range.selectNodeContents(document.querySelector('p').firstChild)
    return Math.round(range.getClientRects()[0].height * 100) / 100
  })
  t.is(typography.scale.body.lineHeight, rendered)
})

test('colors convert to uppercase hex, null when unparseable or invisible', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html('')))
  const createPaint = require('../src/page/paint')
  const values = [
    'not-a-color',
    'rgb(0 0 0)',
    'oklch(0.6 0.2 270 / 0.5)',
    'rgba(255, 0, 0, 0.001)',
    'rgb(255 0 0 / 0.1%)',
    'rgba(255, 0, 0, 0.999)'
  ]
  const colors = await page.evaluate(`${JSON.stringify(values)}.map((${createPaint})().toHex)`)
  t.deepEqual(colors, [null, '#000000', '#5471F580', null, null, '#FF0000'])
})

test('a document without a root element returns an empty result', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html('<script>document.documentElement.remove()</script>')))
  const { colors, components } = await createBrand.extract(page)
  t.is(colors.primary, null)
  t.is(components.button, null)
})

test('a page that blocks its main thread times out instead of hanging', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(t, html('<script>setTimeout(() => { while (true) {} }, 50)</script>'))
  )
  await new Promise(resolve => setTimeout(resolve, 200))
  const started = Date.now()
  await t.throwsAsync(createBrand.extract(page, { timeout: 1000 }), { code: 'EBRWSRTIMEOUT' })
  t.true(Date.now() - started < 3000)
})

test('a focus ring drawn with box-shadow is a focus state', async t => {
  const url = await servePage(
    t,
    html(`<style>input { border: 1px solid #CBD5E1; background: #FFFFFF; padding: 8px }
      input:focus { outline: none; box-shadow: 0 0 0 3px #93C5FD }</style>
      <input type="text" placeholder="Email">`)
  )
  const { components } = await extract(t, url)
  t.deepEqual(components.input.focus, { shadow: '0 0 0 3px #93C5FD' })
})

test('hover is read where a transition ends, in shadow roots and against an important transition', async t => {
  const url = await servePage(
    t,
    html(`<style>.b { background-color: #533AFD; transition: background-color 5s !important } .b:hover { background-color: #4434D4 }</style>
      <a class="button b" href="/x">Start now</a>
      <div id="host"></div>
      <script>
        const root = document.getElementById('host').attachShadow({ mode: 'open' })
        root.innerHTML = '<style>a { display: inline-block; padding: 12px 24px; color: #FFFFFF; background-color: #E11D48; transition: background-color 5s } a:hover { background-color: #BE123C }</style><a href="/y">Sign up</a><a href="/z">Sign up</a>'
      </script>`)
  )
  const { components } = await extract(t, url)
  const buttons = [components.button.primary, components.button.secondary]
  const hovers = Object.fromEntries(
    buttons.map(button => [button.background, button.hover?.background])
  )
  t.deepEqual(hovers, { '#E11D48': '#BE123C', '#533AFD': '#4434D4' })
})

test('skipping layout and typography still reads colors and components', async t => {
  const design = await extract(t, await serveFixture(t), {
    groups: { layout: false, typography: false }
  })
  t.deepEqual(Object.keys(design), ['colors', 'components', 'partial'])
  t.is(design.colors.primary, '#533AFD')
  t.is(design.components.button.primary.hover.background, '#4434D4')
})

const HOVER_PAGE = `<style>
    .cta { background: #533AFD; transition: background 200ms ease }
    .cta:hover { background: #4434D4 }
  </style>
  <a class="button cta" href="/x">Start now</a>`

const sessionHooks = new WeakMap()
const openSession = sessionModule.openSession
sessionModule.openSession = async (page, limits) => {
  const session = await openSession(page, limits)
  return sessionHooks.get(page)?.(session) ?? session
}

const recordProtocol = (page, { failing, hanging, slow } = {}) => {
  const calls = []
  sessionHooks.set(page, session => {
    calls.session = session
    const send = session.send
    session.send = async (method, params = {}) => {
      calls.push({ method, params, at: Date.now() })
      if (method === failing) throw new Error(`Protocol error (${method}): injected`)
      if (method === hanging) return new Promise(() => {})
      const response = await send(method, params)
      if (method === slow?.method) await new Promise(resolve => setTimeout(resolve, slow.ms))
      return response
    }
    const detach = session.detach
    session.detach = async () => {
      calls.push({ method: 'detach', params: {}, at: Date.now() })
      return detach()
    }
    return session
  })
  return calls
}

const PAGE_RESTORED = { transition: '0.2s', background: 'rgb(83, 58, 253)', hovered: 0 }

const pageLeftovers = page =>
  page.evaluate(() => ({
    transition: window.getComputedStyle(document.querySelector('.cta')).transitionDuration,
    background: window.getComputedStyle(document.querySelector('.cta')).backgroundColor,
    hovered: document.querySelectorAll(':hover:not(html):not(body)').length
  }))

const forcing = calls =>
  calls.filter(
    ({ method, params }) => method === 'CSS.forcePseudoState' && params.forcedPseudoClasses.length
  )

test('skipping every group but colors reads no stylesheet and forces no state', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  const calls = recordProtocol(page)
  const design = await createBrand.extract(page, {
    groups: { layout: false, typography: false, components: false }
  })
  t.deepEqual(Object.keys(design), ['colors', 'partial'])
  const methods = new Set(calls.map(({ method }) => method))
  t.false(methods.has('CSS.getStyleSheetText'))
  t.false(methods.has('CSS.createStyleSheet'))
  t.is(forcing(calls).length, 0)
  await createBrand.extract(page)
  t.true(forcing(calls).length > 0)
})

const MAX_EVENT_LOOP_STALL_MS = 500

test('a huge box-shadow is dropped without stalling the process', async t => {
  const layers = Array.from(
    { length: 20000 },
    (_, index) => `0 ${index % 9}px 1px rgba(0, 0, 0, 0.1)`
  ).join(',')
  const url = await servePage(
    t,
    html(`<div style="width:200px;height:200px;box-shadow:${layers}">card</div>`)
  )
  const loopDelay = monitorEventLoopDelay({ resolution: 10 })
  loopDelay.enable()
  const { layout } = await extract(t, url)
  loopDelay.disable()
  const stallMs = loopDelay.max / 1e6
  t.log(`longest event loop stall ${stallMs.toFixed(0)}ms`)
  t.true(stallMs < MAX_EVENT_LOOP_STALL_MS)
  t.false(layout.shadows.some(shadow => shadow.length > 2000))
})

test('a deadline that fires mid extraction stops it and still restores the page', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  const calls = recordProtocol(page, { slow: { method: 'DOM.getDocument', ms: 1000 } })
  await t.throwsAsync(createBrand.extract(page, { timeout: 300 }), { code: 'EBRWSRTIMEOUT' })
  await new Promise(resolve => setTimeout(resolve, 2000))
  const after = await page.evaluate(() => ({
    transition: window.getComputedStyle(document.querySelector('.cta')).transitionDuration
  }))
  t.is(forcing(calls).length, 0)
  t.false(calls.some(({ method }) => method === 'DOM.pushNodesByBackendIdsToFrontend'))
  const candidates = await page
    .mainFrame()
    .isolatedRealm()
    .evaluate(() =>
      Object.keys(globalThis).some(key => key.startsWith('__browserlessBrandCandidates'))
    )
  t.deepEqual(after, { transition: '0.2s' })
  t.false(candidates)
})

test('a deadline that fires while a state is forced answers partial and forces no further state', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  const calls = recordProtocol(page, { slow: { method: 'CSS.forcePseudoState', ms: 4000 } })
  const { partial } = await createBrand.extract(page, { timeout: 3000 })
  const answeredAt = Date.now()
  t.true(partial)
  await new Promise(resolve => setTimeout(resolve, 6000))
  t.true(forcing(calls).some(({ at }) => at < answeredAt))
  t.deepEqual(
    forcing(calls).filter(({ at }) => at > answeredAt),
    []
  )
})

const onRealm = (t, page, method, intercept) => {
  const isolated = page.mainFrame().isolatedRealm()
  const original = isolated[method]
  isolated[method] = function (script, ...args) {
    return intercept(String(script), () => original.call(this, script, ...args))
  }
  t.teardown(() => {
    isolated[method] = original
  })
}

const never = () => new Promise(() => {})

test('state candidates that are never listed leave the read partial, inside its deadline', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  onRealm(t, page, 'evaluateHandle', never)
  const { components, partial } = await createBrand.extract(page, { timeout: 6000 })
  t.true(partial)
  t.is(components.button.primary.hover, undefined)
})

test('state candidates that are never placed leave the read partial, inside its deadline', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  onRealm(t, page, 'evaluate', (script, evaluate) =>
    script.includes(String(candidateBoxes)) ? never() : evaluate()
  )
  const { components, partial } = await createBrand.extract(page, { timeout: 6000 })
  t.true(partial)
  t.is(components.button.primary.hover, undefined)
})

test('a forced state that never answers keeps the states read before it, marked partial', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  sessionHooks.set(page, session => {
    const send = session.send
    session.send = (method, params = {}) =>
      method === 'CSS.forcePseudoState' && params.forcedPseudoClasses.includes('focus')
        ? new Promise(() => {})
        : send(method, params)
    return session
  })
  const { components, partial } = await createBrand.extract(page, { timeout: 6000 })
  t.true(partial)
  t.deepEqual(components.button.primary.hover, { background: '#4434D4' })
})

const COVERED_AT_REST_PAGE = `<style>
    .cover { position: relative; display: inline-block }
    .cover i { position: absolute; inset: 0; background: #000000; pointer-events: none }
    .cta { background: #533AFD }
    .far { margin-top: 3000px; background: #533AFD }
    .cta:hover, .far:hover { background: #4434D4 }
  </style>
  <div class="cover"><a class="button cta" href="/x">Start now</a><i></i></div>
  <div><a class="button far" href="/y">Read more</a></div>`

const STATE_CAPTURE_SCALE = 0.5

const onStateCapture = (page, answer) => {
  let captures = 0
  sessionHooks.set(page, session => {
    const send = session.send
    session.send = (method, params = {}) => {
      const read = () => send(method, params)
      return method === 'Page.captureScreenshot' && params.clip.scale === STATE_CAPTURE_SCALE
        ? answer(++captures, read)
        : read()
    }
    return session
  })
}

test('a state whose control windows are not all read is left out, marked partial', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  onStateCapture(page, (nth, read) => (nth === 1 ? read() : never()))
  const { components, partial } = await createBrand.extract(page, { timeout: 3500 })
  t.true(partial)
  t.is(components.button.primary.hover, undefined)
  t.deepEqual(await pageLeftovers(page), PAGE_RESTORED)
})

test('base control windows read before the share ran out still judge their controls', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(COVERED_AT_REST_PAGE)))
  onStateCapture(page, (nth, read) => (nth === 1 ? read() : never()))
  const { components, partial } = await createBrand.extract(page, { timeout: 3500 })
  t.true(partial)
  t.is(components.button.primary.background, '#000000')
})

const nextTurn = () => new Promise(resolve => setImmediate(resolve))

test('a control window that answers after the share ran out judges no control', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(COVERED_AT_REST_PAGE)))
  let answerLate
  onStateCapture(
    page,
    (nth, read) =>
      new Promise(resolve => {
        answerLate = () => {
          const image = read()
          resolve(image)
          return image
        }
      })
  )
  onRealm(t, page, 'evaluate', async (script, evaluate) => {
    if (answerLate && script.includes(String(measureScreen))) {
      await answerLate()
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    return evaluate()
  })
  const { components, partial } = await createBrand.extract(page, { timeout: 3500 })
  t.true(partial)
  t.truthy(answerLate)
  t.is(components.button.primary.background, '#533AFD')
})

test('a control window placed after the share ran out is never captured', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  const calls = recordProtocol(page)
  const shareEndsAt = Date.now() + 3100
  let placedAt
  let onPlaced
  const placing = new Promise(resolve => {
    onPlaced = resolve
  })
  let probing = false
  onRealm(t, page, 'evaluate', async (script, evaluate) => {
    if (probing && script.includes(String(measureScreen))) {
      await placing
      await nextTurn()
    }
    if (!script.includes(String(probeCandidates))) return evaluate()
    probing = true
    await new Promise(resolve => setTimeout(resolve, shareEndsAt - Date.now()))
    const placed = await evaluate()
    placedAt = Date.now()
    onPlaced()
    return placed
  })
  const { partial } = await createBrand.extract(page, { timeout: 3500 })
  t.true(partial)
  t.truthy(placedAt)
  t.deepEqual(
    calls.filter(({ method, at }) => method === 'Page.getLayoutMetrics' && at >= placedAt),
    []
  )
})

test('states released past the share settle before the page is read again', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  const reads = []
  sessionHooks.set(page, session => {
    const send = session.send
    session.send = async (method, params = {}) => {
      if (method !== 'CSS.forcePseudoState') return send(method, params)
      if (params.forcedPseudoClasses.includes('focus')) return never()
      const response = await send(method, params)
      if (!params.forcedPseudoClasses.length) {
        reads.push('release')
        await new Promise(resolve => setTimeout(resolve, 30))
      }
      return response
    }
    return session
  })
  onRealm(t, page, 'evaluate', (script, evaluate) => {
    if (script.includes(String(finishForcedTransitions))) reads.push('settle')
    if (script.includes(String(measureScreen))) reads.push('measure')
    return evaluate()
  })
  await createBrand.extract(page, { timeout: 6000 })
  const released = reads.slice(reads.lastIndexOf('release'), reads.lastIndexOf('measure'))
  t.true(released.includes('settle'))
})

test('a session cut short while a state is forced, after screenshots stopped answering, forces no further state', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(`${HOVER_PAGE}<div id="sibling"></div>`)))
  const calls = recordProtocol(page)
  const recorded = sessionHooks.get(page)
  sessionHooks.set(page, session => {
    const wrapped = recorded(session)
    const send = wrapped.send
    let churning = false
    wrapped.send = async (method, params = {}) => {
      if (method === 'Page.captureScreenshot') return new Promise(() => {})
      const response = await send(method, params)
      if (method === 'CSS.forcePseudoState' && params.forcedPseudoClasses.length && !churning) {
        churning = true
        await page.evaluate(() => {
          const big = 'y'.repeat(1024 * 1024)
          const sibling = document.getElementById('sibling')
          let count = 0
          setInterval(() => {
            for (let index = 0; index < 3; index++) sibling.setAttribute('data-x', big + count++)
          }, 0)
        })
        await new Promise(resolve => setTimeout(resolve, 1500))
      }
      return response
    }
    return wrapped
  })
  const { partial } = await createBrand.extract(page, { timeout: 20000 })
  t.true(partial)
  t.true(calls.session.detached)
  t.is(forcing(calls).length, 1)
})

test('the extraction is finished, cleanup included, when it resolves', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  const calls = recordProtocol(page)
  await createBrand.extract(page)
  t.is(calls.at(-1).method, 'detach')
  t.true(calls.session.detached)
  t.deepEqual(await pageLeftovers(page), PAGE_RESTORED)
})

test('page scripts that replace DOM and CSSOM APIs cannot change the result', async t => {
  const sabotage = `<script>
    window.getComputedStyle = () => ({ getPropertyValue: () => '', backgroundColor: 'rgb(255, 0, 0)', color: 'rgb(255, 0, 0)' })
    Element.prototype.getBoundingClientRect = () => ({ top: 0, left: 0, width: 0, height: 0, right: 0, bottom: 0 })
    Element.prototype.checkVisibility = () => false
    document.createTreeWalker = () => { throw new Error('blocked') }
  </script>`
  const url = await servePage(
    t,
    html(`<a class="button" style="background:#E11D48" href="/x">Start now</a>${sabotage}`)
  )
  const { colors, components } = await extract(t, url)
  t.is(colors.primary, '#E11D48')
  t.is(components.button.primary.background, '#E11D48')
})

test('elements past the element budget are not read', async t => {
  const filler = '<i></i>'.repeat(6000)
  const url = await servePage(
    t,
    html(`<div>${filler}</div><a class="button" style="background:#E11D48" href="/x">Start now</a>`)
  )
  const { components } = await extract(t, url)
  t.is(components.button, null)
})

test('a color-only hover reports no border color', async t => {
  const url = await servePage(
    t,
    html(`<style>.prose a { color: #2563EB } .prose a:hover { color: #1D4ED8 }
      .flat { border: 0; color: #FFFFFF } .flat:hover { color: #FDE68A }</style>
      <p class="prose">${LOREM} <a href="/docs">Read the docs</a></p>
      <a class="button flat" style="background:#E11D48" href="/x">Start now</a>`)
  )
  const { components } = await extract(t, url)
  t.deepEqual(components.link.hover, { color: '#1D4ED8' })
  t.deepEqual(components.button.primary.hover, { color: '#FDE68A' })
})

test('a running CSS animation reads the same colors on every extraction', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      html(`<style>@keyframes pulse { from { background-color: #7C3AED } to { background-color: #C4B5FD } }
        .pulse { animation: pulse 1s infinite alternate }</style>
        <a class="button pulse" href="/x">Start now</a>`)
    )
  )
  const backgrounds = []
  for (let run = 0; run < 3; run++) {
    backgrounds.push((await createBrand.extract(page)).components.button.primary.background)
    await new Promise(resolve => setTimeout(resolve, 170))
  }
  t.deepEqual(backgrounds, ['#C4B5FD', '#C4B5FD', '#C4B5FD'])
})

test('a body painted over a different root background counts', async t => {
  const url = await servePage(
    t,
    `<!doctype html><html style="background:#FFFFFF"><body style="margin:0;background:#111111;min-height:100vh;color:#EEEEEE"><p>${LOREM.repeat(
      4
    )}</p></body></html>`
  )
  const { colors } = await extract(t, url)
  t.is(colors.background, '#111111')
})

test('a hidden subtree does not use up the element budget', async t => {
  const menu = `<nav style="display:none">${'<i></i>'.repeat(6000)}</nav>`
  const url = await servePage(
    t,
    html(`${menu}<a class="button" style="background:#E11D48" href="/x">Start now</a>`)
  )
  const { components } = await extract(t, url)
  t.is(components.button.primary.background, '#E11D48')
})

test('variable names longer than the cap are dropped', async t => {
  const longName = `--${'x'.repeat(300)}`
  const url = await servePage(t, html(`<style>:root { ${longName}: 12px; --short: 8px }</style>`))
  const { colors } = await extract(t, url)
  t.false(longName in colors.variables)
  t.is(colors.variables['--short'], '8px')
})

const collectRaw = async page => {
  const collect = require('../src/page/collect')
  const { pageScript } = require('../src/page/script')
  const options = {
    candidatesKey: '__brandTest',
    maxElements: 5000,
    maxVariables: 2000,
    maxVariableLength: 200,
    maxTallyEntries: MAX_TALLY_ENTRIES,
    maxFamilyLength: MAX_FAMILY_LENGTH,
    maxFontFaces: MAX_FONT_FACES
  }
  return page.mainFrame().isolatedRealm().evaluate(pageScript(collect, options))
}

test('font stacks and font faces are capped before they leave the page', async t => {
  const { page } = await openPage(t)
  const giant = `"${'F'.repeat(5000)}", sans-serif`
  await page.goto(await servePage(t, html(`<p style='font-family:${giant}'>${LOREM}</p>`)))
  await page.evaluate(() => {
    for (let index = 0; index < 300; index++) {
      document.fonts.add(new window.FontFace(`Face ${index}`, 'local(nothing)'))
    }
  })
  const raw = await collectRaw(page)
  t.true(raw.families.every(([family]) => family.length <= 1000))
  t.true(raw.textStyles.every(([style]) => style.family.length <= 1000))
  t.true(raw.fonts.length <= 200)
})

test('the scroll is restored until the page rests only when the extraction waits for its cleanup', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  const realm = page.mainFrame().isolatedRealm()
  const evaluateInRealm = realm.evaluate.bind(realm)
  const waits = []
  let hangsProbe = false
  realm.evaluate = (fn, ...args) => {
    if (fn.name === 'forgetScrollingLayers') waits.push(args[0].waitsForRest)
    const isProbe = typeof fn === 'string' && fn.includes('scrolling-probe')
    if (hangsProbe && isProbe) return new Promise(() => {})
    return evaluateInRealm(fn, ...args)
  }
  t.teardown(() => {
    realm.evaluate = evaluateInRealm
  })
  await createBrand.extract(page)
  hangsProbe = true
  await t.throwsAsync(createBrand.extract(page, { timeout: 1000 }), { code: 'EBRWSRTIMEOUT' })
  await new Promise(resolve => setTimeout(resolve, 500))
  t.deepEqual(waits, [true, false])
})

test('an extraction that fails still cleans up before it rejects', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  const calls = recordProtocol(page, { failing: 'DOM.pushNodesByBackendIdsToFrontend' })
  const realm = page.mainFrame().isolatedRealm()
  const evaluateInRealm = realm.evaluate.bind(realm)
  const cleared = []
  realm.evaluate = async (fn, ...args) => {
    const value = await evaluateInRealm(fn, ...args)
    if (['clearCandidates', 'stopRenderingDeferred', 'forgetScrollingLayers'].includes(fn.name)) {
      cleared.push(fn.name)
    }
    return value
  }
  t.teardown(() => {
    realm.evaluate = evaluateInRealm
  })
  await t.throwsAsync(createBrand.extract(page))
  t.deepEqual(cleared.sort(), ['clearCandidates', 'forgetScrollingLayers', 'stopRenderingDeferred'])
  t.is(calls.at(-1).method, 'detach')
  t.true(calls.session.detached)
  t.deepEqual(await pageLeftovers(page), PAGE_RESTORED)
})

test('hover on a button whose label and fill live in its children', async t => {
  const url = await servePage(
    t,
    html(`<style>
      .cta { position: relative; display: inline-block; padding: 12px 24px; text-decoration: none }
      .cta::before { content: ''; position: absolute; inset: 0; background: #E11D48; z-index: -1 }
      .cta:hover::before { background: #9F1239 }
      .cta span { color: #FFFFFF }
      .cta:hover span { color: #FDE68A }
    </style>
    <a class="cta" href="/x"><span>Start now</span></a>`)
  )
  const { components } = await extract(t, url)
  t.like(components.button.primary, { background: '#E11D48', color: '#FFFFFF' })
  t.deepEqual(components.button.primary.hover, { background: '#9F1239', color: '#FDE68A' })
})

test('a candidate whose ancestors hold a huge DOM is not forced, so Chrome never pushes it to Node', async t => {
  const { page } = await openPage(t)
  const siblings = `<i hidden data-x="${'x'.repeat(1000)}"></i>`.repeat(300)
  await page.goto(await servePage(t, html(`${HOVER_PAGE}${siblings}`)))
  const calls = recordProtocol(page)
  const { components } = await createBrand.extract(page)
  t.is(components.button.primary.background, '#533AFD')
  const pushes = calls.filter(({ method }) => method === 'DOM.pushNodesByBackendIdsToFrontend')
  t.true(pushes.every(({ params }) => params.backendNodeIds.length === 0) || pushes.length === 0)
  t.is(forcing(calls).length, 0)
})

test('controls inside display: contents wrappers count', async t => {
  const url = await servePage(
    t,
    html(
      '<div style="display:contents"><a class="button" style="background:#E11D48" href="/x">Start now</a></div>'
    )
  )
  const { components } = await extract(t, url)
  t.is(components.button.primary.background, '#E11D48')
})

const DEMO_BUTTONS =
  '<button class="button" style="background:#FF5E1F;border:0">Enter</button>'.repeat(3)

for (const [name, attributes] of [
  ['hidden from assistive technology', 'aria-hidden="true"'],
  ['drawn as one image', 'role="img"']
]) {
  test(`buttons of a product demo ${name} set neither primary nor the primary button`, async t => {
    const url = await servePage(
      t,
      html(`<a class="button" style="background:#0EA5E9" href="/start">Start building</a>
        <section><div ${attributes}><div>${DEMO_BUTTONS}</div></div></section>`)
    )
    const { colors, components } = await extract(t, url)
    t.is(colors.primary, '#0EA5E9')
    t.is(components.button.primary.background, '#0EA5E9')
  })
}

const SELECTED_ROW = attributes =>
  `<nav aria-label="Files"><button class="button" ${attributes} style="background:#2A1EFF;border:0">index.js</button>
    <button class="button" style="background:none;border:0;color:#111111">styles.css</button></nav>`

const BLACK_CALLS_TO_ACTION = `<a class="button" style="background:#000000" href="/download">Download</a>
  <a class="button" style="background:#000000" href="/demo">Book a demo</a>`

for (const attributes of ['aria-current="true"', 'aria-current="page"']) {
  test(`a control marked ${attributes} is the current item, not a call to action`, async t => {
    const url = await servePage(t, html(`${SELECTED_ROW(attributes)}${BLACK_CALLS_TO_ACTION}`))
    const { colors, components } = await extract(t, url)
    t.not(colors.primary, '#2A1EFF')
    t.is(components.button.primary.background, '#000000')
  })
}

for (const value of ['false', 'FALSE', '']) {
  test(`a control marked aria-current="${value}" is a call to action`, async t => {
    const url = await servePage(
      t,
      html(`${SELECTED_ROW(`aria-current="${value}"`)}${BLACK_CALLS_TO_ACTION}`)
    )
    const { colors, components } = await extract(t, url)
    t.is(colors.primary, '#2A1EFF')
    t.is(components.button.primary.background, '#2A1EFF')
  })
}

for (const [name, markup] of [
  [
    'that cannot be selected',
    '<button class="button" style="background:#0EA5E9;border:0;user-select:none">Start</button>'
  ],
  [
    'inside the current step of a flow',
    '<div aria-current="step"><button class="button" style="background:#0EA5E9;border:0">Continue</button></div>'
  ]
]) {
  test(`a button ${name} is a call to action`, async t => {
    const url = await servePage(t, html(`${markup}${BLACK_CALLS_TO_ACTION}`))
    const { colors, components } = await extract(t, url)
    t.is(colors.primary, '#0EA5E9')
    t.is(components.button.primary.background, '#0EA5E9')
  })
}

test('a painted box over an invisible current button is not a call to action', async t => {
  const url = await servePage(
    t,
    html(`<div style="position:relative;width:160px;height:44px;padding:0 16px;box-sizing:border-box;background:#2A1EFF">Files
      <button aria-current="true" aria-label="Files" style="position:absolute;inset:0;width:100%;opacity:0"></button></div>
      ${BLACK_CALLS_TO_ACTION}`)
  )
  const { colors, components } = await extract(t, url)
  t.not(colors.primary, '#2A1EFF')
  t.is(components.button.primary.background, '#000000')
})

const demoStyles = count =>
  `<section><div aria-hidden="true">${Array.from({ length: count }, (_, index) =>
    `<button class="button" style="background:rgb(255,${index},30);border:0">Enter</button>`.repeat(
      2
    )
  ).join('')}</div></section>`

for (const [limit, styles] of [
  ['the hover and focus slots', 13],
  ['the control style cap', 200]
]) {
  test(`demo controls do not take ${limit} from the page's own button`, async t => {
    const url = await servePage(
      t,
      html(`<style>.cta{background:#0EA5E9}.cta:hover{background:#0369A1}</style>
        ${demoStyles(styles)}<a class="button cta" href="/start">Start building</a>`)
    )
    const { components } = await extract(t, url)
    t.is(components.button.primary.background, '#0EA5E9')
    t.is(components.button.primary.hover?.background, '#0369A1')
  })
}

test('controls set aside and the page ones share the cap of the raw list', async t => {
  const { page } = await openPage(t)
  await page.setContent(
    html(`${demoStyles(200)}<a class="button" style="background:#0EA5E9" href="/start">Start</a>`)
  )
  const { controls } = await collectRaw(page)
  t.is(controls.length, MAX_TALLY_ENTRIES)
  t.false(controls[0].aside)
})

test('the controls of a demo count when the page has no other control', async t => {
  const url = await servePage(
    t,
    html(
      `<section><div aria-hidden="true">${DEMO_BUTTONS}</div></section>${SELECTED_ROW(
        'aria-current="true"'
      )}`
    )
  )
  const { components } = await extract(t, url)
  t.is(components.button.primary.background, '#FF5E1F')
})

test('the only call to action still gets a color when it marks the current item', async t => {
  const url = await servePage(
    t,
    html(
      '<a class="button" aria-current="page" style="background:#0EA5E9" href="/">Start building</a>'
    )
  )
  const { colors, components } = await extract(t, url)
  t.is(colors.primary, '#0EA5E9')
  t.is(components.button.primary.background, '#0EA5E9')
})

test('an icon-only call to action with an accessible name or an icon is a control, an empty one is not', async t => {
  const size = 'width:48px;height:48px;box-sizing:border-box'
  const url = await servePage(
    t,
    html(`<button aria-label="Search" style="padding:0;border:0;background:none;${size}"><div style="background:#DA1249;width:48px;height:48px"></div></button>
      <a class="button" style="background:#0EA5E9" href="/m"><svg width="16" height="16"><circle cx="8" cy="8" r="6"/></svg></a>
      <a class="button" style="background:#22C55E;${size}" href="/n"></a>`)
  )
  const { components } = await extract(t, url)
  const backgrounds = [components.button.primary, components.button.secondary]
    .map(button => button?.background)
    .sort()
  t.deepEqual(backgrounds, ['#0EA5E9', '#DA1249'])
})

test('reading only colors enables no DevTools domain', async t => {
  const { page } = await openPage(t)
  await page.goto(await serveFixture(t))
  const calls = recordProtocol(page)
  await createBrand.extract(page, {
    groups: { layout: false, typography: false, components: false }
  })
  t.deepEqual(
    calls.map(({ method }) => method).filter(method => method.endsWith('.enable')),
    []
  )
})

test('a padded label inside an unpadded link is a button', async t => {
  const label = 'display:inline-block;padding:6px 12px;background:#567B95;color:#fff'
  const url = await servePage(
    t,
    html(`<a href="/s" style="display:inline-block"><span style="${label}">Subscribe</span></a>
      <a href="/l" style="display:inline-block"><span style="${label}">Log in</span></a>`)
  )
  const { colors, components } = await extract(t, url)
  t.is(colors.primary, '#567B95')
  t.deepEqual(components.button.primary.padding, [6, 12, 6, 12])
})

test('a placeholder color hidden by its loaded image is not painted', async t => {
  const image =
    'data:image/svg+xml,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="#777"/></svg>'
    )
  const tile = color =>
    `<div style="width:300px;height:300px;background:${color}"><img src="${image}" style="width:300px;height:300px;display:block"></div>`
  const url = await servePage(
    t,
    html(`<div style="display:flex">${['#0068C0', '#C01878', '#07866A'].map(tile).join('')}</div>`)
  )
  const { colors } = await extract(t, url)
  t.false(colors.palette.some(({ hex }) => ['#0068C0', '#C01878', '#07866A'].includes(hex)))
  t.is(colors.primary, null)
})

test('the code style comes from a monospace element, and text in code never counts as body text', async t => {
  const url = await servePage(
    t,
    html(`<p style="font-family:Georgia, serif">Use <code style="font-family:Georgia, serif">flex</code> in markup. ${LOREM.repeat(
      8
    )}</p>
      <pre style="font-family:Menlo, monospace">${'const x = 1\n'.repeat(2000)}</pre>`)
  )
  const { typography } = await extract(t, url)
  t.is(typography.scale.code.font, 'Menlo')
  t.is(typography.scale.body.font, 'Georgia')
})

test('tallies leaving the page are capped, whatever the page holds', async t => {
  const { page } = await openPage(t)
  const stacks = Array.from(
    { length: 1000 },
    (_, index) => `<div style="font-family:Arial, f${index}">x</div>`
  ).join('')
  const cards = Array.from(
    { length: 300 },
    (_, index) =>
      `<div style="padding:16px;width:200px;height:80px;box-shadow:0 ${
        index + 1
      }px 2px #000">card</div>`
  ).join('')
  await page.goto(await servePage(t, html(stacks + cards)))
  const raw = await collectRaw(page)
  t.is(raw.families.length, 200)
  t.is(raw.cards.length, 200)
})

const rawOf = async (t, body) => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, `<!doctype html><body style="margin:0">${body}</body>`))
  return collectRaw(page)
}

test('text in a box too narrow to read is not counted', async t => {
  const raw = await rawOf(
    t,
    `<p style="width:2px;overflow:hidden;color:#E11D48">${LOREM}</p><p style="color:#111111">${LOREM}</p>`
  )
  t.false(raw.texts.some(([hex]) => hex === '#E11D48'))
})

test('text colors painted on as many characters are listed by hex', async t => {
  const raw = await rawOf(t, '<p style="color:#BBBBBB">abcd</p><p style="color:#AAAAAA">abcd</p>')
  t.deepEqual(raw.texts, [
    ['#AAAAAA', 4],
    ['#BBBBBB', 4]
  ])
})

const PARAGRAPH = 'A paragraph long enough to be read as body copy.'

const NOT_BODY_COPY = [
  ...['a', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'code', 'pre', 'kbd', 'samp'],
  ...['nav', 'header', 'footer', 'button']
]
const NOT_BODY_COPY_ROLES = [
  ...['link', 'heading', 'button', 'navigation', 'banner', 'contentinfo']
]

for (const [name, open, close] of [
  ...NOT_BODY_COPY.map(tag => [`<${tag}>`, tag, tag]),
  ...NOT_BODY_COPY_ROLES.map(role => [`role=${role}`, `div role="${role}"`, 'div'])
]) {
  for (const display of ['block', 'inline']) {
    test(`paragraph text leaves out a ${display} ${name}`, async t => {
      const raw = await rawOf(
        t,
        `<div style="color:#64748D">${PARAGRAPH}
          <${open} style="display:${display};color:#A00001"><span>${PARAGRAPH}</span></${close}>
        </div>`
      )
      t.deepEqual(
        raw.paragraphTexts.map(([hex]) => hex),
        ['#64748D']
      )
    })
  }
}

for (const [name, attributes] of [
  ['hidden from assistive technology', 'aria-hidden="true"'],
  ['hidden in capitals', 'aria-hidden="TRUE"'],
  ['drawn as one image', 'role="img"'],
  ['drawn as one image in capitals', 'role="IMG"'],
  ['drawn as one image by its ARIA 1.3 name', 'role="image"'],
  ['drawn as one image by its ARIA 1.3 name in capitals', 'role="IMAGE"'],
  ['whose first role is an image', 'role=" image img"'],
  ['that cannot be selected', 'style="user-select:none"']
]) {
  test(`text ${name} is a paragraph the page does not expose`, async t => {
    const raw = await rawOf(
      t,
      `<p style="color:#64748D;font-size:18px">${PARAGRAPH}</p>
      <section><div ${attributes}>
        <div><p style="color:#A00001;font-size:12px">${PARAGRAPH}</p></div>
      </div></section>`
    )
    const sizesOf = styles => styles.map(([{ size }]) => size).sort()

    t.deepEqual(raw.paragraphTexts.map(([hex]) => hex).sort(), ['#64748D', '#A00001'])
    t.deepEqual(sizesOf(raw.paragraphStyles), [12, 18])
    t.deepEqual(raw.exposedParagraphTexts, [['#64748D', PARAGRAPH.length]])
    t.deepEqual(sizesOf(raw.exposedParagraphStyles), [18])
  })
}

test('text a reader can select inside a box that cannot be selected is exposed', async t => {
  const raw = await rawOf(
    t,
    `<div style="user-select:none"><p style="user-select:text;color:#64748D">${PARAGRAPH}</p></div>
    <section><div aria-hidden="false"><p style="color:#111111">${PARAGRAPH}</p></div></section>`
  )
  t.deepEqual(raw.exposedParagraphTexts.map(([hex]) => hex).sort(), ['#111111', '#64748D'])
})

test('text with an automatic selection inside a box that cannot be selected is not exposed', async t => {
  const raw = await rawOf(
    t,
    `<div style="user-select:none"><p style="user-select:auto">${PARAGRAPH}</p></div>`
  )
  t.is(raw.paragraphTexts.length, 1)
  t.deepEqual(raw.exposedParagraphTexts, [])
})

test('text whose first role is not an image is exposed', async t => {
  const raw = await rawOf(t, `<div role="presentation img"><p>${PARAGRAPH}</p></div>`)
  t.is(raw.exposedParagraphTexts.length, 1)
})

const MODAL = attributes => `<div ${attributes}><p style="color:#A00001">${PARAGRAPH}</p></div>`

const MODAL_SCAN_BUDGET = 5000

const SHADOW = content => `<template shadowrootmode="open">${content}</template>`

const FADING_IN = `<style>@keyframes fade { from { opacity: 0 } to { opacity: 1 } }
  .fading { opacity: 0; animation: fade 2s 1s forwards }</style>`

const SLIDING_IN = `<style>@keyframes slide { from { left: -9999px } to { left: 0 } }
  .sliding { position: fixed; top: 0; left: -9999px; overflow: hidden; animation: slide 2s 1s forwards }</style>`

for (const [name, attributes, modal] of [
  ['marked by the aria-hidden library', 'data-aria-hidden="true"', ''],
  ['beside an open modal', '', MODAL('role="dialog" aria-modal="true"')],
  ['beside a modal in capitals', '', MODAL('aria-modal="TRUE"')],
  ['beside a modal that is fading in', '', FADING_IN + MODAL('aria-modal="true" class="fading"')],
  [
    'beside a modal that is sliding in',
    '',
    SLIDING_IN + MODAL('aria-modal="true" class="sliding"')
  ],
  [
    'beside a modal of no height',
    '',
    `<div aria-modal="true">${MODAL('style="position:fixed;top:0"')}</div>`
  ],
  ['beside a modal in a shadow root', '', `<div>${SHADOW(MODAL('aria-modal="true"'))}</div>`],
  [
    'beside a modal that draws in a shadow root',
    '',
    `<div aria-modal="true">${SHADOW(`Text ${MODAL('')}`)}</div>`
  ],
  [
    'beside a modal with text at the top of a shadow root',
    '',
    `<div aria-modal="true">${SHADOW(PARAGRAPH)}</div>`
  ],
  [
    'beside a modal with slotted text',
    '',
    `<div>${SHADOW('<div aria-modal="true"><slot></slot></div>')}${PARAGRAPH}</div>`
  ],
  [
    'beside a modal with a slotted paragraph',
    '',
    `<div>${SHADOW('<div aria-modal="true"><slot></slot></div>')}<p>${PARAGRAPH}</p></div>`
  ],
  [
    'beside a modal with the fallback text of a slot',
    '',
    `<div>${SHADOW(`<div aria-modal="true"><slot>${PARAGRAPH}</slot></div>`)}</div>`
  ],
  ['beside an open dialog element', '', `<dialog open><p>${PARAGRAPH}</p></dialog>`]
]) {
  test(`hidden text ${name} is exposed`, async t => {
    const raw = await rawOf(
      t,
      `<main><div aria-hidden="true" ${attributes}>
        <p style="color:#64748D">${PARAGRAPH}</p>
      </div><section>${modal}</section></main>`
    )
    t.true(raw.exposedParagraphTexts.some(([hex]) => hex === '#64748D'))
  })
}

for (const [name, inside, beside] of [
  ['beside a modal that is not displayed', '', MODAL('aria-modal="true" style="display:none"')],
  ['beside a transparent modal', '', MODAL('aria-modal="true" style="opacity:0"')],
  ['beside an invisible modal', '', MODAL('aria-modal="true" style="visibility:hidden"')],
  [
    'beside a modal off the left edge',
    '',
    MODAL('aria-modal="true" style="position:fixed;left:-9999px"')
  ],
  [
    'beside a modal off the right edge',
    '',
    MODAL('aria-modal="true" style="position:fixed;left:100vw"')
  ],
  [
    'beside a modal clipped away',
    '',
    `<div style="height:0;overflow:hidden">${MODAL('aria-modal="true"')}</div>`
  ],
  [
    'beside a modal whose panel is transparent',
    '',
    `<div aria-modal="true">${MODAL('style="opacity:0"')}</div>`
  ],
  [
    'beside a modal with transparent text',
    '',
    MODAL('aria-modal="true"').replace('#A00001', 'transparent')
  ],
  ['beside a modal with no text', '', '<div aria-modal="true" style="height:99px"></div>'],
  ['beside a dialog that is not modal', '', MODAL('role="dialog" aria-modal="false"')],
  ['beside a closed dialog element', '', `<dialog>${PARAGRAPH}</dialog>`],
  ['that draws a modal', MODAL('aria-modal="true"'), '']
]) {
  test(`hidden text ${name} is not exposed`, async t => {
    const raw = await rawOf(
      t,
      `<main><div aria-hidden="true">
        <p style="color:#64748D">${PARAGRAPH}</p>${inside}
      </div><section>${beside}</section></main>`
    )
    t.false(raw.exposedParagraphTexts.some(([hex]) => hex === '#64748D'))
  })
}

test('a modal elsewhere on the page does not expose hidden text', async t => {
  const raw = await rawOf(
    t,
    `<main><section><div aria-hidden="true"><p style="color:#64748D">${PARAGRAPH}</p></div></section></main>
    ${MODAL('aria-modal="true"')}`
  )
  t.false(raw.exposedParagraphTexts.some(([hex]) => hex === '#64748D'))
})

test('hidden text beside an open modal of the same shadow root is exposed', async t => {
  const raw = await rawOf(
    t,
    `<main><template shadowrootmode="open">
      <div aria-hidden="true"><p style="color:#64748D">${PARAGRAPH}</p></div>
      ${MODAL('aria-modal="true"')}
    </template></main>`
  )
  t.true(raw.exposedParagraphTexts.some(([hex]) => hex === '#64748D'))
})

test('an empty raw read has every field of a collected one', async t => {
  const collected = Object.keys(await rawOf(t, ''))
  t.deepEqual(
    collected.filter(field => !(field in EMPTY_RAW)),
    []
  )
})

test('hidden text after a clipped modal that is sliding in is exposed', async t => {
  const raw = await rawOf(
    t,
    `<main>${SLIDING_IN}${MODAL('aria-modal="true" class="sliding"')}
      <div aria-hidden="true"><p style="color:#64748D">${PARAGRAPH}</p></div></main>`
  )
  t.true(raw.exposedParagraphTexts.some(([hex]) => hex === '#64748D'))
})

test('looking for an open modal does not change what the modal shows now', async t => {
  const raw = await rawOf(
    t,
    `<main><style>@keyframes leave { from { left: 0 } to { left: -9999px } }
      .leaving { position: fixed; top: 0; left: 0; overflow: hidden; animation: leave 2s 1s forwards }</style>
      <div aria-hidden="true"><p style="color:#64748D">${PARAGRAPH}</p></div>
      ${MODAL('aria-modal="true" class="leaving"')}</main>`
  )
  t.false(raw.exposedParagraphTexts.some(([hex]) => hex === '#64748D'))
  t.true(raw.texts.some(([hex]) => hex === '#A00001'))
})

test('the modals of a page are searched for shown text up to a shared limit', async t => {
  const hidden = '<i></i>'.repeat(MODAL_SCAN_BUDGET)
  const raw = await rawOf(
    t,
    `<main><div aria-hidden="true"><p style="color:#64748D">${PARAGRAPH}</p></div>
    <div aria-modal="true">${hidden}</div><div aria-modal="true"><p>${PARAGRAPH}</p></div></main>`
  )
  t.false(raw.exposedParagraphTexts.some(([hex]) => hex === '#64748D'))
})

test('a modal nested thousands of elements deep does not fail the read', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      `<!doctype html><main><div aria-hidden="true"><p>${PARAGRAPH}</p></div>
      <section aria-modal="true" style="display:none"></section></main>`
    )
  )
  await page.evaluate(depth => {
    let node = document.querySelector('section')
    for (let level = 0; level < depth; level++) {
      node = node.appendChild(document.createElement('div'))
    }
  }, MODAL_SCAN_BUDGET)
  const raw = await collectRaw(page)
  t.is(raw.paragraphTexts.length, 1)
  t.deepEqual(raw.exposedParagraphTexts, [])
})

for (const [name, modal, isExposed] of [
  ['a modal draws', content => `<div aria-modal="true"><h2>Title</h2>${content}</div>`, false],
  [
    'beside a modal nested in another',
    content => `<div aria-modal="true">${content}${MODAL('aria-modal="true"')}</div>`,
    true
  ]
]) {
  test(`hidden text ${name} is ${isExposed ? 'exposed' : 'not exposed'}`, async t => {
    const hidden = `<div aria-hidden="true"><p style="color:#64748D">${PARAGRAPH}</p></div>`
    const raw = await rawOf(t, `<main>${modal(hidden)}</main>`)
    t.is(
      raw.exposedParagraphTexts.some(([hex]) => hex === '#64748D'),
      isExposed
    )
  })
}

test('the text of a hidden modal is not exposed', async t => {
  const raw = await rawOf(t, `<main>${MODAL('aria-modal="true" aria-hidden="true"')}</main>`)
  t.deepEqual(raw.exposedParagraphTexts, [])
})

test('a modal with a title before a long list is open', async t => {
  const raw = await rawOf(
    t,
    `<main><div aria-hidden="true"><p style="color:#64748D">${PARAGRAPH}</p></div>
    <div aria-modal="true"><h2>Title</h2><div>${'<i></i>'.repeat(
      MODAL_SCAN_BUDGET
    )}</div></div></main>`
  )
  t.true(raw.exposedParagraphTexts.some(([hex]) => hex === '#64748D'))
})

for (const [opacity, isOpen] of [
  [1, true],
  [0, false]
]) {
  test(`a modal whose text passes through a nested slot of opacity ${opacity} is ${
    isOpen ? 'open' : 'closed'
  }`, async t => {
    const inner = SHADOW('<div aria-modal="true"><slot></slot></div>')
    const raw = await rawOf(
      t,
      `<main><div aria-hidden="true"><p style="color:#64748D">${PARAGRAPH}</p></div>
      <div>${SHADOW(
        `<div>${inner}<slot style="display:block;opacity:${opacity}"></slot></div>`
      )}${PARAGRAPH}</div></main>`
    )
    t.is(
      raw.exposedParagraphTexts.some(([hex]) => hex === '#64748D'),
      isOpen
    )
  })
}

test('hidden text slotted beside an open modal of its host is exposed', async t => {
  const raw = await rawOf(
    t,
    `<main><div>${SHADOW(`<slot></slot>${MODAL('aria-modal="true"')}`)}
      <div aria-hidden="true"><p style="color:#64748D">${PARAGRAPH}</p></div>
    </div></main>`
  )
  t.true(raw.exposedParagraphTexts.some(([hex]) => hex === '#64748D'))
})

test('a long product mockup sets neither the body nor the text color', async t => {
  const { page, brand } = await openPage(t)
  const { typography, colors } = await brand(page)(
    await servePage(
      t,
      `<!doctype html><body>
      <p style="color:#64748D;font-size:18px">${PARAGRAPH.repeat(5)}</p>
      <section><div aria-hidden="true"><p style="color:#A00001;font-size:12px">${PARAGRAPH.repeat(
        12
      )}</p></div></section></body>`
    )
  )
  t.is(typography.scale.body.size, 18)
  t.is(colors.text, '#64748D')
})

for (const [attribute, dialog] of [
  ['inert', 'role="dialog" aria-modal="true"'],
  ['aria-hidden="true"', 'role="dialog" aria-modal="true"'],
  ['aria-hidden="true"', 'class="popup"']
]) {
  test(`a dialog with ${dialog} that marks the page behind it ${attribute} sets neither the body nor the text color`, async t => {
    const { page, brand } = await openPage(t)
    const { typography, colors } = await brand(page)(
      await servePage(
        t,
        `<!doctype html><body>
        <div ${attribute}><p style="color:#64748D;font-size:18px">${PARAGRAPH.repeat(12)}</p></div>
        <div ${dialog}>
          <p style="color:#A00001;font-size:12px">${PARAGRAPH.repeat(5)}</p>
        </div></body>`
      )
    )
    t.is(typography.scale.body.size, 18)
    t.is(colors.text, '#64748D')
  })
}

test('a block is a paragraph from 40 characters', async t => {
  const raw = await rawOf(
    t,
    `<div style="color:#64748D">${'a'.repeat(40)}</div><div style="color:#A00001">${'a'.repeat(
      39
    )}</div>`
  )
  t.deepEqual(raw.paragraphTexts, [['#64748D', 40]])
})

test('paragraph styles leave out links, menus and short blocks', async t => {
  const raw = await rawOf(
    t,
    `<nav style="font-size:13px">${PARAGRAPH}</nav>
    <p style="font-size:18px">${'a'.repeat(
      40
    )}<a href="#" style="font-size:14px">${PARAGRAPH}</a></p>
    <div style="font-size:15px">${'a'.repeat(39)}</div>`
  )
  t.deepEqual(
    raw.paragraphStyles.map(([{ size }, characters]) => [size, characters]),
    [[18, 40]]
  )
})

const paintedStack = async (t, stack) => {
  const { page, brand } = await openPage(t)
  const face =
    '@font-face{font-family:Loaded;size-adjust:200%;src:local("Arial"),local("Liberation Sans")}'
  const { typography } = await brand(page)(
    await servePage(
      t,
      `<!doctype html><style>${face}p{font-size:18px}</style>
      <p style="font-family:${stack}">${LOREM.repeat(3)}</p>
      <p><span id="painted" style="font-family:${stack}">illlliWWW</span>
      <span id="loaded" style="font-family:Loaded">illlliWWW</span></p>`
    )
  )
  const [painted, loaded] = await page.evaluate(() =>
    ['painted', 'loaded'].map(id => document.getElementById(id).offsetWidth)
  )
  return { painted, loaded, font: typography.scale.body.font }
}

for (const [stack, expected] of [
  ['ui-sans-serif, Loaded', 'Loaded'],
  ['-apple-system, Loaded', 'Loaded'],
  ['ui-serif, Loaded', 'Loaded'],
  ['system-ui, Loaded', 'system-ui'],
  ['serif, Loaded', 'serif'],
  ['sans-serif, Loaded', 'sans-serif'],
  ['monospace, Loaded', 'monospace'],
  ["'system-ui', Loaded", 'system-ui']
]) {
  test(`${stack} is reported as the font Chrome paints`, async t => {
    const { painted, loaded, font } = await paintedStack(t, stack)
    t.is(painted === loaded, expected === 'Loaded')
    t.is(font, expected)
  })
}

test('BlinkMacSystemFont is reported as the font Chrome paints on this platform', async t => {
  const { painted, loaded, font } = await paintedStack(t, 'BlinkMacSystemFont, Loaded')
  t.is(font, painted === loaded ? 'Loaded' : 'system-ui')
})

test('text styles leave out headings and code', async t => {
  const raw = await rawOf(
    t,
    `<h2 style="font-size:30px">${PARAGRAPH}</h2>
    <pre style="font-size:13px">${PARAGRAPH}</pre>
    <div style="font-size:18px">${PARAGRAPH}</div>`
  )
  t.deepEqual(
    raw.textStyles.map(([{ size }]) => size),
    [18]
  )
})

test('a paragraph split into inline-block words is measured whole', async t => {
  const words = LOREM.split(' ').map(word => `<span style="display:inline-block">${word}</span>`)
  const raw = await rawOf(t, `<p style="color:#64748D">${words.join(' ')}</p>`)
  t.deepEqual(
    raw.paragraphTexts.map(([hex]) => hex),
    ['#64748D']
  )
})

test('text of a display: contents element counts in its paragraph', async t => {
  const raw = await rawOf(
    t,
    `<div style="color:#64748D">Ten chars <span style="display:contents"><b>${PARAGRAPH}</b></span></div>
    <div style="color:#111111">Ten chars <span style="display:contents">${PARAGRAPH}</span></div>`
  )
  t.deepEqual(
    raw.paragraphTexts.map(([hex]) => hex),
    ['#111111', '#64748D']
  )
})

test('text of a display: contents element counts in the style of its paragraph', async t => {
  const raw = await rawOf(
    t,
    `<div style="font-size:18px"><span style="display:contents">${PARAGRAPH}</span></div>`
  )
  t.deepEqual(
    raw.paragraphStyles.map(([{ size }]) => size),
    [18]
  )
})

test('a paragraph split by inline elements is measured whole', async t => {
  const raw = await rawOf(
    t,
    '<p style="color:#64748D">Twenty characters ab<b style="color:#111111">bold words</b><a href="#" style="color:#533AFD">twelve chars</a></p>'
  )
  t.deepEqual(raw.paragraphTexts, [
    ['#64748D', 20],
    ['#111111', 10]
  ])
})

for (const display of ['inline', 'contents']) {
  test(`a paragraph with no p split by a display: ${display} element is measured whole`, async t => {
    const raw = await rawOf(
      t,
      `<div style="color:#64748D">${'a'.repeat(20)}<span style="display:${display}"><b>${'b'.repeat(
        20
      )}</b></span></div>`
    )
    t.deepEqual(raw.paragraphTexts, [['#64748D', 40]])
  })
}

for (const display of ['block', 'inline', 'inline-block', 'contents']) {
  test(`a display: ${display} paragraph of inline-block words is measured whole and alone`, async t => {
    const word = `<span style="display:inline-block">${'a'.repeat(15)}</span>`
    const raw = await rawOf(
      t,
      `<div><p style="display:${display};color:#64748D">${word.repeat(3)}</p>
      <p style="display:${display};color:#A00001">${'b'.repeat(25)}</p></div>`
    )
    t.deepEqual(raw.paragraphTexts, [['#64748D', 45]])
  })
}

const inShadow = (host, content) =>
  `<${host}><template shadowrootmode="open">${content}</template></${host}>`

test('block text a component paints is not part of the paragraph around it', async t => {
  const raw = await rawOf(
    t,
    `<p style="color:#64748D">${'a'.repeat(25)}${inShadow(
      'x-note',
      `<div style="color:#A00001">${'b'.repeat(25)}</div>`
    )}</p>`
  )
  t.deepEqual(raw.paragraphTexts, [])
})

test('inline text a component paints is part of the paragraph around it', async t => {
  const raw = await rawOf(
    t,
    `<p style="color:#64748D">${'a'.repeat(25)}${inShadow(
      'x-note',
      `<b>${'b'.repeat(25)}</b>`
    )}</p>`
  )
  t.deepEqual(raw.paragraphTexts, [['#64748D', 50]])
})

test('inline-block words slotted into the paragraph of a component are measured whole', async t => {
  const words = ['a', 'b', 'c']
    .map(letter => `<span style="display:inline-block">${letter.repeat(20)}</span>`)
    .join('')
  const raw = await rawOf(
    t,
    `<x-text style="color:#64748D"><template shadowrootmode="open"><p><slot></slot></p></template>${words}</x-text>`
  )
  t.deepEqual(raw.paragraphTexts, [['#64748D', 60]])
})

test('inline-block words a component wraps in display: contents join the paragraph around it', async t => {
  const word = `<b style="display:inline-block">${'b'.repeat(20)}</b>`
  const raw = await rawOf(
    t,
    `<p style="color:#64748D">${'a'.repeat(25)}${inShadow(
      'x-words',
      `<span style="display:contents">${word}</span>`
    )}</p>`
  )
  t.deepEqual(raw.paragraphTexts, [['#64748D', 45]])
})

test('inline-block labels outside a paragraph are not measured together', async t => {
  const label = `<span style="display:inline-block">${'a'.repeat(20)}</span>`
  const raw = await rawOf(t, `<div>${label.repeat(3)}</div>`)
  t.deepEqual(raw.paragraphTexts, [])
})

const slottedLines = (template, { around = 'div' } = {}) => {
  const line = `<span style="display:block">${'a'.repeat(25)}</span>`
  return `<${around} style="color:#64748D"><x-lines><template shadowrootmode="open">${template}</template>${line.repeat(
    2
  )}</x-lines></${around}>`
}

for (const [name, body] of [
  ['slotted into the paragraph of a component', slottedLines('<p><slot></slot></p>')],
  [
    'slotted through a component inside a paragraph',
    slottedLines('<slot></slot>', { around: 'p' })
  ],
  [
    'slotted into a component inside the paragraph of another',
    `<div style="color:#64748D">${inShadow(
      'x-outer',
      `<p>${slottedLines('<b><slot></slot></b>', { around: 'i' })}</p>`
    )}</div>`
  ]
]) {
  test(`block lines ${name} are measured whole`, async t => {
    const raw = await rawOf(t, body)
    t.deepEqual(raw.paragraphTexts, [['#64748D', 50]])
  })
}

test('block lines slotted into a block of a component are not part of the paragraph around it', async t => {
  const raw = await rawOf(t, slottedLines('<div><slot></slot></div>', { around: 'p' }))
  t.deepEqual(raw.paragraphTexts, [])
})

const slottedText = (template, text) =>
  `<x-text style="color:#64748D"><template shadowrootmode="open">${template}</template>${text}</x-text>`

test('text slotted straight into the paragraph of a component is measured with it', async t => {
  const raw = await rawOf(t, slottedText(`<p>${'b'.repeat(25)}<slot></slot></p>`, 'a'.repeat(25)))
  t.deepEqual(raw.paragraphTexts, [['#64748D', 50]])
})

test('paragraph text leaves out what is slotted straight into the nav of a component', async t => {
  const raw = await rawOf(t, slottedText('<nav><slot></slot></nav>', PARAGRAPH))
  t.deepEqual(raw.paragraphTexts, [])
})

test('paragraph text leaves out a component inside a nav', async t => {
  const raw = await rawOf(t, `<nav>${inShadow('x-menu', `<p>${PARAGRAPH}</p>`)}</nav>`)
  t.deepEqual(raw.paragraphTexts, [])
})

test('a heading counts its characters once, like any other text', async t => {
  const raw = await rawOf(
    t,
    '<h1 style="color:#111111">abcd</h1><div style="color:#64748D">abcdef</div>'
  )
  t.deepEqual(raw.texts, [
    ['#64748D', 6],
    ['#111111', 4]
  ])
})

test('text is the paragraph color on a page of larger headings', async t => {
  const { page, brand } = await openPage(t)
  const url = await servePage(
    t,
    `<!doctype html><body style="margin:0;color:#061B31">
      <h1>${LOREM}</h1><h2>${LOREM}</h2><p style="color:#64748D">${PARAGRAPH}</p></body>`
  )
  const { colors } = await brand(page)(url)
  t.is(colors.text, '#64748D')
})

test('a zero-width border with a style and a color is no border', async t => {
  const raw = await rawOf(
    t,
    '<a href="#" style="display:inline-block;padding:12px 24px;background:#533AFD;color:#FFFFFF;border:0 solid #E5E7EB">Start now</a>'
  )
  t.is(raw.controls[0].border, null)
})

test('a video with only a poster or only a source child is media over the paint', async t => {
  const raw = await rawOf(
    t,
    '<video poster="/poster.png" style="display:block;width:320px;height:180px"></video><video style="display:block;width:320px;height:180px"><source src="/clip.mp4" type="video/mp4"></video>'
  )
  t.is(raw.layers.filter(({ hex }) => hex === null).length, 2)
})

test('a submit input is a button and a text input is not', async t => {
  const input = type =>
    `<input type="${type}" value="Go" title="Go" style="padding:12px 24px;background:#E11D48;color:#FFFFFF;border:0;width:120px;height:44px">`
  t.is((await rawOf(t, input('submit'))).controls[0]?.background, '#E11D48')
  t.deepEqual((await rawOf(t, input('text'))).controls, [])
})

for (const [position, veil] of [
  ['fixed', true],
  ['sticky', true],
  ['static', false]
]) {
  test(`a large translucent ${position} box is ${
    veil ? '' : 'not '
  }a veil over the page`, async t => {
    const raw = await rawOf(
      t,
      `<div style="position:${position};top:0;width:100vw;height:100vh;background:rgba(0,0,0,0.5)"></div><div style="height:200vh"></div>`
    )
    const layer = raw.layers.find(({ hex }) => hex === '#00000080')
    t.is(Boolean(layer?.veil), veil)
  })
}

test('siblings whose inlined text would flood Node are counted, so the candidate is not forced', async t => {
  const { page } = await openPage(t)
  const siblings = `<div hidden>${'漢'.repeat(9999)}</div>`.repeat(40)
  await page.goto(await servePage(t, html(`${HOVER_PAGE}${siblings}`)))
  const calls = recordProtocol(page)
  const { components } = await createBrand.extract(page, { timeout: 20000 })
  t.is(components.button.primary.background, '#533AFD')
  t.is(forcing(calls).length, 0)
})

test('an image hides its own placeholder background, loaded or still lazy', async t => {
  const image =
    'data:image/svg+xml,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="#777"/></svg>'
    )
  const lazy =
    '<img loading="lazy" src="/never.png" style="display:block;width:600px;height:400px;background:#A68C73">'
  const url = await servePage(
    t,
    html(
      `<img src="${image}" style="display:block;width:600px;height:400px;background:#F3A673"><div style="height:3000px"></div>${lazy}`
    )
  )
  const { colors } = await extract(t, url)
  t.false(colors.palette.some(({ hex }) => hex === '#F3A673' || hex === '#A68C73'))
})

test('hover and focus are forced on a bounded number of controls', async t => {
  const { page } = await openPage(t)
  const buttons = Array.from(
    { length: 40 },
    (_, index) =>
      `<a class="button cta" style="background:hsl(${
        index * 9
      }, 70%, 40%)" href="/${index}">Go ${index}</a>`
  ).join('')
  await page.goto(await servePage(t, html(`${HOVER_PAGE}${buttons}`)))
  const calls = recordProtocol(page)
  await createBrand.extract(page)
  const pushed = calls.filter(({ method }) => method === 'DOM.pushNodesByBackendIdsToFrontend')
  t.true(pushed.length > 0)
  t.true(pushed.every(({ params }) => params.backendNodeIds.length <= 14))
})

test('a bordered box without card padding is not a card', async t => {
  const url = await servePage(
    t,
    html('<div style="border:1px solid #E5EDF5;padding:4px;width:300px;height:200px">tight</div>')
  )
  const { components } = await extract(t, url)
  t.is(components.card, null)
})

test('the main frame id Puppeteer exposes is the one DevTools reports', async t => {
  const { page } = await openPage(t)
  await page.goto(await serveFixture(t))
  const session = await page.createCDPSession()
  const { frameTree } = await session.send('Page.getFrameTree')
  await session.detach()
  t.is(page.mainFrame()._id, frameTree.frame.id)
})

test('a control inside a shadow root counts the DOM around its host before it is forced', async t => {
  const { page } = await openPage(t)
  const siblings = `<i hidden data-x="${'x'.repeat(1000)}"></i>`.repeat(300)
  await page.goto(
    await servePage(
      t,
      html(`${siblings}<div id="host"></div><script>
        document.getElementById('host').attachShadow({ mode: 'open' }).innerHTML =
          '<style>a { display:inline-block; padding:12px 24px; background:#533AFD; color:#fff } a:hover { background:#4434D4 }</style><a href="/x">Start now</a>'
      </script>`)
    )
  )
  const calls = recordProtocol(page)
  const { components } = await createBrand.extract(page)
  t.is(components.button.primary.background, '#533AFD')
  t.is(forcing(calls).length, 0)
})

test('the session detaches once the extraction resolves, leaving no forced state and no transition mid-way', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  const calls = recordProtocol(page)
  await createBrand.extract(page)
  t.true(forcing(calls).length > 0)
  t.false(
    calls.some(
      ({ method }) =>
        method.startsWith('CSS.createStyleSheet') || method === 'CSS.setStyleSheetText'
    )
  )
  t.is(calls.at(-1).method, 'detach')
  t.deepEqual(await pageLeftovers(page), PAGE_RESTORED)
})

test('a page flooding DOM mutations after the push is torn down soon after the deadline', async t => {
  const { page } = await openPage(t)
  const flood = `<script>
    const big = 'x'.repeat(2 * 1024 * 1024)
    setInterval(() => {
      const node = document.createElement('i')
      node.setAttribute('data-x', big)
      document.body.appendChild(node)
      node.remove()
    }, 5)
  </script>`
  await page.goto(await servePage(t, html(`${HOVER_PAGE}${flood}`)))
  const calls = recordProtocol(page)
  const started = Date.now()
  await createBrand.extract(page, { timeout: 1500 }).catch(() => {})
  await new Promise(resolve => setTimeout(resolve, 2500))
  const detached = calls.find(({ method }) => method === 'detach')
  t.truthy(detached)
  t.true(detached.at - started < 4500, `detached after ${detached.at - started}ms`)
})

test('a candidate under too many sibling nodes is not forced, however small they are', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(`${HOVER_PAGE}${'<i></i>'.repeat(2500)}`)))
  const calls = recordProtocol(page)
  await createBrand.extract(page)
  t.is(forcing(calls).length, 0)
})

test('a navigation far down the page is not the nav', async t => {
  const url = await servePage(
    t,
    html('<div style="height:2000px"></div><nav style="height:56px;background:#111111">Links</nav>')
  )
  const { components } = await extract(t, url)
  t.is(components.nav, null)
})

test('a transparent canvas over the page does not hide its paint', async t => {
  const url = await servePage(
    t,
    `<!doctype html><body style="margin:0;background:#0B1020;color:#E5E7EB;font:16px sans-serif">
      <canvas width="1280" height="800" style="position:fixed;inset:0;width:100%;height:100%;pointer-events:none"></canvas>
      <p>${LOREM.repeat(4)}</p></body>`
  )
  const { colors } = await extract(t, url)
  t.is(colors.background, '#0B1020')
  t.is(colors.text, '#E5E7EB')
})

test('a collapsed underline or scaled-away sweep pseudo-element is not a control fill', async t => {
  const url = await servePage(
    t,
    html(`<style>
      .n { position:relative; display:inline-block; padding:6px 10px; color:#201515; text-decoration:none }
      .n::after { content:''; position:absolute; left:0; bottom:0; height:2px; width:100%; background:#FF4F00; transform:scaleX(0) }
      .s { position:relative; display:inline-block; padding:6px 10px; color:#201515; text-decoration:none }
      .s::before { content:''; position:absolute; inset:0; background:#2563EB; transform:scaleX(0); z-index:-1 }
    </style>
    ${['Product', 'Pricing', 'Docs', 'Blog']
      .map(label => `<a class="n" href="/${label}">${label}</a>`)
      .join('')}
    ${['Team', 'Jobs'].map(label => `<a class="s" href="/${label}">${label}</a>`).join('')}`)
  )
  const { components } = await extract(t, url)
  t.is(components.button, null)
})

test('a filled box behind an invisible native button is a control', async t => {
  const button =
    label => `<span style="display:inline-block;position:relative;background:#FFD814;border-radius:20px;margin:8px">
    <span style="display:block;position:relative">
      <input type="submit" value="${label}" style="position:absolute;inset:0;width:100%;height:100%;opacity:0.01">
      <span style="display:block;padding:8px 16px;color:#0F1111">${label}</span>
    </span></span>`
  const url = await servePage(
    t,
    html(['Add to Cart', 'Buy Now', 'Add to Cart'].map(button).join(''))
  )
  const { colors, components } = await extract(t, url)
  t.like(components.button.primary, {
    background: '#FFD814',
    color: '#0F1111',
    padding: [8, 16, 8, 16]
  })
  t.is(colors.primary, '#FFD814')
})

test('a header wrapping the whole page is not the nav', async t => {
  const url = await servePage(
    t,
    `<!doctype html><body style="margin:0"><header style="background:#111111;color:#FFFFFF"><a href="/">Home</a><div style="height:3000px"></div></header>
    <nav style="height:56px">Links</nav></body>`
  )
  const { components } = await extract(t, url)
  t.is(components.nav, null)
})

test('a light-dark variable resolves to the scheme the page renders in', async t => {
  const page = scheme => `<!doctype html><html><head><style>
    :root { color-scheme: ${scheme}; --color-text-primary: light-dark(#000, #fff) }
    body { margin:0; background:#18191B; color:var(--color-text-primary); font:16px sans-serif }
    .k { color:#000 }
  </style></head><body><p>${LOREM.repeat(4)}</p><span class="k">kbd shortcut</span></body></html>`
  const dark = await extract(t, await servePage(t, page('dark')))
  t.is(dark.colors.text, '#FFFFFF')
  t.is(dark.colors.variables['--color-text-primary'], '#FFFFFF')
})

test('a protocol call that never answers is cut by its share of the deadline and the session still closes', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  const calls = recordProtocol(page, { hanging: 'CSS.forcePseudoState' })
  const { partial } = await createBrand.extract(page, { timeout: 1000 })
  t.true(partial)
  await new Promise(resolve => setTimeout(resolve, 500))
  t.true(calls.session.detached)
  t.deepEqual(await pageLeftovers(page), PAGE_RESTORED)
})

test('faded or static pseudo-elements and a small invisible button are not control fills', async t => {
  const url = await servePage(
    t,
    html(`<style>
      .f, .s { position:relative; display:inline-block; padding:12px 24px; color:#201515; text-decoration:none }
      .f::before { content:''; position:absolute; inset:0; background:#2563EB; opacity:0.05; z-index:-1 }
      .s::before { content:''; background:#16A34A; display:inline-block; width:4px; height:4px }
    </style>
    <a class="f" href="/a">Faded</a><a class="s" href="/b">Static</a>
    <span style="display:inline-block;position:relative;background:#F59E0B;padding:12px 24px">Panel text
      <input type="submit" value="x" style="position:absolute;left:0;top:0;width:8px;height:8px;opacity:0.01">
    </span>`)
  )
  const { components } = await extract(t, url)
  t.is(components.button, null)
})

test('the page keeps its own timer, animation-frame and message loops running after extraction', async t => {
  const { page } = await openPage(t)
  const loops = `<script>
    window.counts = { timer: 0, frame: 0, message: 0 }
    const tick = () => { counts.timer++; setTimeout(tick, 4) }
    tick()
    const frame = () => { counts.frame++; requestAnimationFrame(frame) }
    requestAnimationFrame(frame)
    const channel = new MessageChannel()
    channel.port1.onmessage = () => { counts.message++; setTimeout(() => channel.port2.postMessage(0), 4) }
    channel.port2.postMessage(0)
  </script>`
  await page.goto(await servePage(t, html(`${HOVER_PAGE}${loops}`)))
  await createBrand.extract(page)
  const before = await page.evaluate(() => ({ ...window.counts }))
  await new Promise(resolve => setTimeout(resolve, 300))
  const after = await page.evaluate(() => ({ ...window.counts }))
  t.true(after.timer > before.timer)
  t.true(after.frame > before.frame)
  t.true(after.message > before.message)
})

test('a fixed-size button without padding counts when its label sits inset', async t => {
  const url = await servePage(
    t,
    html(
      '<a href="/login" style="display:inline-flex;align-items:center;justify-content:center;width:120px;height:44px;background:#4E6EF2;color:#FFFFFF;border-radius:10px;text-decoration:none">Log in</a>'
    )
  )
  const { colors, components } = await extract(t, url)
  t.is(colors.primary, '#4E6EF2')
  t.is(components.button.primary.background, '#4E6EF2')
  t.true(components.button.primary.padding[1] >= 8 && components.button.primary.padding[3] >= 8)
})

test('a small padded badge inside a link does not make the link a padded control', async t => {
  const url = await servePage(
    t,
    html(
      '<a href="/x" style="display:inline-block;background:#0EA5E9;color:#FFFFFF;text-decoration:none;line-height:40px">New<span style="padding:0 8px;font-size:10px">beta</span></a>'
    )
  )
  const { components } = await extract(t, url)
  t.is(components.button, null)
})

test('a sweep pseudo-element translated off the control is not its fill', async t => {
  const url = await servePage(
    t,
    html(`<style>
      .o { position:relative; overflow:hidden; display:inline-block; padding:12px 24px; border:2px solid #E4002B; color:#E4002B; text-decoration:none }
      .o::before { content:''; position:absolute; inset:0; background:#E4002B; transform:translateX(-101%); z-index:-1 }
    </style><a class="o" href="/a">Shop</a>`)
  )
  const { components } = await extract(t, url)
  t.is(components.button, null)
})

test('a light-dark variable follows the preferred scheme when the page allows both', async t => {
  const url = await servePage(
    t,
    `<!doctype html><html><head><style>:root { color-scheme: light dark; --brand-text: light-dark(#111111, #EEEEEE) }</style></head><body><p>${LOREM}</p></body></html>`
  )
  const light = await extract(t, url, { colorScheme: 'light' })
  t.is(light.colors.variables['--brand-text'], '#111111')
  const dark = await extract(t, url, { colorScheme: 'dark' })
  t.is(dark.colors.variables['--brand-text'], '#EEEEEE')
})

test('a page with a light canvas and a tall dark footer keeps the light background', async t => {
  const image =
    'data:image/svg+xml,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="#777"/></svg>'
    )
  const url = await servePage(
    t,
    `<!doctype html><html><body style="margin:0;background:#FFFEFB;color:#111111;font:16px sans-serif">
      <p>${LOREM.repeat(2)}</p>
      ${`<img src="${image}" style="display:block;width:100%;height:600px">`.repeat(6)}
      <footer style="background:#000000;color:#FFFFFF;height:600px"><p>${LOREM.repeat(
        3
      )}</p></footer></body></html>`
  )
  const { colors } = await extract(t, url)
  t.is(colors.background, '#FFFEFB')
  t.is(colors.text, '#111111')
})

test('attribute churn next to a pushed control stops reaching Node as soon as it exceeds the budget', async t => {
  const { page } = await openPage(t)
  const churn = `<div id="sibling"></div><script>
    const big = 'y'.repeat(1024 * 1024)
    let count = 0
    const sibling = document.getElementById('sibling')
    setInterval(() => {
      for (let index = 0; index < 3; index++) sibling.setAttribute('data-x', big + count++)
      sibling.setAttribute('data-x', '')
    }, 0)
  </script>`
  await page.goto(await servePage(t, html(`${HOVER_PAGE}${churn}`)))
  const calls = recordProtocol(page, { slow: { method: 'CSS.forcePseudoState', ms: 300 } })
  const { colors, components } = await createBrand.extract(page)
  t.is(colors.primary, '#533AFD')
  t.is(components.button.primary.hover, undefined)
  assertEventsStopped(t, calls)
})

const RECEIVED_BYTES_CEILING = MAX_SESSION_BYTES + MAX_MESSAGE_BYTES

const assertEventsStopped = (t, calls) => {
  t.true(calls.session.detached)
  t.true(
    calls.session.receivedBytes < RECEIVED_BYTES_CEILING,
    `${calls.session.receivedBytes} bytes received`
  )
}

test('inserted elements carrying inline text count against the event budget', async t => {
  const { page } = await openPage(t)
  const churn = `<script>
    const text = 'z'.repeat(10000)
    setInterval(() => {
      for (let index = 0; index < 50; index++) {
        const bold = document.createElement('b')
        bold.textContent = text
        document.body.appendChild(bold)
        bold.remove()
      }
    }, 0)
  </script>`
  await page.goto(await servePage(t, html(`${HOVER_PAGE}${churn}`)))
  const calls = recordProtocol(page, { slow: { method: 'CSS.forcePseudoState', ms: 300 } })
  const { colors } = await createBrand.extract(page)
  t.is(colors.primary, '#533AFD')
  assertEventsStopped(t, calls)
})

const stylesheetChurn = ({ megabytes, kept }) => `<script>
    const comment = '/*# sourceURL=data:' + 'u'.repeat(${megabytes} * 1024 * 1024) + ' */'
    const added = []
    setInterval(() => {
      for (let index = 0; index < 3; index++) {
        const style = document.createElement('style')
        style.textContent = '.rule' + added.length + '{}' + comment
        document.head.appendChild(style)
        added.push(style)
        window.getComputedStyle(document.body).color
        if (added.length > ${kept}) added.shift().remove()
      }
    }, 0)
  </script>`

test('existing stylesheets that flood CSS.enable close the session', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(t, html(`${HOVER_PAGE}${stylesheetChurn({ megabytes: 4, kept: 40 })}`))
  )
  const calls = recordProtocol(page)
  const { colors, partial } = await createBrand.extract(page)
  t.is(colors.primary, '#533AFD')
  t.true(partial)
  assertEventsStopped(t, calls)
})

test('stylesheets added with large source URLs after CSS is enabled count against the session budget', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(t, html(`${HOVER_PAGE}${stylesheetChurn({ megabytes: 1, kept: 8 })}`))
  )
  const calls = recordProtocol(page, { slow: { method: 'CSS.forcePseudoState', ms: 300 } })
  const { colors } = await createBrand.extract(page)
  t.is(colors.primary, '#533AFD')
  t.true(calls.some(({ method }) => method === 'CSS.enable'))
  assertEventsStopped(t, calls)
})

test('text inside a visually hidden, clipped subtree is not painted text', async t => {
  const srOnly =
    'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap'
  const labels = Array.from(
    { length: 60 },
    (_, index) => `<span style="color:#0000EE">Skip to section number ${index}</span>`
  ).join('')
  const url = await servePage(t, html(`<nav style="${srOnly}">${labels}</nav>`))
  const { colors } = await extract(t, url)
  t.is(colors.text, '#111111')
})

test('a footer full of links does not make the link color the text color', async t => {
  const links = Array.from(
    { length: 120 },
    (_, index) => `<a href="/${index}" style="color:#1A62C9;margin:4px">Footer link ${index}</a>`
  ).join(' ')
  const url = await servePage(t, html(`<footer>${links}</footer>`))
  const { colors } = await extract(t, url)
  t.is(colors.text, '#111111')
})

test('bare link tiles and fixed-width nav tabs without padding are not buttons', async t => {
  const tile = label =>
    `<a href="/${label}" style="display:inline-flex;align-items:center;justify-content:center;width:200px;height:90px;background:#FFD9C2;color:#111111;text-decoration:none">${label}</a>`
  const tab = label =>
    `<a href="/${label}" style="display:inline-flex;justify-content:center;width:120px;height:40px;background:#F3F4F6;color:#111111;text-decoration:none;line-height:40px">${label}</a>`
  const url = await servePage(
    t,
    html(`${['Sofas', 'Beds', 'Tables', 'Chairs'].map(tile).join('')}<nav>${['Home', 'Shop', 'Help']
      .map(tab)
      .join('')}</nav>
      <a class="button" style="background:#2563EB" href="/buy">Buy now</a>`)
  )
  const { colors, components } = await extract(t, url)
  t.is(colors.primary, '#2563EB')
  t.is(components.button.primary.background, '#2563EB')
  t.is(components.button.secondary, null)
})

test('a label hugging the right edge of an unpadded button is not inset', async t => {
  const url = await servePage(
    t,
    html(
      '<button style="display:inline-flex;justify-content:flex-end;width:160px;height:44px;padding:0;border:0;border-radius:8px;background:#7C3AED;color:#FFFFFF">Continue</button>'
    )
  )
  const { components } = await extract(t, url)
  t.is(components.button, null)
})

test('a page that is dark only through color-scheme reports a dark background', async t => {
  const url = await servePage(
    t,
    `<!doctype html><html><head><meta name="color-scheme" content="dark"></head><body><p>${LOREM.repeat(
      4
    )}</p></body></html>`
  )
  const { colors } = await extract(t, url)
  t.is(colors.background, '#121212')
  t.is(colors.text, '#FFFFFF')
})

const CLIP_HERO = `<h2 style="background:#E4572E;color:#FFFFFF;padding:40px;width:600px">${LOREM}</h2><a class="button" style="background:#E4572E" href="/go">Get started</a>`

const clippedPage = wrapper =>
  html(
    `<div style="${wrapper}"><div style="width:600px;color:#0000EE">${LOREM.repeat(6)}</div></div>`
  )

test('each visually hidden pattern hides its subtree on its own', async t => {
  const patterns = [
    'position:absolute;width:1px;height:1px;overflow:hidden',
    'position:absolute;clip:rect(0,0,0,0)',
    'clip-path:inset(50%)'
  ]
  for (const pattern of patterns) {
    const { colors } = await extract(t, await servePage(t, clippedPage(pattern)))
    t.is(colors.text, '#111111', pattern)
  }
})

test('content that escapes a tiny clipping box still counts', async t => {
  const cases = [
    ['overflow:hidden;height:0', `<div style="position:absolute;top:0;left:0">${CLIP_HERO}</div>`],
    ['overflow:hidden;height:0', `<div style="position:fixed;top:0;left:0">${CLIP_HERO}</div>`],
    ['overflow-x:clip;height:0', `<div style="float:left">${CLIP_HERO}</div>`],
    ['position:relative;overflow-x:clip;height:0', `<div style="float:left">${CLIP_HERO}</div>`],
    ['position:relative;overflow:visible;height:0', CLIP_HERO],
    ['clip:rect(0,0,0,0);height:0', CLIP_HERO]
  ]
  for (const [wrapper, content] of cases) {
    const url = await servePage(
      t,
      `<!doctype html><html><body style="margin:0;color:#111111"><div style="${wrapper}">${content}</div></body></html>`
    )
    const { colors } = await extract(t, url)
    t.is(colors.primary, '#E4572E', wrapper)
  }
})

test('a page whose only text is links reports the link color as text', async t => {
  const links = Array.from(
    { length: 40 },
    (_, index) => `<a href="/${index}" style="color:#1A62C9">Section ${index}</a>`
  ).join(' ')
  const url = await servePage(
    t,
    `<!doctype html><html><body style="background:#FFFFFF">${links}</body></html>`
  )
  const { colors } = await extract(t, url)
  t.is(colors.text, '#1A62C9')
})

test('headlines written as neutral links set the text color over lighter summaries', async t => {
  const story =
    index => `<article><h3><a href="/${index}" style="color:#121212;text-decoration:none">Headline number ${index} about the day</a></h3>
    <p style="color:#5A5A5A">Short summary ${index}.</p></article>`
  const url = await servePage(
    t,
    `<!doctype html><html><body style="background:#FFFFFF">${Array.from(
      { length: 20 },
      (_, index) => story(index)
    ).join('')}</body></html>`
  )
  const { colors } = await extract(t, url)
  t.is(colors.text, '#121212')
})

const headerFlood = ({ megabytes, count }) => `<script>
    const big = 't'.repeat(${megabytes} * 1024 * 1024)
    for (let index = 0; index < ${count}; index++) {
      const style = document.createElement('style')
      style.title = big
      document.head.appendChild(style)
    }
  </script>`

test('stylesheet headers too large to measure in the page close the session before they are parsed', async t => {
  for (const [megabytes, count] of [
    [10, 30],
    [20, 1]
  ]) {
    const { page } = await openPage(t)
    await page.goto(await servePage(t, html(`${HOVER_PAGE}${headerFlood({ megabytes, count })}`)))
    const calls = recordProtocol(page)
    const { colors, partial } = await createBrand.extract(page)
    t.is(colors.primary, '#533AFD')
    t.true(partial)
    assertEventsStopped(t, calls)
    t.deepEqual(await pageLeftovers(page), PAGE_RESTORED)
  }
})

test('a control whose label is transparent does not break the extraction', async t => {
  const url = await servePage(
    t,
    html(`<button style="background:#00ADD8;color:transparent;padding:10px 20px">Search</button>
      <button style="background:#EEEEEE;color:#222222;padding:10px 20px">Other</button>`)
  )
  const { components } = await extract(t, url)
  t.truthy(components.button.primary)
})

test('collapsed accordion panels with static overflow clipping do not count', async t => {
  const item = index => `<details open><summary>Question ${index}</summary>
    <div style="max-height:0;overflow:hidden"><p style="color:#C2185B">${LOREM}</p>
    <a class="button" style="background:#E53935" href="/${index}">Buy now</a></div></details>`
  const url = await servePage(
    t,
    html(`${Array.from({ length: 8 }, (_, index) => item(index)).join('')}`)
  )
  const { colors, components } = await extract(t, url)
  t.is(colors.text, '#111111')
  t.not(colors.primary, '#E53935')
  t.is(components.button, null)
})

test('colored text inside a link never counts as body text', async t => {
  const links = Array.from(
    { length: 60 },
    (_, index) =>
      `<a href="/${index}"><span style="color:#E11D48">Read the story number ${index}</span></a>`
  ).join(' ')
  const url = await servePage(t, html(links))
  const { colors } = await extract(t, url)
  t.is(colors.text, '#111111')
})

const clipperPage = (wrapper, content) =>
  `<!doctype html><html><body style="margin:0;color:#111111"><p>${LOREM}</p><div style="${wrapper}">${content}</div></body></html>`

test('content contained by a clipper stays hidden, and only escapes are walked once', async t => {
  const contained = [
    [
      'position:relative;overflow:hidden;height:0',
      `<div style="position:absolute;top:0;left:0">${CLIP_HERO}</div>`
    ],
    [
      'overflow:hidden;height:0;transform:translateZ(0)',
      `<div style="position:fixed;top:0;left:0">${CLIP_HERO}</div>`
    ],
    [
      'overflow:hidden;height:0',
      `<div style="position:absolute;top:0;left:0;overflow:hidden;height:0">${CLIP_HERO}</div>`
    ],
    [
      'overflow:hidden;height:0',
      `${'<span></span>'.repeat(600)}<div style="position:absolute;top:0;left:0">${CLIP_HERO}</div>`
    ]
  ]
  for (const [wrapper, content] of contained) {
    const { colors } = await extract(t, await servePage(t, clipperPage(wrapper, content)))
    t.not(colors.primary, '#E4572E', wrapper)
  }
  const nested =
    '<div style="position:absolute;top:0;left:0"><a class="button" href="/x" style="position:fixed;top:300px;left:0;padding:12px 24px;background:#000000;color:#FFFFFF">Go</a></div>'
  const { colors } = await extract(
    t,
    await servePage(t, clipperPage('overflow:hidden;height:0', nested))
  )
  t.is(colors.primary, null)
})

test('a session that opens after the deadline closes as soon as it is ready', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  const opened = []
  sessionHooks.set(page, session => {
    opened.push(session)
    return session
  })
  const openSlowly = sessionModule.openSession
  sessionModule.openSession = async (target, limits) => {
    if (target === page) await new Promise(resolve => setTimeout(resolve, 600))
    return openSlowly(target, limits)
  }
  t.teardown(() => {
    sessionModule.openSession = openSlowly
  })
  await t.throwsAsync(createBrand.extract(page, { timeout: 300 }), { code: 'EBRWSRTIMEOUT' })
  await new Promise(resolve => setTimeout(resolve, 1000))
  t.is(opened.length, 1)
  t.true(opened[0].detached)
  t.deepEqual(await pageLeftovers(page), PAGE_RESTORED)
})

test('transitions the page runs on its own keep running through an extraction', async t => {
  const { page } = await openPage(t)
  const loop = `<div id="pulse" style="width:40px;height:40px;background:#EEEEEE;transition:background 150ms"></div><script>
    window.ends = 0
    const pulse = document.getElementById('pulse')
    pulse.addEventListener('transitionend', () => {
      window.ends++
      pulse.style.background = pulse.style.background === 'rgb(221, 221, 221)' ? '#EEEEEE' : '#DDDDDD'
    })
    requestAnimationFrame(() => { pulse.style.background = '#DDDDDD' })
  </script>`
  await page.goto(await servePage(t, html(`${HOVER_PAGE}${loop}`)))
  await createBrand.extract(page)
  const before = await page.evaluate(() => window.ends)
  await new Promise(resolve => setTimeout(resolve, 800))
  t.true((await page.evaluate(() => window.ends)) - before >= 3)
})

test('a control left after a long forced state shows its own color at once, not a transition back', async t => {
  const { page } = await openPage(t)
  const slowHover = `<style>.cta { background: #533AFD; transition: background 2s linear } .cta:hover { background: #000000 }</style>
    <a class="button cta" href="/x">Start now</a>`
  await page.goto(await servePage(t, html(slowHover)))
  sessionHooks.set(page, session => {
    const send = session.send
    session.send = async (method, params) => {
      const response = await send(method, params)
      if (method === 'CSS.forcePseudoState' && params.forcedPseudoClasses.includes('hover')) {
        await new Promise(resolve => setTimeout(resolve, 300))
      }
      return response
    }
    return session
  })
  const { components } = await createBrand.extract(page)
  t.is(components.button.primary.hover.background, '#000000')
  t.is(
    await page.evaluate(
      () => window.getComputedStyle(document.querySelector('.cta')).backgroundColor
    ),
    'rgb(83, 58, 253)'
  )
})

test(`the extraction runs over the ${TRANSPORT} transport`, async t => {
  const { page } = await openPage(t)
  t.is(
    Boolean(page.browser().process()?.spawnargs.includes('--remote-debugging-pipe')),
    TRANSPORT === 'pipe'
  )
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  const { components } = await createBrand.extract(page)
  t.is(components.button.primary.hover.background, '#4434D4')
})

const protocolListeners = page => [
  page._client().connection().listenerCount('Target.detachedFromTarget'),
  page.browser().listenerCount('disconnected'),
  page.listenerCount('error')
]

test('extractions leave no protocol listener behind, and one on a closed page rejects without touching the browser', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  const before = protocolListeners(page)
  for (let run = 0; run < 5; run++) await createBrand.extract(page)
  t.deepEqual(protocolListeners(page), before)
  const closed = await page.browserContext().newPage()
  await closed.close()
  await t.throwsAsync(createBrand.extract(closed))
  t.deepEqual(protocolListeners(page), before)
  t.is(await page.evaluate(() => document.querySelectorAll('a').length), 1)
})

test('other pages keep talking to the browser while and after a flooding page is extracted', async t => {
  const { page } = await openPage(t)
  const bystander = await page.browserContext().newPage()
  t.teardown(() => bystander.close())
  await bystander.setContent('<p>bystander</p>')
  await page.goto(
    await servePage(t, html(`${HOVER_PAGE}${headerFlood({ megabytes: 20, count: 1 })}`))
  )
  const [{ components }, during] = await Promise.all([
    createBrand.extract(page),
    bystander.evaluate(() => document.querySelector('p').textContent)
  ])
  t.is(components.button.primary.hover, undefined)
  t.is(during, 'bystander')
  t.is(await bystander.evaluate(() => document.querySelector('p').textContent), 'bystander')
  t.truthy(await bystander.screenshot())
})

const TRANSITION_LOOP = `<style>
    .cta { background: #533AFD; transition: background 120ms linear }
    .cta.pulse { background: #4434D4 }
    .cta:hover { color: #FDE68A }
  </style>
  <a class="button cta" href="/x">Start now</a>
  <script>
    window.ends = 0
    const cta = document.querySelector('.cta')
    cta.addEventListener('transitionend', () => {
      window.ends++
      cta.classList.toggle('pulse')
    })
    requestAnimationFrame(() => cta.classList.add('pulse'))
  </script>`

test('a transition loop the page runs on a control that is read keeps running', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(TRANSITION_LOOP)))
  await page.waitForFunction(() => window.ends > 0)
  await createBrand.extract(page)
  const before = await page.evaluate(() => window.ends)
  await new Promise(resolve => setTimeout(resolve, 800))
  t.true((await page.evaluate(() => window.ends)) - before >= 3)
})

test('the browser keeps the same pages and targets during and after extractions', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  const browser = page.browser()
  const events = []
  const onCreated = target => events.push(['created', target.url()])
  const onDestroyed = target => events.push(['destroyed', target.url()])
  browser.on('targetcreated', onCreated)
  browser.on('targetdestroyed', onDestroyed)
  t.teardown(() => {
    browser.off('targetcreated', onCreated)
    browser.off('targetdestroyed', onDestroyed)
  })
  const pagesBefore = (await page.browserContext().pages()).length
  const [, pagesDuring] = await Promise.all([
    createBrand.extract(page),
    page.browserContext().pages()
  ])
  await createBrand.extract(page)
  await new Promise(resolve => setTimeout(resolve, 200))
  t.deepEqual(events, [])
  t.is(pagesDuring.length, pagesBefore)
  t.is((await page.browserContext().pages()).length, pagesBefore)
  t.true(browser.targets().includes(page.target()))
})

const MANY_RULES_PAGE = html(`${HOVER_PAGE}<script>
  const sheet = document.head.appendChild(document.createElement('style')).sheet
  for (let rule = 0; rule < 20000; rule++) sheet.insertRule(\`.generated-\${rule} { color: #123456 }\`)
</script>`)

for (const [name, leave] of [
  ['dies', browser => browser.process().kill('SIGKILL')],
  ['disconnects', browser => browser.disconnect()]
]) {
  test(`a browser that ${name} while a command is in flight fails the extraction at once with EBRWSRCONTEXTCONNRESET`, async t => {
    const browserless = require('browserless')(
      withOfflineArgs({ timeout: 30000, pipe: TRANSPORT === 'pipe' })
    )
    t.teardown(() => browserless.close())
    const context = await browserless.createContext()
    const page = await context.page()
    await page.goto(await servePage(t, MANY_RULES_PAGE))
    const browser = await browserless.browser()
    sessionHooks.set(page, session => {
      const send = session.send
      session.send = (method, params) => {
        if (method !== 'CSS.enable') return send(method, params)
        setTimeout(() => leave(browser), 5)
        return send('Runtime.evaluate', { expression: 'new Promise(() => {})', awaitPromise: true })
      }
      return session
    })
    const started = Date.now()
    const error = await t.throwsAsync(createBrand.extract(page, { timeout: 10000 }))
    t.is(error.code, 'EBRWSRCONTEXTCONNRESET')
    t.true(Date.now() - started < 1500, `settled after ${Date.now() - started}ms`)
  })
}

test('closing the page during an extraction settles it at once instead of at the deadline', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  let closing
  sessionHooks.set(page, session => {
    const send = session.send
    session.send = async (method, params) => {
      if (method === 'DOM.getDocument') closing = page.close()
      return send(method, params)
    }
    return session
  })
  const started = Date.now()
  const outcome = await createBrand.extract(page, { timeout: 10000 }).then(
    () => 'resolved',
    error => error.code
  )
  await closing
  const elapsed = Date.now() - started
  t.is(outcome, 'EBRWSRCONTEXTCONNRESET')
  t.true(elapsed < 4000, `settled after ${elapsed}ms`)
})

test('a session that cannot be opened returns what the page shows, marked partial', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  const open = sessionModule.openSession
  sessionModule.openSession = async (target, limits) => {
    if (target === page) throw new Error('Protocol error (Target.attachToTarget): Not supported')
    return open(target, limits)
  }
  t.teardown(() => {
    sessionModule.openSession = open
  })
  const { colors, components, partial } = await createBrand.extract(page)
  t.is(colors.primary, '#533AFD')
  t.is(components.button.primary.background, '#533AFD')
  t.is(components.button.primary.hover, undefined)
  t.true(partial)
})

test('a page that crashes during an extraction fails it at once instead of at the deadline', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  const started = Date.now()
  const extraction = createBrand.extract(page, { timeout: 10000 })
  setTimeout(
    () =>
      page
        ._client()
        .send('Page.crash')
        .catch(() => {}),
    5
  )
  const outcome = await extraction.then(
    () => 'resolved',
    error => error.code
  )
  const elapsed = Date.now() - started
  t.is(outcome, 'EBRWSRCONTEXTCONNRESET')
  t.true(elapsed < 4000, `settled after ${elapsed}ms`)
  t.is(page.listenerCount('error'), 0)
})

test('a link tile carrying a title and a description is not a button', async t => {
  const tile =
    'display:block;width:170px;height:76px;padding:8px 16px;background:#8534F3;color:#000000;font-size:10px'
  const tiles = Array.from(
    { length: 8 },
    (_, index) =>
      `<a href="/repo/${index}" style="${tile}">owner / project-${index} A short description of what the project does</a>`
  ).join('')
  const url = await servePage(
    t,
    html(
      `<a class="button" href="/signup" style="background:#08872B">Sign up for GitHub</a>${tiles}`
    )
  )
  const { colors, components } = await extract(t, url)
  t.is(components.button.primary.background, '#08872B')
  t.is(colors.primary, '#08872B')
})

test('a transition the page starts on a read control while its hover is forced is left to finish', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      html(`<style>
        .cta { background: #533AFD; transition: transform 300ms linear, background 200ms }
        .cta.on { transform: translateX(4px) }
        .cta:hover { background: #111111 }
      </style>
      <a class="button cta" href="/x">Buy now</a>
      <script>
        window.cancelled = []
        document.querySelector('.cta').addEventListener('transitioncancel', event => window.cancelled.push(event.propertyName))
      </script>`)
    )
  )
  sessionHooks.set(page, session => {
    const send = session.send
    session.send = async (method, params) => {
      const response = await send(method, params)
      if (method === 'CSS.forcePseudoState' && params.forcedPseudoClasses.includes('hover')) {
        await page.evaluate(() => document.querySelector('.cta').classList.toggle('on'))
      }
      return response
    }
    return session
  })
  const { components } = await createBrand.extract(page)
  t.is(components.button.primary.hover.background, '#111111')
  await new Promise(resolve => setTimeout(resolve, 400))
  t.deepEqual(await page.evaluate(() => window.cancelled), [])
  t.is(
    await page.evaluate(() => window.getComputedStyle(document.querySelector('.cta')).transform),
    'matrix(1, 0, 0, 1, 4, 0)'
  )
})

const loopAlive = (page, counter) =>
  page
    .evaluate(name => window[name], counter)
    .then(before =>
      page
        .waitForFunction(
          (name, count) => window[name] > count + 2,
          { timeout: 2000 },
          counter,
          before
        )
        .then(
          () => true,
          () => false
        )
    )

test('a transitionend loop on the very property a read hover changes keeps running', async t => {
  const { page } = await openPage(t)
  const url = await servePage(
    t,
    html(`<style>
      .cta { background: #533AFD; transition: background 16ms linear }
      .cta.on { background: #1F883D }
      .cta:hover { background: #000000 }
    </style>
    <a class="button cta" href="/x">Buy now</a>
    <script>
      window.ends = 0
      const cta = document.querySelector('.cta')
      cta.addEventListener('transitionend', () => { window.ends++; cta.classList.toggle('on') })
      requestAnimationFrame(() => cta.classList.add('on'))
    </script>`)
  )
  for (let run = 0; run < 6; run++) {
    const loopPage = await page.browserContext().newPage()
    await loopPage.goto(url)
    await loopPage.waitForFunction(() => window.ends > 2)
    await createBrand.extract(loopPage)
    t.true(await loopAlive(loopPage, 'ends'), `run ${run}`)
    await loopPage.close()
  }
})

test('a transition the page was already running inside a read control is left running', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      html(`<style>
        .cta { background: #533AFD; transition: background 200ms }
        .cta:hover { background: #000000 }
        .badge { display: inline-block; background: #FFFFFF; transition: background 10s linear }
        .badge.on { background: #E11D48 }
      </style>
      <a class="button cta" href="/x">Buy <span class="badge">now</span></a>`)
    )
  )
  await page.evaluate(() => document.querySelector('.badge').classList.add('on'))
  await page.waitForFunction(() => document.querySelector('.badge').getAnimations().length === 1)
  await createBrand.extract(page)
  t.deepEqual(
    await page.evaluate(() =>
      document
        .querySelector('.badge')
        .getAnimations()
        .map(({ playState }) => playState)
    ),
    ['running']
  )
})

const ROUTE_RELEASE_MS = 1000

test('every pipe route is released once its extraction ends', async t => {
  const { page } = await openPage(t)
  const pipe = page.browser().process()?.stdio[4]
  if (TRANSPORT !== 'pipe') return t.pass()
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  await Promise.all(Array.from({ length: 4 }, () => createBrand.extract(page)))
  const released = Date.now() + ROUTE_RELEASE_MS
  while (demuxPipe(pipe).routed() > 0 && Date.now() < released) {
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  t.is(demuxPipe(pipe).routed(), 0)
})

const NAVIGATION_DELAYS_MS = 40
const OTHER_BUTTON = '<a class="button" href="/y" style="background:#E11D48">Other</a>'

test('a page that navigates during an extraction is read whole, before or after the navigation', async t => {
  const { page } = await openPage(t)
  const other = await servePage(t, html(OTHER_BUTTON))
  const url = await servePage(t, html(HOVER_PAGE))
  for (let delay = 0; delay <= NAVIGATION_DELAYS_MS; delay += 2) {
    const navigating = await page.browserContext().newPage()
    await navigating.goto(url)
    const extraction = createBrand.extract(navigating)
    navigating
      .evaluate(
        (target, wait) =>
          setTimeout(() => {
            window.location.href = target
          }, wait),
        other,
        delay
      )
      .catch(() => {})
    const outcome = await extraction.then(
      result => ({ primary: result.components.button.primary.background }),
      error => ({ code: error.code, message: error.message })
    )
    t.true(
      outcome.primary === '#533AFD' || outcome.primary === '#E11D48',
      `delay ${delay}: ${JSON.stringify(outcome)}`
    )
    await navigating.close()
  }
})

const navigateDuringStates = (page, navigate) => {
  let navigated = false
  sessionHooks.set(page, session => {
    const send = session.send
    session.send = async (method, params) => {
      if (method === 'DOM.pushNodesByBackendIdsToFrontend' && !navigated) {
        navigated = true
        await navigate()
      }
      return send(method, params)
    }
    return session
  })
}

const navigateTo = (page, url) =>
  Promise.all([
    page.waitForNavigation(),
    page.evaluate(target => {
      window.location.href = target
    }, url)
  ])

test('a page that navigates between two reads of the same extraction is read from the document it navigated to', async t => {
  const { page } = await openPage(t)
  const other = await servePage(t, html(OTHER_BUTTON))
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  navigateDuringStates(page, () => navigateTo(page, other))
  const { components, partial } = await createBrand.extract(page)
  t.is(components.button.primary.background, '#E11D48')
  t.false(partial)
})

const TALL_PAGE = '<div style="height:6000px"></div>'

test('a page that navigates during an extraction is not scrolled to where the old document was', async t => {
  const { page } = await openPage(t)
  const other = await servePage(t, html(`<p>Other</p>${TALL_PAGE}`))
  await page.goto(await servePage(t, html(`${HOVER_PAGE}${TALL_PAGE}`)))
  await page.evaluate(() => window.scrollTo(0, 1234))
  navigateDuringStates(page, () => navigateTo(page, other))
  await createBrand.extract(page)
  await new Promise(resolve => setTimeout(resolve, 300))
  t.is(await page.evaluate(() => window.scrollY), 0)
})

const serveHeldBody = async (t, document) => {
  const [head, body] = document.split('<body>')
  const held = []
  const release = () => held.splice(0).forEach(send => send())
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.write(`${head}${' '.repeat(2048)}`)
    held.push(() => res.end(`<body>${body}`))
  })
  t.teardown(release)
  return { url, release }
}

const committed = (page, url) =>
  new Promise(resolve => {
    const onNavigated = frame => {
      if (frame !== page.mainFrame() || frame.url() !== url) return
      page.off('framenavigated', onNavigated)
      resolve()
    }
    page.on('framenavigated', onNavigated)
  })

test('a page still loading when the extraction starts is marked partial instead of read as a complete empty page', async t => {
  const { page } = await openPage(t)
  const { url } = await serveHeldBody(t, html(OTHER_BUTTON))
  await openUnloaded(page, url)
  const { partial } = await createBrand.extract(page, { groups: { colors: false }, timeout: 4000 })
  t.true(partial)
})

test('a page that navigates during an extraction into a document still loading is read once that document loads', async t => {
  const { page } = await openPage(t)
  const { url: other, release } = await serveHeldBody(t, html(OTHER_BUTTON))
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  navigateDuringStates(page, () =>
    Promise.all([
      committed(page, other).then(release),
      page.evaluate(target => {
        window.location.href = target
      }, other)
    ])
  )
  const { components, partial } = await createBrand.extract(page)
  t.is(components.button.primary.background, '#E11D48')
  t.false(partial)
})

test('a blank page that has loaded is a complete read', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, '<!doctype html><title>Blank</title>'))
  const { colors, partial } = await createBrand.extract(page)
  t.is(colors.text, null)
  t.false(partial)
})

const SUBRESOURCE_DELAY_MS = 700

const serveWithSubresource = async (t, document, answer = () => {}) => {
  const held = []
  const url = await runServer(t, ({ req, res }) => {
    if (req.url === '/') {
      res.setHeader('content-type', 'text/html')
      return res.end(document)
    }
    held.push(res)
    answer(res)
  })
  t.teardown(() => held.forEach(res => res.end()))
  return url
}

const openUnloaded = async (page, url) => {
  const navigated = committed(page, url)
  page.goto(url).catch(() => {})
  await navigated
}

test('a subresource that never answers does not make the read partial', async t => {
  const { page } = await openPage(t)
  await openUnloaded(
    page,
    await serveWithSubresource(t, html(`${OTHER_BUTTON}<img src="/pending.png">`))
  )
  const { components, partial } = await createBrand.extract(page, { timeout: 6000 })
  t.is(components.button.primary.background, '#E11D48')
  t.false(partial)
})

test('a stylesheet that answers shortly after the document is parsed is read', async t => {
  const { page } = await openPage(t)
  const url = await serveWithSubresource(
    t,
    html(`<a class="button" href="/y">Other</a><script>
      const link = document.createElement('link')
      link.rel = 'stylesheet'
      link.href = '/late.css'
      document.head.append(link)
    </script>`),
    res =>
      setTimeout(() => {
        if (res.writableEnded) return
        res.setHeader('content-type', 'text/css')
        res.end('.button { background: #E11D48 !important }')
      }, SUBRESOURCE_DELAY_MS)
  )
  await openUnloaded(page, url)
  const { components, partial } = await createBrand.extract(page)
  t.is(components.button.primary.background, '#E11D48')
  t.false(partial)
})

test('a page that rewrites itself with document.open while it loads is read from the rewritten document', async t => {
  const { page } = await openPage(t)
  await openUnloaded(
    page,
    await serveWithSubresource(t, html(`${HOVER_PAGE}<img src="/pending.png">`))
  )
  const extracting = createBrand.extract(page, { timeout: 6000 })
  await new Promise(resolve => setTimeout(resolve, SUBRESOURCE_DELAY_MS))
  await page.evaluate(markup => {
    document.open()
    document.write(markup)
    document.close()
  }, html(OTHER_BUTTON))
  const { components, partial } = await extracting
  t.is(components.button.primary.background, '#E11D48')
  t.false(partial)
})

test('a page that rewrites itself with document.open between marking the document and the first read is read from the rewritten document', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  const isolated = page.mainFrame().isolatedRealm()
  const evaluate = isolated.evaluate
  const reads = []
  isolated.evaluate = async function (...args) {
    if (typeof args[0] === 'string' && !reads.length) {
      await page.evaluate(markup => {
        document.open()
        document.write(markup)
        document.close()
      }, html(OTHER_BUTTON))
    }
    const value = await evaluate.apply(this, args)
    if (typeof args[0] === 'string') reads.push(value)
    return value
  }
  t.teardown(() => {
    isolated.evaluate = evaluate
  })
  const { components } = await createBrand.extract(page)
  t.is(components.button.primary.background, '#E11D48')
  t.is(reads[0], 'brand:document-replaced')
})

test('a page too busy to answer until half of the deadline is not waited for past it', async t => {
  const { page } = await openPage(t)
  const { url } = await serveHeldBody(t, html(OTHER_BUTTON))
  await openUnloaded(page, url)
  const isolated = page.mainFrame().isolatedRealm()
  const evaluate = isolated.evaluate
  let evaluations = 0
  isolated.evaluate = async function (...args) {
    if (evaluations++ === 0) await new Promise(resolve => setTimeout(resolve, 1700))
    return evaluate.apply(this, args)
  }
  t.teardown(() => {
    isolated.evaluate = evaluate
  })
  const { partial } = await createBrand.extract(page, { groups: { colors: false }, timeout: 3000 })
  t.true(partial)
})

test('an extraction past its deadline stops watching the page', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  const isolated = page.mainFrame().isolatedRealm()
  const evaluate = isolated.evaluate
  isolated.evaluate = () => new Promise(() => {})
  const client = page._client
  let checks = 0
  page._client = function () {
    checks++
    return client.call(this)
  }
  t.teardown(() => {
    isolated.evaluate = evaluate
    page._client = client
  })
  await t.throwsAsync(createBrand.extract(page, { timeout: 300 }), { code: 'EBRWSRTIMEOUT' })
  const checksAtDeadline = checks
  await new Promise(resolve => setTimeout(resolve, 300))
  t.true(checksAtDeadline > 1)
  t.is(checks, checksAtDeadline)
})

test('every document read in an extraction shares one session budget', async t => {
  const { page } = await openPage(t)
  const other = await servePage(t, html(OTHER_BUTTON))
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  const { openSession } = sessionModule
  const budgets = []
  const sessions = []
  sessionModule.openSession = async (target, limits) => {
    const session = await openSession(target, limits)
    if (target === page) {
      budgets.push(limits.budget)
      sessions.push(session)
    }
    return session
  }
  t.teardown(() => {
    sessionModule.openSession = openSession
  })
  navigateDuringStates(page, () => navigateTo(page, other))
  await createBrand.extract(page)
  t.is(budgets[0], MAX_SESSION_BYTES)
  t.true(sessions[0].receivedBytes > 0)
  t.is(budgets[1], MAX_SESSION_BYTES - sessions[0].receivedBytes)
})

test('a loaded document that replaces the page past half of the deadline is a complete read', async t => {
  const { page } = await openPage(t)
  const other = await servePage(t, html(OTHER_BUTTON))
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  navigateDuringStates(page, async () => {
    await new Promise(resolve => setTimeout(resolve, 3000))
    await navigateTo(page, other)
  })
  const { components, partial } = await createBrand.extract(page, {
    groups: { colors: false },
    timeout: 5500
  })
  t.is(components.button.primary.background, '#E11D48')
  t.false(partial)
})

const loaderOf = page => page.mainFrame()._loaderId

test('onDocument reports the document the result was read from when the page replaced it during the read', async t => {
  const { page } = await openPage(t)
  const other = await servePage(t, html(OTHER_BUTTON))
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  const first = loaderOf(page)
  navigateDuringStates(page, () => navigateTo(page, other))
  const reported = []
  const { components } = await createBrand.extract(page, {
    onDocument: loaderId => reported.push(loaderId)
  })
  t.is(components.button.primary.background, '#E11D48')
  t.not(loaderOf(page), first)
  t.deepEqual(reported, [loaderOf(page)])
})

test('onDocument reports the document the result was read from when the page leaves it after the read', async t => {
  const { page } = await openPage(t)
  const other = await servePage(t, html(OTHER_BUTTON))
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  const first = loaderOf(page)
  const isolated = page.mainFrame().isolatedRealm()
  const evaluate = isolated.evaluate
  let left = false
  isolated.evaluate = async function (...args) {
    if (args[0]?.name === 'clearCandidates' && !left) {
      left = true
      await navigateTo(page, other)
    }
    return evaluate.apply(this, args)
  }
  t.teardown(() => {
    isolated.evaluate = evaluate
  })
  const reported = []
  const { components } = await createBrand.extract(page, {
    onDocument: loaderId => reported.push(loaderId)
  })
  t.is(components.button.primary.background, '#533AFD')
  t.true(left)
  t.not(loaderOf(page), first)
  t.deepEqual(reported, [first])
})

test('onDocument reports the document the result was read from when the page replaced it before it was readable', async t => {
  const { page } = await openPage(t)
  const other = await servePage(t, html(OTHER_BUTTON))
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  const first = loaderOf(page)
  const isolated = page.mainFrame().isolatedRealm()
  const evaluate = isolated.evaluate
  let left = false
  isolated.evaluate = async function (...args) {
    if (args[0]?.name === 'markReadableDocument' && !left) {
      left = true
      await navigateTo(page, other)
      return null
    }
    return evaluate.apply(this, args)
  }
  t.teardown(() => {
    isolated.evaluate = evaluate
  })
  const reported = []
  const { components } = await createBrand.extract(page, {
    onDocument: loaderId => reported.push(loaderId)
  })
  t.is(components.button.primary.background, '#E11D48')
  t.not(loaderOf(page), first)
  t.deepEqual(reported, [loaderOf(page)])
})

test('onDocument reports the document of a page brand loads itself', async t => {
  const { page, brand } = await openPage(t)
  const reported = []
  await brand(page)(await servePage(t, html(HOVER_PAGE)), {
    onDocument: loaderId => reported.push(loaderId)
  })
  t.deepEqual(reported, [loaderOf(page)])
})

test('onDocument is not called by an extraction that fails, even when its read resumes later', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  const isolated = page.mainFrame().isolatedRealm()
  const evaluate = isolated.evaluate
  let resume
  const resumed = new Promise(resolve => {
    resume = resolve
  })
  isolated.evaluate = async function (...args) {
    await resumed
    return evaluate.apply(this, args)
  }
  t.teardown(() => {
    isolated.evaluate = evaluate
  })
  const reported = []
  const extraction = createBrand.extract(page, {
    timeout: 300,
    onDocument: loaderId => reported.push(loaderId)
  })
  await t.throwsAsync(extraction, { code: 'EBRWSRTIMEOUT' })
  resume()
  await new Promise(resolve => setTimeout(resolve, 300))
  t.deepEqual(reported, [])
})

test('onDocument that throws fails the extraction and is not called again, even with the error of a lost page', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  let calls = 0
  const extraction = createBrand.extract(page, {
    timeout: 3000,
    onDocument: () => {
      calls++
      throw Object.assign(new Error('callback'), { code: 'EBRWSRCONTEXTCONNRESET' })
    }
  })
  await t.throwsAsync(extraction, { message: 'callback' })
  t.is(calls, 1)
})

const openPrerendering = async (t, page) => {
  let onPrerendered
  const prerendered = new Promise(resolve => {
    onPrerendered = resolve
  })
  const rules = JSON.stringify({
    prerender: [{ source: 'list', urls: ['/next'], eagerness: 'immediate' }]
  })
  const next = `${OTHER_BUTTON}${TALL_PAGE}<script>addEventListener('load', () => fetch('/loaded'))</script>`
  const url = await runServer(t, ({ req, res }) => {
    res.setHeader('content-type', 'text/html')
    if (req.url === '/loaded') {
      res.end()
      return onPrerendered()
    }
    res.end(
      html(
        req.url === '/next'
          ? next
          : `${HOVER_PAGE}${TALL_PAGE}<script type="speculationrules">${rules}</script>`
      )
    )
  })
  await page.goto(url)
  await prerendered
}

const extractionGlobals = page =>
  page
    .mainFrame()
    .isolatedRealm()
    .evaluate(() => Object.keys(globalThis).filter(key => key.startsWith('__browserlessBrand')))

test('a page that activates a prerendered document during an extraction is read from that document, which keeps its scroll', async t => {
  const { page } = await openPage(t)
  await openPrerendering(t, page)
  await page.evaluate(() => window.scrollTo(0, 1234))
  const client = page._client()
  navigateDuringStates(page, () => navigateTo(page, '/next'))
  const { components, partial } = await createBrand.extract(page)
  t.not(page._client(), client)
  t.is(components.button.primary.background, '#E11D48')
  t.false(partial)
  await new Promise(resolve => setTimeout(resolve, 300))
  t.is(await page.evaluate(() => window.scrollY), 0)
})

test('a page that activates a prerendered document right after marking the first keeps none of the extraction globals', async t => {
  const { page } = await openPage(t)
  await openPrerendering(t, page)
  const isolated = page.mainFrame().isolatedRealm()
  const evaluate = isolated.evaluate
  const keys = []
  isolated.evaluate = async function (...args) {
    const value = await evaluate.apply(this, args)
    keys.push(args[1]?.candidatesKey)
    if (keys.length === 1) {
      await navigateTo(page, '/next')
      await new Promise(resolve => setTimeout(resolve, 300))
      keys.push('swapped')
    }
    return value
  }
  t.teardown(() => {
    isolated.evaluate = evaluate
  })
  const { components } = await createBrand.extract(page)
  t.is(components.button.primary.background, '#E11D48')
  t.false(keys.slice(keys.indexOf('swapped')).includes(keys[0]))
  t.deepEqual(await extractionGlobals(page), [])
})

test('a command that fails because the page activated a prerendered document does not fail the extraction', async t => {
  const { page } = await openPage(t)
  await openPrerendering(t, page)
  const client = page._client()
  navigateDuringStates(page, async () => {
    page
      .evaluate(() => {
        window.location.href = '/next'
      })
      .catch(() => {})
    while (page._client() === client) await new Promise(resolve => setImmediate(resolve))
    throw new Error('Protocol error (DOM.pushNodesByBackendIdsToFrontend): No node found')
  })
  const { components } = await createBrand.extract(page)
  t.is(components.button.primary.background, '#E11D48')
})

test('an extraction whose deadline passes between two documents evaluates nothing in the second', async t => {
  const { page } = await openPage(t)
  const other = await servePage(t, html(OTHER_BUTTON))
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  const isolated = page.mainFrame().isolatedRealm()
  const evaluate = isolated.evaluate
  const evaluations = []
  let navigated = false
  isolated.evaluate = async function (...args) {
    evaluations.push(Date.now())
    if (navigated) return new Promise(() => {})
    if (typeof args[0] === 'string') {
      navigated = true
      await navigateTo(page, other)
    }
    return evaluate.apply(this, args)
  }
  t.teardown(() => {
    isolated.evaluate = evaluate
  })
  await t.throwsAsync(createBrand.extract(page, { timeout: 800 }), { code: 'EBRWSRTIMEOUT' })
  const deadline = Date.now()
  await new Promise(resolve => setTimeout(resolve, 1500))
  t.true(navigated)
  t.is(evaluations.filter(at => at > deadline).length, 0)
})

test('a loaded document is read without waiting for the grace of one that is still loading', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(OTHER_BUTTON)))
  const isolated = page.mainFrame().isolatedRealm()
  const evaluate = isolated.evaluate
  let marks = 0
  isolated.evaluate = async function (...args) {
    if (args[1] && 'waits' in args[1]) marks++
    return evaluate.apply(this, args)
  }
  t.teardown(() => {
    isolated.evaluate = evaluate
  })
  await createBrand.extract(page)
  t.is(marks, 1)
})

test('a document that takes over a second to parse is read once it is parsed', async t => {
  const { page } = await openPage(t)
  const { url, release } = await serveHeldBody(t, html(OTHER_BUTTON))
  await openUnloaded(page, url)
  setTimeout(release, 1500)
  const { components, partial } = await createBrand.extract(page)
  t.is(components.button.primary.background, '#E11D48')
  t.false(partial)
})

test('a page that detaches and never reports it closed ends at the deadline and is not polled after it', async t => {
  const { page } = await openPage(t)
  const { url } = await serveHeldBody(t, html(OTHER_BUTTON))
  await openUnloaded(page, url)
  const extracting = createBrand.extract(page, { timeout: 800 })
  let checks = 0
  await page.close()
  page.isClosed = () => {
    checks++
    return false
  }
  await t.throwsAsync(extracting, { code: 'EBRWSRTIMEOUT' })
  const checksAtDeadline = checks
  await new Promise(resolve => setTimeout(resolve, 200))
  t.true(checksAtDeadline > 0)
  t.true(checks - checksAtDeadline <= 1)
  delete page.isClosed
})

test('a page that closes while it loads fails the extraction at once', async t => {
  const { page } = await openPage(t)
  const { url } = await serveHeldBody(t, html(OTHER_BUTTON))
  await openUnloaded(page, url)
  const startedAt = Date.now()
  const extracting = createBrand.extract(page)
  await page.close()
  await t.throwsAsync(extracting, { code: 'EBRWSRCONTEXTCONNRESET' })
  t.true(Date.now() - startedAt < 3000)
})

test('a page that never stops navigating ends at the deadline', async t => {
  const { page } = await openPage(t)
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(html(`${OTHER_BUTTON}<script>location.replace('/' + Math.random())</script>`))
  })
  page.goto(url).catch(() => {})
  await page.waitForRequest(url)
  const startedAt = Date.now()
  await t.throwsAsync(createBrand.extract(page, { timeout: 1500 }), { code: 'EBRWSRTIMEOUT' })
  t.true(Date.now() - startedAt < 4000)
})

const hoverOf = async (t, page, body) => {
  await page.goto(await servePage(t, html(body)))
  const { components } = await createBrand.extract(page)
  return components.button.primary
}

test('a covering label that transitions its fill on hover is read at the value it ends at', async t => {
  const { page } = await openPage(t)
  const primary = await hoverOf(
    t,
    page,
    `<style>
      .cta { display: inline-block; text-decoration: none }
      .cta span { display: inline-block; padding: 12px 24px; color: #FFFFFF; background: #533AFD; transition: background-color 1s linear }
      .cta:hover span { background: #000000 }
    </style>
    <a class="cta" href="/x"><span>Buy now</span></a>`
  )
  t.is(primary.background, '#533AFD')
  t.is(primary.hover.background, '#000000')
})

test('a hover sweep that paints an opaque pseudo-element over a filled control is the hover fill', async t => {
  const { page } = await openPage(t)
  const primary = await hoverOf(
    t,
    page,
    `<style>
      .cta { position: relative; z-index: 0; overflow: hidden; display: inline-block; padding: 12px 24px; color: #FFFFFF; background: #533AFD }
      .cta::before { content: ''; position: absolute; inset: 0; background: #000000; opacity: 0; transition: opacity 1s linear; z-index: -1 }
      .cta:hover::before { opacity: 1 }
    </style>
    <a class="cta" href="/x">Buy now</a>`
  )
  t.is(primary.background, '#533AFD')
  t.is(primary.hover.background, '#000000')
})

test('a pseudo-element painted under a control that forms no stacking context does not replace its fill', async t => {
  const { page } = await openPage(t)
  const primary = await hoverOf(
    t,
    page,
    `<style>
      .cta { display: inline-block; padding: 12px 24px; color: #FFFFFF; background: #533AFD }
      .cta::before { content: ''; position: absolute; inset: 0; background: #000000; z-index: -1 }
    </style>
    <a class="cta" href="/x">Buy now</a>`
  )
  t.is(primary.background, '#533AFD')
})

test('a page that rewrites itself with document.open between two reads is read from the rewritten document, and keeps none of the extraction globals', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      html(
        `${HOVER_PAGE}<div style="position:fixed;inset:0;overflow:hidden"><div style="height:3000px">${LOREM}</div></div>${TALL_PAGE}`
      )
    )
  )
  let rewritten = false
  sessionHooks.set(page, session => {
    const send = session.send
    session.send = async (method, params) => {
      const response = await send(method, params)
      if (method === 'DOM.pushNodesByBackendIdsToFrontend' && !rewritten) {
        rewritten = true
        await page.evaluate(markup => {
          document.open()
          document.write(markup)
          document.close()
        }, html(OTHER_BUTTON))
      }
      return response
    }
    return session
  })
  const { components } = await createBrand.extract(page)
  t.is(components.button.primary.background, '#E11D48')
  const leftovers = await page
    .mainFrame()
    .isolatedRealm()
    .evaluate(() => Object.keys(globalThis).filter(key => key.includes(':scrolling-')))
  t.deepEqual(leftovers, [])
})

test('an opaque pseudo-element in normal stacking order is the hover fill of a control without a stacking context', async t => {
  const { page } = await openPage(t)
  const primary = await hoverOf(
    t,
    page,
    `<style>
      .cta { position: relative; display: inline-block; padding: 12px 24px; color: #FFFFFF; background: #533AFD }
      .cta::before { content: ''; position: absolute; inset: 0; background: #000000; opacity: 0 }
      .cta:hover::before { opacity: 1 }
    </style>
    <a class="cta" href="/x">Buy now</a>`
  )
  t.is(primary.background, '#533AFD')
  t.is(primary.hover.background, '#000000')
})

const SWEEP_BASE = `.cta { position: relative; overflow: hidden; isolation: isolate; display: inline-block; padding: 12px 24px; color: #FFFFFF; background: #533AFD }
  .cta::before { content: ''; position: absolute; inset: 0; background: #E11D48; z-index: -1; transition: all 400ms }`

const HIDDEN_SWEEPS = {
  'clip-path inset': [
    '.cta::before { clip-path: inset(0 100% 0 0) } .cta:hover::before { clip-path: inset(0) }',
    '#E11D48'
  ],
  'clip-path circle': [
    '.cta::before { clip-path: circle(0%) } .cta:hover::before { clip-path: circle(100%) }',
    '#E11D48'
  ],
  visibility: [
    '.cta::before { visibility: hidden } .cta:hover::before { visibility: visible }',
    '#E11D48'
  ],
  'left offset': [
    '.cta::before { inset: 0 auto 0 auto; width: 100%; left: -100% } .cta:hover::before { left: 0 }',
    '#E11D48'
  ],
  'top offset': [
    '.cta::before { inset: auto 0 auto 0; height: 100%; top: 100% } .cta:hover::before { top: 0 }',
    '#E11D48'
  ],
  'filter opacity': [
    '.cta::before { filter: opacity(0) } .cta:hover::before { filter: none }',
    '#E11D48'
  ]
}

for (const [name, [css, hover]] of Object.entries(HIDDEN_SWEEPS)) {
  test(`a hover sweep hidden at rest by ${name} is not the resting fill`, async t => {
    const { page } = await openPage(t)
    await page.goto(
      await servePage(
        t,
        html(`<style>${SWEEP_BASE} ${css}</style><a class="cta" href="/x">Start now</a>`)
      )
    )
    const { colors, components } = await createBrand.extract(page)
    t.is(components.button.primary.background, '#533AFD')
    t.is(colors.primary, '#533AFD')
    t.is(components.button.primary.hover?.background, hover)
  })
}

test('a translucent sheen covering a control does not replace its fill', async t => {
  const { page } = await openPage(t)
  const primary = await hoverOf(
    t,
    page,
    `<style>
      .cta { position: relative; display: inline-block; padding: 12px 24px; color: #FFFFFF; background: #533AFD }
      .cta::before { content: ''; position: absolute; inset: 0; background: #FFFFFF33 }
    </style>
    <a class="cta" href="/x">Buy now</a>`
  )
  t.is(primary.background, '#533AFD')
})

test('an extraction past its deadline evaluates nothing more in the page', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  const isolated = page.mainFrame().isolatedRealm()
  const evaluate = isolated.evaluate
  const evaluations = []
  isolated.evaluate = async function (...args) {
    evaluations.push(Date.now())
    if (evaluations.length === 1) await new Promise(resolve => setTimeout(resolve, 600))
    return evaluate.apply(this, args)
  }
  t.teardown(() => {
    isolated.evaluate = evaluate
  })
  const error = await t.throwsAsync(createBrand.extract(page, { timeout: 300 }))
  t.is(error.code, 'EBRWSRTIMEOUT')
  const deadline = Date.now()
  await new Promise(resolve => setTimeout(resolve, 800))
  t.is(evaluations.filter(at => at > deadline).length, 0)
})

test('a page whose stylesheets take longer than the deadline to enable still returns what it shows, marked partial', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  sessionHooks.set(page, session => {
    const send = session.send
    session.send = async (method, params) => {
      if (method !== 'CSS.enable') return send(method, params)
      return new Promise((resolve, reject) => {
        const waiting = setInterval(() => {
          if (!session.detached) return
          clearInterval(waiting)
          reject(new Error('Brand session closed'))
        }, 10)
      })
    }
    return session
  })
  const started = Date.now()
  const { colors, partial } = await createBrand.extract(page, { timeout: 2000 })
  t.true(partial)
  t.is(colors.primary, '#533AFD')
  t.true(Date.now() - started < 2000, `settled after ${Date.now() - started}ms`)
})

const INVISIBLE = '#E11D48'
const BLACK_BUTTON =
  '.cta { display: inline-block; position: relative; padding: 12px 24px; color: #FFFFFF; background: #0A0A0A; text-decoration: none }'
const OUTLINED_BUTTON =
  '.cta { display: inline-block; padding: 12px 24px; color: #111111; border: 1px solid #CCCCCC; text-decoration: none }'
const COVER = `content: ''; position: absolute; inset: 0; background: ${INVISIBLE}`

const INVISIBLE_FILLS = {
  'a covering label at opacity 0': [
    OUTLINED_BUTTON,
    `.cta > span { display: block; padding: 12px; margin: -12px -24px; background: ${INVISIBLE}; opacity: 0 }`,
    '<span>Get started</span>'
  ],
  'a covering label clipped away': [
    OUTLINED_BUTTON,
    `.cta > span { display: block; background: ${INVISIBLE}; clip-path: inset(0 100% 0 0) }`,
    '<span>Get started</span>'
  ],
  'a pseudo-element under clip: rect(0, 0, 0, 0)': [
    BLACK_BUTTON,
    `.cta::before { ${COVER}; clip: rect(0, 0, 0, 0) }`,
    'Get started'
  ],
  'a pseudo-element under a transparent mask': [
    BLACK_BUTTON,
    `.cta::before { ${COVER}; mask-image: linear-gradient(transparent, transparent) }`,
    'Get started'
  ],
  'a gradient parked off the box by background-position': [
    OUTLINED_BUTTON,
    `.cta { background: linear-gradient(to right, ${INVISIBLE} 50%, #FFFFFF 50%); background-size: 200% 100%; background-position: right bottom }`,
    'Get started'
  ],
  'a gradient sized to nothing': [
    OUTLINED_BUTTON,
    `.cta { background: linear-gradient(${INVISIBLE}, ${INVISIBLE}) no-repeat; background-size: 0% 100% }`,
    'Get started'
  ],
  'a pseudo-element moved out by a margin': [
    BLACK_BUTTON,
    `.cta { overflow: hidden } .cta::before { content: ''; position: absolute; left: 0; top: 0; width: 100%; height: 100%; background: ${INVISIBLE}; margin-left: -100% }`,
    'Get started'
  ],
  'a pseudo-element moved out by translate': [
    BLACK_BUTTON,
    `.cta { overflow: hidden } .cta::before { ${COVER}; translate: -100% 0 }`,
    'Get started'
  ],
  'a pseudo-element at scale 0': [
    BLACK_BUTTON,
    `.cta::before { ${COVER}; scale: 0 }`,
    'Get started'
  ]
}

for (const [name, [base, css, label]] of Object.entries(INVISIBLE_FILLS)) {
  test(`${name} is never a control fill or the primary`, async t => {
    const { page } = await openPage(t)
    const buttons = Array.from({ length: 3 }, () => `<a class="cta" href="/x">${label}</a>`).join(
      ' '
    )
    await page.goto(await servePage(t, html(`<style>${base} ${css}</style>${buttons}`)))
    const { colors, components } = await createBrand.extract(page)
    t.not(colors.primary, INVISIBLE)
    t.not(components.button?.primary?.background, INVISIBLE)
    t.false(colors.palette.some(({ hex }) => hex === INVISIBLE))
  })
}

const INVISIBLE_OVERLAYS = {
  'clip-path inset': 'clip-path: inset(0 100% 0 0)',
  'clip-path circle': 'clip-path: circle(0)',
  'a transparent mask': 'mask-image: linear-gradient(transparent, transparent)',
  'filter opacity': 'filter: opacity(0)'
}

for (const [name, css] of Object.entries(INVISIBLE_OVERLAYS)) {
  test(`a full-page overlay hidden by ${name} is not the background or in the palette`, async t => {
    const { page } = await openPage(t)
    await page.goto(
      await servePage(
        t,
        html(`<style>.overlay { position: absolute; left: 0; top: 0; width: 100%; height: 900px; background: ${INVISIBLE}; ${css} }</style>
        <div class="overlay"></div><div style="height: 900px"></div>`)
      )
    )
    const { colors } = await createBrand.extract(page)
    t.is(colors.background, '#FFFFFF')
    t.false(colors.palette.some(({ hex }) => hex === INVISIBLE))
  })
}

test('a page with so many inserted rules that CSS.enable outlasts the deadline returns what it shows, marked partial', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      html(`${HOVER_PAGE}<script>
        const sheet = document.head.appendChild(document.createElement('style')).sheet
        for (let rule = 0; rule < 30000; rule++) sheet.insertRule(\`.generated-\${rule} { color: #123456 }\`)
      </script>`)
    )
  )
  const started = Date.now()
  const { colors, partial } = await createBrand.extract(page)
  t.log(`settled after ${Date.now() - started}ms`)
  t.true(partial)
  t.is(colors.primary, '#533AFD')
})

test('a page that navigates while a read is running is not scrolled to where the old document was', async t => {
  const { page } = await openPage(t)
  const other = await servePage(t, html(`<p>Other</p>${TALL_PAGE}`))
  await page.goto(
    await servePage(
      t,
      html(
        `<div style="position:fixed;inset:0;overflow:hidden"><div style="height:3000px">${LOREM}</div></div>${TALL_PAGE}`
      )
    )
  )
  await page.evaluate(() => window.scrollTo(0, 1234))
  const isolated = page.mainFrame().isolatedRealm()
  const evaluate = isolated.evaluate
  const homes = []
  let navigated = false
  isolated.evaluate = function (script, ...rest) {
    if (script.name === 'forgetScrollingLayers') homes.push(rest[0].home)
    if (navigated || typeof script !== 'string' || !script.includes('scrolling-probe')) {
      return evaluate.call(this, script, ...rest)
    }
    navigated = true
    const reading = evaluate.call(
      this,
      `new Promise(resolve => setTimeout(resolve, 500)).then(() => ${script})`,
      ...rest
    )
    page.evaluate(target => {
      window.location.href = target
    }, other)
    return reading
  }
  t.teardown(() => {
    isolated.evaluate = evaluate
  })
  await createBrand.extract(page)
  t.is(homes[0], null)
  t.is(await page.evaluate(() => window.scrollY), 0)
})

test('a page that navigates between marking the document and the first read is read from the new document, which keeps its scroll', async t => {
  const { page } = await openPage(t)
  const other = await servePage(
    t,
    html(`<a class="button" href="/y" style="background:#E11D48">Other</a>${TALL_PAGE}`)
  )
  await page.goto(await servePage(t, html(`${HOVER_PAGE}${TALL_PAGE}`)))
  await page.evaluate(() => window.scrollTo(0, 1234))
  const isolated = page.mainFrame().isolatedRealm()
  const evaluate = isolated.evaluate
  let navigated = false
  isolated.evaluate = async function (...args) {
    if (typeof args[0] === 'string' && !navigated) {
      navigated = true
      await Promise.all([
        page.waitForNavigation(),
        page.evaluate(target => {
          window.location.href = target
        }, other)
      ])
    }
    return evaluate.apply(page.mainFrame().isolatedRealm(), args)
  }
  t.teardown(() => {
    isolated.evaluate = evaluate
  })
  const { components } = await createBrand.extract(page)
  t.is(components.button.primary.background, '#E11D48')
  await new Promise(resolve => setTimeout(resolve, 300))
  t.is(await page.evaluate(() => window.scrollY), 0)
})

test('a late page read that never answers still returns what the screens showed, marked partial', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  const isolated = page.mainFrame().isolatedRealm()
  const evaluate = isolated.evaluate
  let lateReads = 0
  isolated.evaluate = function (...args) {
    const isLateRead = typeof args[0] === 'string' && args[0].includes('"top":null')
    if (isLateRead && ++lateReads === 2) return new Promise(() => {})
    return evaluate.apply(this, args)
  }
  t.teardown(() => {
    isolated.evaluate = evaluate
  })
  const { colors, partial } = await createBrand.extract(page)
  t.true(partial)
  t.is(colors.primary, '#533AFD')
})

for (const skipped of ['layout', 'typography']) {
  test(`skipping ${skipped} alone still reads the stylesheets the other group needs`, async t => {
    const { page } = await openPage(t)
    await page.goto(await serveFixture(t))
    const calls = recordProtocol(page)
    await createBrand.extract(page, { groups: { [skipped]: false } })
    t.true(calls.some(({ method }) => method === 'CSS.getStyleSheetText'))
  })
}

for (const skipped of ['colors', 'components']) {
  test(`skipping ${skipped} alone still reads breakpoints from the stylesheets`, async t => {
    const { layout } = await extract(t, await serveFixture(t), { groups: { [skipped]: false } })
    t.deepEqual(layout.breakpoints, [768, 1024, 1440])
  })
}

test('stylesheets and queries for print only add no breakpoint', async t => {
  const css = body => ({ headers: { 'content-type': 'text/css' }, body })
  const width = px => `@media (min-width: ${px}px) { p { color: #111111 } }`
  const url = await serveRoutes(t, {
    '/': {
      headers: HTML,
      body: html('<p>shown</p>').replace(
        '</head>',
        `<link rel="stylesheet" media="print" href="/linked.css">
        <link rel="stylesheet" href="/shown.css">
        <style media="only print">${width(500)}</style>
        <style>@import url(/imported.css) print; @media print { ${width(550)} } ${width(
          900
        )}</style>
        </head>`
      )
    },
    '/linked.css': css(width(600)),
    '/imported.css': css(width(700)),
    '/shown.css': css(width(800))
  })
  const { layout } = await extract(t, url)
  t.deepEqual(layout.breakpoints, [800, 900])
})

test('a frame inside the page navigating does not stop the extraction', async t => {
  const { page } = await openPage(t)
  const url = await serveRoutes(t, {
    '/': {
      headers: { 'content-type': 'text/html' },
      body: html(`${HOVER_PAGE}<iframe id="frame" src="/frame?0"></iframe><script>
        let visit = 0
        setInterval(() => { document.getElementById('frame').src = '/frame?' + ++visit }, 20)
      </script>`)
    },
    ...Object.fromEntries(
      Array.from({ length: 1000 }, (_, visit) => [
        `/frame?${visit}`,
        { headers: { 'content-type': 'text/html' }, body: `<p>${visit}</p>` }
      ])
    )
  })
  await page.goto(url)
  const { colors } = await createBrand.extract(page)
  t.is(colors.primary, '#533AFD')
})

const VISIBLE_FILLS = {
  'a pill whose fill is a child clipped to rounded corners': [
    '.cta { display: inline-block; text-decoration: none } .cta > span { display: block; padding: 12px 24px; color: #FFFFFF; background: #E6007A; clip-path: inset(0 round 999px) }',
    '<span>Get started</span>'
  ],
  'a fill child with a drop shadow': [
    '.cta { display: inline-block; text-decoration: none } .cta > span { display: block; padding: 12px 24px; color: #FFFFFF; background: #E6007A; filter: drop-shadow(0 2px 4px #00000033) }',
    '<span>Get started</span>'
  ],
  'a gradient sized to contain': [
    '.cta { display: inline-block; padding: 12px 24px; color: #FFFFFF; text-decoration: none; background: linear-gradient(#E6007A, #E6007A); background-size: contain }',
    'Get started'
  ]
}

for (const [name, [css, label]] of Object.entries(VISIBLE_FILLS)) {
  test(`${name} is the control fill and the primary`, async t => {
    const { page } = await openPage(t)
    const buttons = Array.from({ length: 3 }, () => `<a class="cta" href="/x">${label}</a>`).join(
      ' '
    )
    await page.goto(await servePage(t, html(`<style>${css}</style>${buttons}`)))
    const { colors, components } = await createBrand.extract(page)
    t.is(components.button.primary.background, '#E6007A')
    t.is(colors.primary, '#E6007A')
  })
}

const LINK = '#146DC7'

const callsToAction = css =>
  html(`<style>
    a.link { color: ${LINK} }
    .cta { display: inline-block; padding: 14px 28px; border-radius: 8px; color: #FFFFFF; text-decoration: none; font-weight: 600 }
    ${css}
  </style><header><a class="link" href="/">Home</a></header>
  <a class="cta" href="/signup">Start now</a> <a class="cta" href="/try">Try now</a>
  <p><a class="link" href="/docs">Read the docs</a> and <a class="link" href="/pricing">see pricing</a></p>`)

const GRADIENT_BUTTONS = {
  'a gradient': '.cta { background-image: linear-gradient(90deg, #00C4CC, #8B3DFF) }',
  'a gradient over a background color':
    '.cta { background-color: #117AF3; background-image: linear-gradient(#0067DE, #146DC7) }'
}

for (const [name, css] of Object.entries(GRADIENT_BUTTONS)) {
  test(`a button filled by ${name} has no background, and the link color is the primary`, async t => {
    const { page } = await openPage(t)
    await page.goto(await servePage(t, callsToAction(css)))
    const { colors, components } = await createBrand.extract(page)
    t.like(components.button.primary, { background: null, color: '#FFFFFF' })
    t.is(colors.primary, LINK)
  })
}

test('a solid button keeps its fill as the background and the primary', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, callsToAction('.cta { background-color: #8B3DFF }')))
  const { colors, components } = await createBrand.extract(page)
  t.is(components.button.primary.background, '#8B3DFF')
  t.is(colors.primary, '#8B3DFF')
})

const TINT = '#117AF3'
const GRADIENT_OVER_TINT = `background: linear-gradient(#0067DE, #146DC7) ${TINT}`

const tintedCallsToAction = buttonCss =>
  html(`<style>
    a { color: ${LINK} }
    button { padding: 20px 64px; border: 0; color: #FFFFFF; background-color: ${TINT}; ${buttonCss} }
    a.pill { display: inline-block; padding: 10px 20px; background: rgba(17, 122, 243, .1) }
  </style>${'<button>Try it free</button><p>Text with <a href="/a">a link</a>.</p>'.repeat(6)}
  <a class="pill" href="/c">Learn more</a>`)

const usageOf = (colors, hex) => colors.palette.find(entry => entry.hex === hex)?.usage ?? 0

test('a color covered by a gradient counts no area, so the tints of it do not make it the primary', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(t, tintedCallsToAction('background-image: linear-gradient(#0067DE, #146DC7)'))
  )
  const { colors } = await createBrand.extract(page)
  t.is(usageOf(colors, TINT), 0, JSON.stringify(colors.palette))
  t.is(colors.primary, LINK)
})

test('a color under a box its gradient covers counts no area', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      html(`<div style="background:#16A34A">
        <div style="height:400px;${GRADIENT_OVER_TINT}"></div>
      </div>`)
    )
  )
  const { colors } = await createBrand.extract(page)
  t.is(usageOf(colors, '#16A34A'), 0, JSON.stringify(colors.palette))
  t.is(usageOf(colors, TINT), 0, JSON.stringify(colors.palette))
})

test('a color covered by the gradient of a translucent box counts no area', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(t, html(`<div style="height:400px;opacity:.5;${GRADIENT_OVER_TINT}"></div>`))
  )
  const { colors } = await createBrand.extract(page)
  t.is(usageOf(colors, TINT), 0, JSON.stringify(colors.palette))
})

test('a box filled by a gradient over a color behind an invisible native button is a control', async t => {
  const button =
    label => `<span style="display:inline-block;position:relative;${GRADIENT_OVER_TINT};border-radius:20px;margin:8px">
    <span style="display:block;position:relative">
      <input type="submit" value="${label}" style="position:absolute;inset:0;width:100%;height:100%;opacity:0.01">
      <span style="display:block;padding:8px 16px;color:#FFFFFF">${label}</span>
    </span></span>`
  const url = await servePage(
    t,
    html(['Add to Cart', 'Buy Now', 'Add to Cart'].map(button).join(''))
  )
  const { colors, components } = await extract(t, url)
  t.like(components.button.primary, { background: null, color: '#FFFFFF', padding: [8, 16, 8, 16] })
  t.is(usageOf(colors, TINT), 0, JSON.stringify(colors.palette))
})

const UNCOVERING_GRADIENTS = {
  'no background image': 'background-image: none',
  'a gradient of transparent stops': 'background-image: linear-gradient(transparent, transparent)',
  'a translucent gradient': 'background-image: linear-gradient(#0067DE33, #146DC733)',
  'a gradient blended into it':
    'background-image: linear-gradient(#FFFFFF, #FFFFFF); background-blend-mode: multiply',
  'a gradient sized to a corner':
    'background-image: linear-gradient(#0067DE, #146DC7); background-size: 8px 8px; background-repeat: no-repeat'
}

for (const [name, css] of Object.entries(UNCOVERING_GRADIENTS)) {
  test(`a background color under ${name} counts its area`, async t => {
    const { page } = await openPage(t)
    await page.goto(await servePage(t, tintedCallsToAction(css)))
    const { colors } = await createBrand.extract(page)
    t.true(usageOf(colors, TINT) > 0)
    t.is(colors.primary, TINT)
  })
}

const GRADIENT_CLIPPED_INSIDE_ITS_COLOR = `background-color: ${TINT}; background-image: linear-gradient(#0067DE, #146DC7), none`

const COLOR_RINGS = {
  'the padding': 'padding: 40px; background-clip: content-box, border-box',
  'the padding of a bordered box':
    'padding: 40px; border: 4px solid #111111; background-clip: content-box, padding-box',
  'the gaps of a dashed border':
    'border: 40px dashed #FFFFFF; background-clip: padding-box, border-box',
  'the gap of a double border':
    'border: 40px double #FFFFFF; background-clip: padding-box, border-box',
  'a transparent border':
    'border: 40px solid transparent; background-clip: padding-box, border-box',
  'a transparent border its unrepeated gradient stops at':
    'border: 40px solid transparent; background-repeat: no-repeat',
  'the padding inside the border box its unrepeated gradient starts from':
    'padding: 40px; background-repeat: no-repeat; background-origin: border-box; background-clip: content-box, border-box',
  'a transparent border its gradient repeated along one axis stops at':
    'border: 40px solid transparent; background-repeat: repeat-x'
}

for (const [name, ring] of Object.entries(COLOR_RINGS)) {
  test(`a color that shows in ${name} around its gradient counts its area`, async t => {
    const { page } = await openPage(t)
    await page.goto(
      await servePage(
        t,
        html(`<div style="height:400px;${GRADIENT_CLIPPED_INSIDE_ITS_COLOR};${ring}"></div>`)
      )
    )
    const { colors } = await createBrand.extract(page)
    t.true(usageOf(colors, TINT) > 0, JSON.stringify(colors.palette))
  })
}

const NO_COLOR_RINGS = {
  'no padding to show in': 'background-clip: content-box, border-box',
  'no border to show in': 'padding: 40px; background-clip: padding-box, border-box',
  'no border and a translucent text color':
    'color: #11111180; background-clip: padding-box, border-box',
  'a solid border over it': 'border: 40px solid #111111; background-clip: padding-box, border-box',
  'a double border too thin for a gap over it':
    'border: 2px double #111111; background-clip: padding-box, border-box',
  'a transparent border its repeated gradient tiles under': 'border: 40px solid transparent',
  'a transparent border its unrepeated gradient fixed to the viewport paints under':
    'border: 40px solid transparent; background-repeat: no-repeat; background-attachment: fixed',
  'a transparent border its unrepeated gradient starts from':
    'border: 40px solid transparent; background-repeat: no-repeat; background-origin: border-box',
  'the same clip as its gradient': 'padding: 40px; background-clip: content-box',
  'a narrower clip than its gradient': 'padding: 40px; background-clip: border-box, content-box'
}

for (const [name, ring] of Object.entries(NO_COLOR_RINGS)) {
  test(`a color with ${name} around the gradient that covers it counts no area`, async t => {
    const { page } = await openPage(t)
    await page.goto(
      await servePage(
        t,
        html(`<div style="height:400px;${GRADIENT_CLIPPED_INSIDE_ITS_COLOR};${ring}"></div>`)
      )
    )
    const { colors } = await createBrand.extract(page)
    t.is(usageOf(colors, TINT), 0, JSON.stringify(colors.palette))
  })
}

const GRADIENT_CANVASES = {
  'the body': `<body style="margin:0;min-height:100vh;${GRADIENT_OVER_TINT}">`,
  'the root': `<html style="min-height:100%;${GRADIENT_OVER_TINT}"><body style="margin:0">`,
  'the body of a root with its own color': `<html style="background:#FFFFFF"><body style="margin:0;min-height:100vh;${GRADIENT_OVER_TINT}">`
}

for (const [name, canvas] of Object.entries(GRADIENT_CANVASES)) {
  test(`the color under a gradient that covers ${name} still stands for the page background`, async t => {
    const { page } = await openPage(t)
    await page.goto(await servePage(t, `<!doctype html>${canvas}<p>${LOREM.repeat(4)}</p>`))
    const { colors } = await createBrand.extract(page)
    t.is(colors.background, TINT, JSON.stringify(colors.palette))
  })
}

const FLAT_AT_THE_PROBES = 'linear-gradient(#00C4CC, #8B3DFF)'

test('a solid button that turns into a gradient on hover reports a hover with no background', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      callsToAction(
        `.cta { background-color: #8B3DFF } .cta:hover { background-image: ${FLAT_AT_THE_PROBES} }`
      )
    )
  )
  const { components } = await createBrand.extract(page)
  t.is(components.button.primary.background, '#8B3DFF')
  t.is(components.button.primary.hover.background, null)
})

test('a gradient button that turns into another gradient on hover reports no hover', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      callsToAction(
        `.cta { background-image: ${FLAT_AT_THE_PROBES} } .cta:hover { background-image: linear-gradient(#E6007A, #146DC7) }`
      )
    )
  )
  const { components } = await createBrand.extract(page)
  t.is(components.button.primary.background, null)
  t.is(components.button.primary.hover, undefined)
})

test('a gradient button that turns solid on hover reports the solid hover', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      callsToAction(
        `.cta { background-image: ${FLAT_AT_THE_PROBES} } .cta:hover { background: #E6007A }`
      )
    )
  )
  const { components } = await createBrand.extract(page)
  t.is(components.button.primary.background, null)
  t.is(components.button.primary.hover.background, '#E6007A')
})

test('an input, a nav and a card filled by a gradient over a color have no background', async t => {
  const { page } = await openPage(t)
  const covered = `background: ${FLAT_AT_THE_PROBES} 0 0 / 200% auto #117AF3`
  await page.goto(
    await servePage(
      t,
      html(`<header style="height: 60px; ${covered}">Brand</header>
        <input type="text" style="width: 240px; height: 40px; ${covered}">
        <div style="width: 300px; height: 200px; padding: 24px; border: 1px solid #222222; ${covered}">Card</div>`)
    )
  )
  const { components } = await createBrand.extract(page)
  t.is(components.input.background, null)
  t.is(components.nav.background, null)
  t.is(components.card.background, null)
})

test('an input drawn only by a gradient is the input of the page', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      html(
        `<input type="text" style="width: 240px; height: 40px; border: 0; background: ${FLAT_AT_THE_PROBES}">`
      )
    )
  )
  const { components } = await createBrand.extract(page)
  t.is(components.input.background, null)
})

test('a fill under a half-transparent wrapper counts for half of the area it covers', async t => {
  const { page } = await openPage(t)
  const covering = async css => {
    await page.goto(
      await servePage(
        t,
        html(`<div style="${css}"><div style="height: 2400px; background: #E6007A"></div></div>`)
      )
    )
    const { colors } = await createBrand.extract(page)
    return colors.palette.find(({ hex }) => hex === '#E6007A')?.usage ?? 0
  }
  const opaque = await covering('')
  for (const css of ['filter: opacity(50%)', 'opacity: 0.5']) {
    const translucent = await covering(css)
    t.true(
      translucent > 0 && translucent < opaque * 0.75,
      `${css}: ${translucent} against ${opaque}`
    )
  }
})

test('text is read by the color its glyphs are filled with', async t => {
  const { page } = await openPage(t)
  const links = fill =>
    Array.from(
      { length: 30 },
      (_, index) =>
        `<a href="/${index}" style="color: #E6007A; -webkit-text-fill-color: ${fill}">Read more ${index}</a>`
    ).join(' ')
  await page.goto(await servePage(t, html(`<p>${links('#111111')}</p>`)))
  t.not((await createBrand.extract(page)).colors.primary, '#E6007A')
  await page.goto(await servePage(t, html(`<p>${links('transparent')}</p>`)))
  t.not((await createBrand.extract(page)).colors.primary, '#E6007A')
})

const SHEETS_OVER_BUDGET = 8
const FILLER_RULES_PER_SHEET = 12000

const sheetOverBudget = index => {
  const filler = Array.from(
    { length: FILLER_RULES_PER_SHEET },
    (_, rule) => `.s${index}-${rule}{color:#123456}`
  ).join('')
  return `<style>@media (min-width: ${
    400 + index * 100
  }px) { .cta { padding: ${index}px } }${filler}</style>`
}

test('the same page gives the same result on every extraction, even with more stylesheet text than the budget', async t => {
  const { page } = await openPage(t)
  const sheets = Array.from({ length: SHEETS_OVER_BUDGET }, (_, index) =>
    sheetOverBudget(index)
  ).join('')
  const url = await servePage(t, html(`${sheets}${HOVER_PAGE}`))
  const results = []
  for (let run = 0; run < 3; run++) {
    const fresh = await page.browserContext().newPage()
    await fresh.goto(url)
    results.push(await createBrand.extract(fresh))
    await fresh.close()
  }
  t.true(results[0].layout.breakpoints.length > 0)
  t.true(results[0].layout.breakpoints.length < SHEETS_OVER_BUDGET)
  t.deepEqual(results[1], results[0])
  t.deepEqual(results[2], results[0])
})

const GHOST_BASE =
  '.ghost { position: absolute; left: 0; top: 0; width: 100%; height: 3000px; background: #E6007A }'

const HIDDEN_LAYERS = {
  'clip-path polygon': '.ghost { clip-path: polygon(0 0, 0 0, 0 0) }',
  'clip-path path': ".ghost { clip-path: path('M0 0') }",
  'clip-path to an empty svg clip': '.ghost { clip-path: url(#empty) }',
  'mask moved off the box':
    '.ghost { -webkit-mask: linear-gradient(#000, #000) no-repeat -99999px 0 / 10px 10px; mask: linear-gradient(#000, #000) no-repeat -99999px 0 / 10px 10px }',
  'mask sized to nothing':
    '.ghost { -webkit-mask: linear-gradient(#000, #000) no-repeat 0 0 / 0 0; mask: linear-gradient(#000, #000) no-repeat 0 0 / 0 0 }',
  'zero-area clip rect': '.ghost { clip: rect(5px 5px 5px 5px) }',
  'background clipped to an empty content box':
    '.ghost { box-sizing: border-box; padding: 0 50%; background-clip: content-box }',
  'gradient painted off the box':
    '.ghost { background: linear-gradient(#E6007A, #E6007A) no-repeat -99999px 0 / 10px 10px; background-color: transparent }',
  'nested opacities': '.ghost { opacity: 0.2 } .ghost-wrap { opacity: 0.2 }'
}

const ghostPage = css =>
  html(`<style>${GHOST_BASE} ${css}</style>
  <svg width="0" height="0" style="position:absolute"><clipPath id="empty"></clipPath></svg>
  <div class="ghost-wrap"><div class="ghost"></div></div>
  <div style="position:relative">${HOVER_PAGE}</div><div style="height:2000px"></div>`)

for (const [name, css] of Object.entries(HIDDEN_LAYERS)) {
  test(`a layer hidden by ${name} is not a color of the page`, async t => {
    const { colors } = await extract(t, await servePage(t, ghostPage(css)))
    t.is(colors.background, '#FFFFFF')
    t.is(colors.primary, '#533AFD')
    t.false(
      colors.palette.some(({ hex }) => hex === '#E6007A'),
      JSON.stringify(colors.palette)
    )
  })
}

test('the only screen of a page is judged on pixels by the measure after its capture', async t => {
  const { colors } = await extract(
    t,
    await servePage(
      t,
      `<!doctype html><body style="margin:0;background:#FFFFFF"><style>${GHOST_BASE} ${HIDDEN_LAYERS['clip-path path']} .ghost { height: 400px }</style>
      <div class="ghost-wrap"><div class="ghost"></div></div><a class="button" style="display:inline-block;padding:12px 24px;background:#533AFD;color:#FFFFFF">Start</a></body>`
    )
  )
  t.false(
    colors.palette.some(({ hex }) => hex === '#E6007A'),
    JSON.stringify(colors.palette)
  )
})

test('a layer hidden on a page that fits one screen is not a color of the page', async t => {
  const { colors } = await extract(
    t,
    await servePage(
      t,
      `<!doctype html><body style="margin:0;background:#FFFFFF"><style>${GHOST_BASE} ${HIDDEN_LAYERS['clip-path polygon']} .ghost { height: 400px }</style>
      <div class="ghost-wrap"><div class="ghost"></div></div><a class="button" style="display:inline-block;padding:12px 24px;background:#533AFD;color:#FFFFFF">Start</a></body>`
    )
  )
  t.false(
    colors.palette.some(({ hex }) => hex === '#E6007A'),
    JSON.stringify(colors.palette)
  )
})

test('a layer hidden on the screens read is dropped below them too', async t => {
  const { page } = await openPage(t)
  const tall =
    html(`<style>.ghost { position: absolute; left: 0; top: 0; width: 100%; height: 40000px; background: #E6007A; clip-path: polygon(0 0, 0 0, 0 0) }</style>
    <div class="ghost"></div><div style="position:relative">${HOVER_PAGE}</div><div style="height:40000px"></div>`)
  await page.goto(await servePage(t, tall))
  const { colors } = await createBrand.extract(page, { timeout: 20000 })
  t.false(
    colors.palette.some(({ hex }) => hex === '#E6007A'),
    JSON.stringify(colors.palette)
  )
})

test('a fill the screen paints over the declared one is the fill reported', async t => {
  const { page } = await openPage(t)
  const primary = await hoverOf(
    t,
    page,
    '<a class="button" href="/x" style="background:#533AFD;box-shadow:inset 0 0 0 100px #0EA5E9">Buy now</a>'
  )
  t.is(primary.background, '#0EA5E9')
})

test('a hover sweep clipped by a polygon is read from the screen', async t => {
  const { page } = await openPage(t)
  const primary = await hoverOf(
    t,
    page,
    `<style>${SWEEP_BASE} .cta::before { clip-path: polygon(0 0, 0 0, 0 100%, 0 100%) } .cta:hover::before { clip-path: polygon(0 0, 100% 0, 100% 100%, 0 100%) }</style>
    <a class="cta" href="/x">Start now</a>`
  )
  t.is(primary.background, '#533AFD')
  t.is(primary.hover.background, '#E11D48')
})

test('a sticky header counts once, not once per screen scrolled', async t => {
  const page = html(
    `<header style="position:sticky;top:0;height:60px;background:#111111"></header>${HOVER_PAGE}<div style="height:8000px"></div>`
  )
  const { colors } = await extract(t, await servePage(t, page))
  const header = colors.palette.find(({ hex }) => hex === '#111111')
  t.truthy(header)
  t.true(header.usage < 0.02, String(header.usage))
})

test('the page is scrolled back to where it was once the extraction ends', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(`${HOVER_PAGE}<div style="height:6000px"></div>`)))
  await page.evaluate(() => window.scrollTo(0, 1234))
  await createBrand.extract(page)
  t.is(await page.evaluate(() => window.scrollY), 1234)
})

test('an extraction cut short while it probes a scrolling layer leaves later scrolls alone', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      html(`<style>@keyframes drift { to { transform: translateY(-40px) } }</style>
      <div style="position:fixed;inset:0;overflow:hidden">
        <div style="height:3000px;animation:drift 0.2s linear infinite alternate">${LOREM}</div>
      </div>
      <div style="height:4000px"></div>`)
    )
  )
  const stepped = page.waitForFunction(() => window.scrollY > 0)
  await createBrand.extract(page, { timeout: 1000 }).catch(() => null)
  await stepped
  await page.evaluate(() => window.scrollTo(0, 300))
  await new Promise(resolve => setTimeout(resolve, 1500))
  t.is(await page.evaluate(() => window.scrollY), 300)
})

test('a page that scrolls itself back still has its first screen judged', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, ghostPage(HIDDEN_LAYERS['clip-path polygon'])))
  await page.evaluate(() => window.addEventListener('scroll', () => window.scrollTo(0, 0)))
  const calls = recordProtocol(page)
  const { colors } = await createBrand.extract(page)
  t.is(colors.background, '#FFFFFF')
  t.false(colors.palette.some(({ hex }) => hex === '#E6007A'))
  const screens = calls.filter(
    ({ method, params }) => method === 'Page.captureScreenshot' && params.clip.scale === 0.25
  )
  t.is(screens.length, 1)
})

test('a screenshot that never answers leaves the declared colors and a partial result, in time', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  recordProtocol(page, { hanging: 'Page.captureScreenshot' })
  const started = Date.now()
  const { colors, components, partial } = await createBrand.extract(page)
  t.true(Date.now() - started < 6000, String(Date.now() - started))
  t.true(partial)
  t.is(colors.primary, '#533AFD')
  t.is(components.button.primary.hover.background, '#4434D4')
})

const hangFirstMeasure = (t, page, isDue) => {
  let hung = false
  onRealm(t, page, 'evaluate', (script, evaluate) => {
    if (hung || !script.includes(String(measureScreen)) || !isDue(script)) return evaluate()
    hung = true
    return never()
  })
}

const SCREEN_CAPTURE_SCALE = 0.25

const countScreenCaptures = page => {
  const captures = { count: 0 }
  sessionHooks.set(page, session => {
    const send = session.send
    session.send = (method, params = {}) => {
      if (method === 'Page.captureScreenshot' && params.clip.scale === SCREEN_CAPTURE_SCALE) {
        captures.count++
      }
      return send(method, params)
    }
    return session
  })
  return captures
}

test('a screen measure that never answers keeps the screens read before it, marked partial, in time', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, ghostPage(HIDDEN_LAYERS['clip-path path'])))
  const captures = countScreenCaptures(page)
  hangFirstMeasure(t, page, () => captures.count > 1)
  const { colors, components, partial } = await createBrand.extract(page, { timeout: 6000 })
  t.true(partial)
  t.is(captures.count, 2)
  t.is(colors.background, '#FFFFFF')
  t.false(
    colors.palette.some(({ hex }) => hex === '#E6007A'),
    JSON.stringify(colors.palette)
  )
  t.is(components.button.primary.hover.background, '#4434D4')
})

const DORMANT_PAGE = `${HOVER_PAGE}<div style="height:2000px"></div>
  <div class="aos-init" style="opacity:0;height:200px;background:#A855F7">Later</div>`

const onClock = (t, page, intercept) => {
  const frame = page.mainFrame()
  const { evaluate } = frame
  frame.evaluate = function (fn, ...args) {
    return intercept(fn.name, () => evaluate.call(this, fn, ...args))
  }
  t.teardown(() => {
    frame.evaluate = evaluate
  })
}

const PAST_SCREENS_END_MS = 3500

const answerPastScreensEnd = async read => {
  const value = await read()
  await new Promise(resolve => setTimeout(resolve, PAST_SCREENS_END_MS))
  return value
}

clockTest(
  'a screen read dropped before its clock jump neither jumps nor scrolls later',
  async t => {
    const { page } = await openPage(t)
    await page.goto(await servePage(t, html(DORMANT_PAGE)))
    const reads = []
    let held
    onRealm(t, page, 'evaluate', (script, evaluate) => {
      if (!script.includes(String(measureScreen))) return evaluate()
      if (script.includes('"settled":true')) reads.push('settled')
      if (held || !script.includes('"readsScreen":false')) return evaluate()
      held = answerPastScreensEnd(evaluate)
      return held
    })
    onClock(t, page, (name, evaluate) => {
      if (name === 'jump') reads.push('jump')
      return evaluate()
    })
    const { partial } = await createBrand.extract(page, { timeout: 6000 })
    t.true(partial)
    t.truthy(held)
    await held
    await new Promise(resolve => setTimeout(resolve, 1000))
    t.deepEqual(reads, [])
  }
)

clockTest(
  'a clock jump still running when the screens run out ends before the clock resumes',
  async t => {
    const { page } = await openPage(t)
    await page.goto(await servePage(t, html(DORMANT_PAGE)))
    const events = []
    const releaseJumpAt = Date.now() + 1300
    onRealm(t, page, 'evaluate', (script, evaluate) => {
      if (script.includes('"settled":true')) events.push('settled')
      return evaluate()
    })
    onClock(t, page, async (name, evaluate) => {
      if (name === 'resumeIn') events.push('resume')
      if (name !== 'jump' || events.includes('jump')) return evaluate()
      events.push('jump')
      const result = await evaluate()
      await new Promise(resolve => setTimeout(resolve, releaseJumpAt - Date.now()))
      events.push('jumped')
      return result
    })
    const { partial } = await createBrand.extract(page, { timeout: 2400 })
    t.true(partial)
    t.deepEqual(events.slice(0, 3), ['jump', 'jumped', 'resume'])
    t.false(events.includes('settled'))
  }
)

test('an after-capture measure that never answers leaves the read partial, in time', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  hangFirstMeasure(t, page, script => script.includes('"top":null'))
  const { components, partial } = await createBrand.extract(page, { timeout: 6000 })
  t.true(partial)
  t.is(components.button.primary.hover.background, '#4434D4')
})

clockTest(
  'a settled screen measure that never answers leaves the read partial, in time',
  async t => {
    const { page } = await openPage(t)
    await page.goto(await servePage(t, html(DORMANT_PAGE)))
    hangFirstMeasure(t, page, script => script.includes('"settled":true'))
    const { components, partial } = await createBrand.extract(page, { timeout: 6000 })
    t.true(partial)
    t.is(components.button.primary.hover.background, '#4434D4')
  }
)

clockTest(
  'a screen measured again before the screens ran out is still judged on pixels',
  async t => {
    const { page } = await openPage(t)
    const ghost = ghostPage(HIDDEN_LAYERS['clip-path path'])
    await page.goto(
      await servePage(
        t,
        `${ghost}<div class="aos-init" style="opacity:0;height:200px;background:#A855F7">Later</div>`
      )
    )
    const captures = countScreenCaptures(page)
    hangFirstMeasure(t, page, script => captures.count > 0 && script.includes('"settled":true'))
    const { colors, partial } = await createBrand.extract(page, { timeout: 6000 })
    t.true(partial)
    t.is(captures.count, 1)
    t.false(
      colors.palette.some(({ hex }) => hex === '#E6007A'),
      JSON.stringify(colors.palette)
    )
  }
)

test('a screen capture still unanswered when the screens run out of time is not waited for', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  let hungAt
  let enabledAt
  sessionHooks.set(page, session => {
    const send = session.send
    session.send = (method, params = {}) => {
      if (method === 'DOM.enable') enabledAt = Date.now()
      if (method === 'Page.captureScreenshot' && params.clip.scale === SCREEN_CAPTURE_SCALE) {
        hungAt = Date.now()
        return never()
      }
      return send(method, params)
    }
    return session
  })
  const { partial } = await createBrand.extract(page, { timeout: 4000 })
  t.true(partial)
  t.true(enabledAt - hungAt < 2500, String(enabledAt - hungAt))
})

test('a screen measure that fails is not taken for a screen that ran out of time', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(HOVER_PAGE)))
  onRealm(t, page, 'evaluate', (script, evaluate) =>
    script.includes(String(measureScreen)) ? Promise.reject(new Error('boom')) : evaluate()
  )
  await t.throwsAsync(createBrand.extract(page), { message: 'boom' })
})

test('a stylesheet that never answers is left out alone, marked partial, in time', async t => {
  const { page } = await openPage(t)
  const sheets = `<style>@media (min-width: 768px) { .cta { padding: 8px } }</style>
    <style>@media (min-width: 1440px) { .cta { padding: 16px } }</style>`
  await page.goto(await servePage(t, html(`${sheets}${HOVER_PAGE}`)))
  sessionHooks.set(page, session => {
    const send = session.send
    session.send = async (method, params = {}) => {
      const response = await send(method, params)
      const isWide = method === 'CSS.getStyleSheetText' && response.text.includes('1440px')
      return isWide ? never() : response
    }
    return session
  })
  const { layout, components, partial } = await createBrand.extract(page, { timeout: 6000 })
  t.true(partial)
  t.deepEqual(layout.breakpoints, [768])
  t.is(components.button.primary.hover.background, '#4434D4')
})

test('every screen read is a fresh frame of the scrolled position', async t => {
  const bands = ['#EF4444', '#22C55E', '#3B82F6', '#EAB308']
    .map(hex => `<div style="height:800px;background:${hex}"></div>`)
    .join('')
  const { colors } = await extract(
    t,
    await servePage(t, `<!doctype html><body style="margin:0">${bands}</body>`)
  )
  t.deepEqual(colors.palette.map(({ hex }) => hex).sort(), [
    '#22C55E',
    '#3B82F6',
    '#EAB308',
    '#EF4444'
  ])
  t.true(
    colors.palette.every(({ usage }) => usage === 0.25),
    JSON.stringify(colors.palette)
  )
})

const REVEAL_SECTIONS =
  '<section class="panel" style="height:700px;background:#7C3AED"></section><section class="panel" style="height:700px;background:#059669"></section><div style="height:900px"></div>'

const REVEALS = {
  'a class and a CSS transition': `<style>.panel { opacity: 0; transition: opacity 600ms } .panel.in { opacity: 1 }</style>${REVEAL_SECTIONS}
    <script>
      const observer = new IntersectionObserver(entries => entries.forEach(entry => entry.isIntersecting && entry.target.classList.add('in')))
      document.querySelectorAll('.panel').forEach(section => observer.observe(section))
    </script>`,
  'a class that starts a keyframe animation': `<style>.panel { opacity: 0 } .panel.in { animation: rise 600ms forwards } @keyframes rise { to { opacity: 1 } }</style>${REVEAL_SECTIONS}
    <script>
      const observer = new IntersectionObserver(entries => entries.forEach(entry => entry.isIntersecting && entry.target.classList.add('in')))
      document.querySelectorAll('.panel').forEach(section => observer.observe(section))
    </script>`,
  'a transition that starts after a delay': `<style>.panel { opacity: 0; transition: opacity 400ms 1500ms } .panel.in { opacity: 1 }</style>${REVEAL_SECTIONS}
    <script>
      const observer = new IntersectionObserver(entries => entries.forEach(entry => entry.isIntersecting && entry.target.classList.add('in')))
      document.querySelectorAll('.panel').forEach(section => observer.observe(section))
    </script>`,
  'a class that makes them visible': `<style>.panel { visibility: hidden } .panel.in { visibility: visible }</style>${REVEAL_SECTIONS}
    <script>
      const observer = new IntersectionObserver(entries => entries.forEach(entry => entry.isIntersecting && entry.target.classList.add('in')))
      document.querySelectorAll('.panel').forEach(section => observer.observe(section))
    </script>`,
  'a clip-path that wipes them in': `<style>.panel { clip-path: inset(0 0 100% 0); transition: clip-path 400ms } .panel.in { clip-path: inset(0) }</style>${REVEAL_SECTIONS}
    <script>
      const sections = [...document.querySelectorAll('.panel')]
      window.addEventListener('scroll', () => sections.forEach(section => section.getBoundingClientRect().top < window.innerHeight && section.classList.add('in')))
    </script>`,
  'a clip-path a timer wipes in after they scroll into view': `<style>.panel { clip-path: inset(0 0 100% 0); transition: clip-path 400ms } .panel.in { clip-path: inset(0) }</style>${REVEAL_SECTIONS}
    <script>
      const observer = new IntersectionObserver(entries => entries.forEach(({ isIntersecting, target }) => {
        if (isIntersecting) setTimeout(() => target.classList.add('in'), 300)
      }))
      document.querySelectorAll('.panel').forEach(section => observer.observe(section))
    </script>`,
  'a script animating opacity frame by frame': `<style>.panel { opacity: 0 }</style>${REVEAL_SECTIONS}
    <script>
      const observer = new IntersectionObserver(entries => entries.forEach(({ isIntersecting, target }) => {
        if (!isIntersecting) return
        observer.unobserve(target)
        const started = performance.now()
        const step = now => {
          const progress = Math.min(1, (now - started) / 500)
          target.style.opacity = progress
          if (progress < 1) requestAnimationFrame(step)
        }
        requestAnimationFrame(step)
      }))
      document.querySelectorAll('.panel').forEach(section => observer.observe(section))
    </script>`
}

test('sections whose clip-path never opens count for nothing', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      `<!doctype html><body style="margin:0"><div style="height:900px"></div><style>.panel { clip-path: inset(0 0 100% 0) }</style>${REVEAL_SECTIONS}</body>`
    )
  )
  const { colors } = await createBrand.extract(page)
  const hexes = colors.palette.map(({ hex }) => hex)
  t.false(hexes.includes('#7C3AED'), JSON.stringify(colors.palette))
  t.false(hexes.includes('#059669'), JSON.stringify(colors.palette))
})

for (const [name, reveal] of Object.entries(REVEALS)) {
  test(`sections revealed on scroll by ${name} are read once revealed`, async t => {
    const { page } = await openPage(t)
    await page.goto(
      await servePage(
        t,
        `<!doctype html><body style="margin:0"><div style="height:900px"></div>${reveal}</body>`
      )
    )
    const { colors } = await createBrand.extract(page)
    const shares = Object.fromEntries(colors.palette.map(({ hex, usage }) => [hex, usage]))
    t.true(shares['#7C3AED'] > 0.2, JSON.stringify(colors.palette))
    t.true(shares['#059669'] > 0.2, JSON.stringify(colors.palette))
  })
}

test('a section whose paint a script changes every frame casts no vote, so it is never judged hidden', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      html(`<div id="pulse" style="height:400px;background:#0EA5E9"></div>
        <script>
          const pulse = document.getElementById('pulse')
          let frame = 0
          const step = () => { pulse.style.backgroundColor = ++frame % 2 ? '#F97316' : '#0EA5E9'; requestAnimationFrame(step) }
          requestAnimationFrame(step)
        </script>`)
    )
  )
  for (let run = 0; run < 3; run++) {
    const { palette } = (await createBrand.extract(page)).colors
    const pulseShare = palette
      .filter(({ hex }) => hex === '#0EA5E9' || hex === '#F97316')
      .reduce((sum, { usage }) => sum + usage, 0)
    t.true(pulseShare > 0.25, JSON.stringify(palette))
  }
})

const LONG_REVEAL_COLORS = [
  '#E11D48',
  '#2563EB',
  '#16A34A',
  '#D97706',
  '#7C3AED',
  '#0891B2',
  '#DB2777'
]

const longRevealPage = className => `<!doctype html><body style="margin:0;background:#FFFFFF">
  <style>
    .ticker { height: 60px; background: #111111; white-space: nowrap; overflow: hidden }
    .ticker span { display: inline-block; color: #FFFFFF }
    .${className} { height: 100vh; opacity: 0; transition: opacity 600ms } .${className}.in { opacity: 1 }
  </style>
  <div class="ticker"><span id="ticker">NEWS NEWS NEWS NEWS NEWS NEWS</span></div><div style="height:100vh"></div>
  ${LONG_REVEAL_COLORS.map(
    color => `<section class="${className}" style="background:${color}"></section>`
  ).join('')}
  <section class="${className} held" style="background:#A855F7"></section>
  <script>
    let offset = 0
    const ticker = document.getElementById('ticker')
    const step = () => { offset = (offset + 1) % 300; ticker.style.transform = 'translateX(-' + offset + 'px)'; requestAnimationFrame(step) }
    requestAnimationFrame(step)
    const observer = new IntersectionObserver(entries => entries.forEach(entry => entry.isIntersecting && entry.target.classList.add('in')), { threshold: 0.1 })
    document.querySelectorAll('.${className}:not(.held)').forEach(section => observer.observe(section))
  </script></body>`

test('every section revealed down a long page counts the same, whatever its class is called, and one never revealed does not', async t => {
  const palettes = []
  for (const className of ['is-in-view', 'reveal']) {
    const { page } = await openPage(t)
    await page.goto(await servePage(t, longRevealPage(className)))
    const { colors } = await createBrand.extract(page)
    const shares = Object.fromEntries(colors.palette.map(({ hex, usage }) => [hex, usage]))
    for (const color of LONG_REVEAL_COLORS) {
      t.true(shares[color] > 0.08, `${className} ${color} ${JSON.stringify(colors.palette)}`)
    }
    t.false('#A855F7' in shares, JSON.stringify(colors.palette))
    palettes.push(colors.palette.filter(({ hex }) => LONG_REVEAL_COLORS.includes(hex)))
  }
  t.deepEqual(palettes[1], palettes[0])
})

const sectionsRevealedOnScroll =
  sections => `<!doctype html><body style="margin:0;background:#FFFFFF">
  <style>.reveal { height: 100vh; opacity: 0; transition: opacity 600ms } .reveal.in { opacity: 1 }</style>
  <div style="height:100vh"></div>
  ${sections}
  <script>
    const observer = new IntersectionObserver(entries => entries.forEach(entry => entry.isIntersecting && entry.target.classList.add('in')))
    document.querySelectorAll('.reveal').forEach(section => observer.observe(section))
  </script></body>`

test('a section revealed on scroll whose color is covered by a gradient counts no area for that color', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      sectionsRevealedOnScroll(`<section class="reveal" style="background:#16A34A"></section>
      <section class="reveal" style="${GRADIENT_OVER_TINT}"></section>`)
    )
  )
  const { colors } = await createBrand.extract(page)
  t.true(usageOf(colors, '#16A34A') > 0.08, JSON.stringify(colors.palette))
  t.is(usageOf(colors, TINT), 0, JSON.stringify(colors.palette))
})

test('a color behind a box its gradient covers counts no area in a section revealed on scroll', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      sectionsRevealedOnScroll(`<section class="reveal" style="background:#16A34A">
        <div style="height:100%;${GRADIENT_OVER_TINT}"></div>
      </section>`)
    )
  )
  const { colors } = await createBrand.extract(page)
  t.is(usageOf(colors, '#16A34A'), 0, JSON.stringify(colors.palette))
  t.is(usageOf(colors, TINT), 0, JSON.stringify(colors.palette))
})

test('a color behind a faded box its gradient covers keeps its area while that box never shows', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      html(`<div style="position:relative;height:400px;background:#16A34A">
        <div style="position:absolute;inset:0;opacity:0;${GRADIENT_OVER_TINT}"></div>
      </div>`)
    )
  )
  const { colors } = await createBrand.extract(page)
  t.true(usageOf(colors, '#16A34A') > 0.2, JSON.stringify(colors.palette))
  t.is(usageOf(colors, TINT), 0, JSON.stringify(colors.palette))
})

const revealedButtonPage = ({
  className,
  revealed
}) => `<!doctype html><body style="margin:0;background:#FFFFFF;font-family:Helvetica,sans-serif;color:#111111">
  <style>.${className} { opacity: 0; transition: opacity 400ms } .${className}.in { opacity: 1 }</style>
  <p>${LOREM}</p><div style="height:100vh"></div>
  <section class="${className}" style="padding:40px;color:#DB2777">
    <h2 style="font-size:48px">Pink section</h2>
    <p>${LOREM.repeat(6)}</p>
    <a class="button" href="#" style="display:inline-block;padding:12px 24px;background:#DB2777;color:#FFFFFF;border-radius:8px">Start now</a>
  </section>
  <div style="height:100vh"></div>
  <script>
    const observer = new IntersectionObserver(entries => entries.forEach(entry => entry.isIntersecting && ${revealed} && entry.target.classList.add('in')))
    document.querySelectorAll('.${className}').forEach(section => observer.observe(section))
  </script></body>`

for (const className of ['reveal', 'slide-up']) {
  test(`text and controls of a section revealed on scroll count, whatever its class is called (${className})`, async t => {
    const { page } = await openPage(t)
    await page.goto(await servePage(t, revealedButtonPage({ className, revealed: true })))
    const { colors, components, typography } = await createBrand.extract(page)
    t.is(colors.text, '#DB2777')
    t.is(components.button.primary?.background, '#DB2777', JSON.stringify(components.button))
    t.is(typography.scale.h2?.size, 48)
  })

  test(`text and controls of a section never revealed do not count, whatever its class is called (${className})`, async t => {
    const { page } = await openPage(t)
    await page.goto(await servePage(t, revealedButtonPage({ className, revealed: false })))
    const { colors, components, typography } = await createBrand.extract(page)
    t.is(colors.text, '#111111')
    t.not(components.button?.primary?.background, '#DB2777', JSON.stringify(components.button))
    t.not(typography.scale.h2?.size, 48)
  })
}

test('a read of the revealed sections that never answers still returns what the screens showed, marked partial', async t => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, revealedButtonPage({ className: 'reveal', revealed: true })))
  const isolated = page.mainFrame().isolatedRealm()
  const evaluate = isolated.evaluate
  isolated.evaluate = function (...args) {
    if (typeof args[0] === 'string' && args[0].includes('"scope":"revealed"')) {
      return new Promise(() => {})
    }
    return evaluate.apply(this, args)
  }
  t.teardown(() => {
    isolated.evaluate = evaluate
  })
  const { colors, partial } = await createBrand.extract(page)
  t.true(partial)
  t.is(colors.background, '#FFFFFF')
})

test('cards a script reveals one after another after a delay all count', async t => {
  const CARD_COLORS = ['#E11D48', '#2563EB', '#16A34A', '#D97706']
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      `<!doctype html><body style="margin:0;background:#FFFFFF"><div style="height:100vh"></div>
      <div class="grid" style="display:grid;grid-template-columns:repeat(4,1fr);gap:0">
        ${CARD_COLORS.map(
          color =>
            `<div class="card" style="height:400px;opacity:0;transition:opacity 300ms;background:${color}"></div>`
        ).join('')}
      </div><div style="height:100vh"></div>
      <script>
        const observer = new IntersectionObserver(entries => entries.forEach(entry => {
          if (!entry.isIntersecting) return
          observer.unobserve(entry.target)
          entry.target.querySelectorAll('.card').forEach((card, index) => setTimeout(() => { card.style.opacity = 1 }, 150 + index * 120))
        }))
        observer.observe(document.querySelector('.grid'))
      </script></body>`
    )
  )
  const { colors } = await createBrand.extract(page)
  for (const color of CARD_COLORS) {
    t.true(
      colors.palette.some(({ hex }) => hex === color),
      `${color} ${JSON.stringify(colors.palette)}`
    )
  }
})

test('a section hidden with visibility that is never revealed does not count', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      html(
        '<div style="height:100vh"></div><section style="height:100vh;visibility:hidden;background:#DB2777"></section>'
      )
    )
  )
  const { colors } = await createBrand.extract(page)
  t.false(
    colors.palette.some(({ hex }) => hex === '#DB2777'),
    JSON.stringify(colors.palette)
  )
})

test('a section that rises from a low opacity counts at the opacity it reaches', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      `<!doctype html><body style="margin:0;background:#FFFFFF"><div style="height:100vh"></div>
      <style>.panel { opacity: 0.2; transition: opacity 600ms } .panel.in { opacity: 1 }</style>
      <section class="panel" style="height:100vh;background:#7C3AED"></section><div style="height:100vh"></div>
      <script>
        const observer = new IntersectionObserver(entries => entries.forEach(entry => entry.isIntersecting && entry.target.classList.add('in')))
        observer.observe(document.querySelector('.panel'))
      </script></body>`
    )
  )
  const { colors } = await createBrand.extract(page)
  t.true(
    colors.palette.find(({ hex }) => hex === '#7C3AED')?.usage > 0.25,
    JSON.stringify(colors.palette)
  )
})

test('sections past the last screen read count like the ones of their kind the screens revealed', async t => {
  const SECTIONS = 32
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      `<!doctype html><body style="margin:0;background:#FFFFFF;color:#FFFFFF">
      <style>.band { height: 100vh; opacity: 0; transition: opacity 300ms; background: #0F172A } .band.in { opacity: 1 }</style>
      <div style="height:100vh;background:#0F172A"></div>
      ${'<section class="band"><p>Night section</p></section>'.repeat(SECTIONS)}
      <script>
        const observer = new IntersectionObserver(entries => entries.forEach(entry => entry.isIntersecting && entry.target.classList.add('in')))
        document.querySelectorAll('.band').forEach(section => observer.observe(section))
      </script></body>`
    )
  )
  const { colors } = await createBrand.extract(page)
  t.is(colors.background, '#0F172A', JSON.stringify(colors.palette))
})

const observeOnce = (reveal, selector = '.panel') => `<script>
  const observer = new IntersectionObserver(entries => entries.forEach(entry => {
    if (!entry.isIntersecting) return
    observer.unobserve(entry.target)
    ${reveal}
  }))
  document.querySelectorAll('${selector}').forEach(section => observer.observe(section))
</script>`

test('text of a section with no background a script reveals after a delay counts', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      `<!doctype html><body style="margin:0;background:#FFFFFF;color:#111111;font-family:Helvetica,sans-serif"><p>${LOREM}</p><div style="height:100vh"></div>
      <section class="panel" style="opacity:0;transition:opacity 300ms;color:#0B5345"><h2 style="font-size:70px">Late</h2><p>${LOREM.repeat(
        8
      )}</p></section>
      <div style="height:100vh"></div>
      ${observeOnce('setTimeout(() => { entry.target.style.opacity = 1 }, 300)')}</body>`
    )
  )
  const { colors, typography } = await createBrand.extract(page)
  t.is(colors.text, '#0B5345')
  t.is(typography.scale.h2?.size, 70)
})

const textColorWithLateRest = async (t, { shown, late, other }) => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      `<!doctype html><body style="margin:0;background:#FFFFFF;font-family:Helvetica,sans-serif"><h1 style="color:#111111">${LOREM}</h1>
      <p style="color:#5B2C6F">${other}</p><div style="height:100vh"></div>
      <p style="color:#0B5345;font-size:40px">${shown}<span class="panel" style="opacity:0;display:inline-block;transition:opacity 300ms">${late}</span></p>
      <div style="height:100vh"></div>
      ${observeOnce('setTimeout(() => { entry.target.style.opacity = 1 }, 300)')}</body>`
    )
  )
  const { colors } = await createBrand.extract(page)
  return colors.text
}

test('a paragraph shown in part and revealed in part is measured whole', async t => {
  const text = await textColorWithLateRest(t, {
    shown: 'a'.repeat(25),
    late: 'b'.repeat(25),
    other: 'c'.repeat(45)
  })
  t.is(text, '#0B5345')
})

test('the shown part of a paragraph counts once when the rest is revealed', async t => {
  const text = await textColorWithLateRest(t, {
    shown: 'a'.repeat(45),
    late: 'b'.repeat(5),
    other: 'c'.repeat(80)
  })
  t.is(text, '#5B2C6F')
})

test('boxes hidden with visibility down a long page never count, however many screens show them', async t => {
  const tips = Array.from(
    { length: 40 },
    () =>
      '<div style="height:100vh;position:relative"><span style="position:absolute;top:20px;left:20px;width:600px;height:300px;background:#E91E63;visibility:hidden"></span></div>'
  ).join('')
  const { page } = await openPage(t)
  await page.goto(await servePage(t, html(tips)))
  const { colors } = await createBrand.extract(page)
  t.false(
    colors.palette.some(({ hex }) => hex === '#E91E63'),
    JSON.stringify(colors.palette)
  )
})

test('a hidden menu that shares tag and classes with sections past the last screen does not decide them', async t => {
  const SECTIONS = 32
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      `<!doctype html><body style="margin:0;background:#FFFFFF">
      <nav><div class="panel" style="position:absolute;top:0;width:400px;height:300px;opacity:0;background:#FFFFFF"></div></nav>
      ${'<div class="panel" style="height:100vh;opacity:0;transition:opacity 300ms;background:#F1C40F"></div>'.repeat(
        SECTIONS
      )}
      ${observeOnce('entry.target.style.opacity = 1', 'body > .panel')}</body>`
    )
  )
  const { colors } = await createBrand.extract(page)
  t.is(colors.background, '#F1C40F', JSON.stringify(colors.palette))
})

test('text moved off the canvas or filled transparent never sets the text color or the body type', async t => {
  const offCanvas = [
    'text-indent:-99999px;overflow:hidden;white-space:nowrap',
    'position:absolute;left:-9999px;width:1px;overflow:hidden;white-space:nowrap',
    'color:transparent'
  ]
  for (const style of offCanvas) {
    const url = await servePage(
      t,
      html(
        `<p>${LOREM}</p><div style="${style};font:700 40px Georgia;color:#1E3A8A">${'Hidden ink. '.repeat(
          80
        )}</div>`.replace(';color:#1E3A8A', style === 'color:transparent' ? '' : ';color:#1E3A8A')
      )
    )
    const { colors, typography } = await extract(t, url)
    t.is(colors.text, '#111111', style)
    t.not(typography.scale.body?.font, 'Georgia', style)
  }
})

test('text of every section revealed down a page with hundreds of faded sections counts', async t => {
  const SECTIONS = 260
  const sections = Array.from(
    { length: SECTIONS },
    (_, index) =>
      `<section class="panel" style="height:60px;opacity:0;color:${
        index === SECTIONS - 1 ? '#C0392B' : '#111111'
      }"><p>${index === SECTIONS - 1 ? LOREM.repeat(40) : 'Row'}</p></section>`
  ).join('')
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      `<!doctype html><body style="margin:0;background:#FFFFFF">${sections}${observeOnce(
        'entry.target.style.opacity = 1'
      )}</body>`
    )
  )
  const { colors } = await createBrand.extract(page)
  t.is(colors.text, '#C0392B')
})

test('text inside a faded box nested in a revealed section counts once', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      `<!doctype html><body style="margin:0;background:#FFFFFF;color:#111111;font-family:Helvetica,sans-serif"><p>${LOREM.repeat(
        3
      )}</p><div style="height:100vh"></div>
      <section class="panel" style="opacity:0"><div class="panel" style="opacity:0;color:#0B5345"><p>${LOREM.repeat(
        2
      )}</p></div></section>
      <div style="height:100vh"></div>
      ${observeOnce('entry.target.style.opacity = 1')}</body>`
    )
  )
  const { colors } = await createBrand.extract(page)
  t.is(colors.text, '#111111')
})

test('text on carousel slides clipped out of view never sets the text color or the body type', async t => {
  const slides = ['#111111', '#1E3A8A', '#1E3A8A', '#1E3A8A']
    .map(
      (color, index) =>
        `<div style="flex:0 0 600px;color:${color};font:${
          index ? '700 40px Georgia' : '16px Arial'
        }">${(index ? 'Hidden slide copy. ' : 'Shown slide. ').repeat(index ? 40 : 4)}</div>`
    )
    .join('')
  const url = await servePage(
    t,
    html(
      `<div style="width:600px;margin:0 auto;overflow:hidden"><div style="display:flex">${slides}</div></div>`
    )
  )
  const { colors, typography } = await extract(t, url)
  t.is(colors.text, '#111111')
  t.not(typography.scale.body?.font, 'Georgia')
})

test('sections past the last screen count like the revealed ones of their size, whatever classes each carries', async t => {
  const SECTIONS = 32
  const sections = Array.from(
    { length: SECTIONS },
    (_, index) =>
      `<div class="s-${index}"><section class="panel" style="height:100vh;opacity:0;transition:opacity 300ms;background:#F1C40F"></section></div>`
  ).join('')
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      `<!doctype html><body style="margin:0;background:#FFFFFF">${sections}${observeOnce(
        'entry.target.style.opacity = 1'
      )}</body>`
    )
  )
  const { colors } = await createBrand.extract(page)
  t.is(colors.background, '#F1C40F', JSON.stringify(colors.palette))
})

test('a section across the bottom of the first screen that a script reveals after a delay counts', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      `<!doctype html><body style="margin:0;background:#FFFFFF;color:#111111;font-family:Helvetica,sans-serif"><div style="height:600px"></div>
      <section class="panel" style="height:100vh;opacity:0;transition:opacity 200ms;background:#F1C40F"><h2 style="font-size:70px">Late</h2></section>
      <div style="height:100vh"></div>
      <script>
        window.addEventListener('scroll', () => setTimeout(() => { document.querySelector('.panel').style.opacity = 1 }, 300), { once: true })
      </script></body>`
    )
  )
  const { colors, typography } = await createBrand.extract(page)
  t.true(
    colors.palette.some(({ hex }) => hex === '#F1C40F'),
    JSON.stringify(colors.palette)
  )
  t.is(typography.scale.h2?.size, 70)
})

test('faded children of a revealed section that hides again count with it', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      `<!doctype html><body style="margin:0;background:#FFFFFF;color:#111111;font-family:Helvetica,sans-serif"><div style="height:100vh"></div>
      <style>.panel { opacity: 0; transition: opacity 200ms } .panel .part { opacity: 0; transition: opacity 200ms } .panel.in, .panel.in .part { opacity: 1 }</style>
      <section class="panel" style="height:600px;background:#F1C40F"><h2 class="part" style="font-size:70px">Shown</h2></section>
      <div style="height:300vh"></div>
      <script>
        new IntersectionObserver(entries => entries.forEach(entry => entry.target.classList.toggle('in', entry.isIntersecting))).observe(document.querySelector('.panel'))
      </script></body>`
    )
  )
  const { colors, typography } = await createBrand.extract(page)
  t.true(
    colors.palette.some(({ hex }) => hex === '#F1C40F'),
    JSON.stringify(colors.palette)
  )
  t.is(typography.scale.h2?.size, 70)
})

test('waiting for a late reveal stops at the deadline share, so the result arrives in time', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      html(
        '<div style="height:100vh"></div><section style="height:100vh;opacity:0;background:#F1C40F"></section><div style="height:100vh"></div>'
      )
    )
  )
  const { colors } = await createBrand.extract(page, { timeout: 700 })
  t.false(colors.palette.some(({ hex }) => hex === '#F1C40F'))
})

const RED_COPY = `<h2 style="font-size:64px;color:#C0392B">Shown</h2><p style="color:#C0392B">${LOREM.repeat(
  8
)}</p>`

test('text below the first screen counts when the body clips only horizontally and its overflow moves to the viewport', async t => {
  const url = await servePage(
    t,
    `<!doctype html><style>html, body { height: 100% } body { margin: 0; overflow-x: hidden; color: #111111; font: 16px Arial }</style><body><p>Intro</p><div style="height:900px"></div>${RED_COPY}</body>`
  )
  const { colors, typography } = await extract(t, url)
  t.is(colors.text, '#C0392B')
  t.is(typography.scale.h2?.size, 64)
})

test('text positioned outside a clipping box that does not contain it counts', async t => {
  const url = await servePage(
    t,
    html(
      `<p>Intro</p><div style="overflow:hidden;height:40px"><div style="position:absolute;top:200px;left:0;width:900px">${RED_COPY}</div></div>`
    )
  )
  const { colors, typography } = await extract(t, url)
  t.is(colors.text, '#C0392B')
  t.is(typography.scale.h2?.size, 64)
})

test('fixed text inside a clipping box escapes it and counts', async t => {
  const url = await servePage(
    t,
    html(
      `<p>Intro</p><div style="overflow:hidden;height:40px;margin-top:600px"><div style="position:fixed;top:100px;left:0;width:900px">${RED_COPY}</div></div>`
    )
  )
  const { colors } = await extract(t, url)
  t.is(colors.text, '#C0392B')
})

test('hover overlays that never show do not hide the revealed cards they sit on past the last screen', async t => {
  const CARDS = 48
  const cardShare = async overlay => {
    const card = `<div class="panel" style="width:300px;height:300px;margin:40px auto;background:#3355CC;position:relative;opacity:0;transition:opacity 300ms">${overlay}</div>`
    const { page } = await openPage(t)
    await page.goto(
      await servePage(
        t,
        `<!doctype html><body style="margin:0;background:#FFFFFF">${card.repeat(
          CARDS
        )}${observeOnce('entry.target.style.opacity = 1')}</body>`
      )
    )
    const { colors } = await createBrand.extract(page)
    return colors.palette.find(({ hex }) => hex === '#3355CC')?.usage
  }
  t.is(
    await cardShare('<div style="position:absolute;inset:0;background:#000000;opacity:0"></div>'),
    await cardShare('')
  )
})

test('tiles positioned by a script and revealed after a delay count', async t => {
  const tiles = Array.from(
    { length: 6 },
    (_, index) =>
      `<div class="panel" style="position:absolute;left:${20 + (index % 3) * 320}px;top:${
        900 + Math.floor(index / 3) * 420
      }px;width:300px;height:400px;background:#2ECC71;opacity:0"></div>`
  ).join('')
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      `<!doctype html><body style="margin:0;background:#FFFFFF"><div style="position:relative;height:2000px">${tiles}</div>
      <script>
        window.addEventListener('scroll', () => setTimeout(() => document.querySelectorAll('.panel').forEach(tile => { tile.style.opacity = 1 }), 300), { once: true })
      </script></body>`
    )
  )
  const { colors } = await createBrand.extract(page)
  t.is(colors.primary, '#2ECC71', JSON.stringify(colors.palette))
})

test('sections a few pixels narrower past the last screen count like the revealed ones', async t => {
  const SHOWN = 22
  const PAST_CAP = 12
  const band = inset =>
    `<section class="panel" style="height:100vh;margin:0 ${inset}px;opacity:0;transition:opacity 300ms;background:#F1C40F"></section>`
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      `<!doctype html><body style="margin:0;background:#FFFFFF">${band(0).repeat(SHOWN)}${band(
        2
      ).repeat(PAST_CAP)}${observeOnce('entry.target.style.opacity = 1')}</body>`
    )
  )
  const { colors } = await createBrand.extract(page)
  t.true(
    colors.palette.find(({ hex }) => hex === '#F1C40F')?.usage > 0.95,
    JSON.stringify(colors.palette)
  )
})

const slide = (button, copy) =>
  `<div style="flex:0 0 300px;color:${copy}"><p>${LOREM.repeat(
    3
  )}</p><a href="#" style="display:inline-block;padding:12px 24px;background:${button};color:#FFFFFF;border-radius:6px">Start</a></div>`

for (const clipper of ['overflow:hidden', 'contain:paint', 'clip-path:inset(0)']) {
  test(`controls and text on carousel slides clipped by ${clipper} never decide the primary color`, async t => {
    const slides = slide('#2563EB', '#111111') + slide('#E91E63', '#C0392B').repeat(3)
    const url = await servePage(
      t,
      html(`<div style="width:300px;${clipper}"><div style="display:flex">${slides}</div></div>`)
    )
    const { colors, components } = await extract(t, url)
    t.is(colors.primary, '#2563EB')
    t.is(components.button.primary?.background, '#2563EB')
    t.is(colors.text, '#111111')
  })
}

for (const container of [
  'transform:translateZ(0)',
  'translate:0px',
  'rotate:0deg',
  'scale:1',
  'perspective:100px',
  "offset-path:path('M640 20')",
  'backdrop-filter:blur(0)',
  'filter:blur(0)',
  'will-change:transform',
  'contain:layout'
]) {
  test(`fixed text inside a clipping box with ${container} stays clipped`, async t => {
    const url = await servePage(
      t,
      html(
        `<p>${LOREM}</p><div style="overflow:hidden;height:40px;${container}"><div style="position:fixed;top:300px;left:0;width:900px">${RED_COPY}</div></div>`
      )
    )
    const { colors } = await extract(t, url)
    t.is(colors.text, '#111111')
  })
}

test('absolute text whose containing block is a transformed box inside a clipper stays clipped', async t => {
  const url = await servePage(
    t,
    html(
      `<p>${LOREM}</p><div style="overflow:hidden;height:40px"><div style="transform:translateZ(0)"><div style="position:absolute;top:300px;left:0;width:900px">${RED_COPY}</div></div></div>`
    )
  )
  const { colors } = await extract(t, url)
  t.is(colors.text, '#111111')
})

test('absolute text with no positioned ancestor counts when html and body clip only horizontally', async t => {
  const url = await servePage(
    t,
    `<!doctype html><style>html, body { overflow-x: hidden } body { margin: 0; color: #111111; font: 16px Arial }</style><body><p>Intro</p><div style="position:absolute;top:300px;left:0;width:900px">${RED_COPY}</div></body>`
  )
  const { colors } = await extract(t, url)
  t.is(colors.text, '#C0392B')
})

test('two tiles positioned by a script and revealed after a delay count', async t => {
  const tiles = [20, 340]
    .map(
      left =>
        `<div class="panel" style="position:absolute;left:${left}px;top:900px;width:300px;height:400px;background:#2ECC71;opacity:0"></div>`
    )
    .join('')
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      `<!doctype html><body style="margin:0;background:#FFFFFF"><div style="position:relative;height:2000px">${tiles}</div>
      <script>
        window.addEventListener('scroll', () => setTimeout(() => document.querySelectorAll('.panel').forEach(tile => { tile.style.opacity = 1 }), 300), { once: true })
      </script></body>`
    )
  )
  const { colors } = await createBrand.extract(page)
  t.is(colors.primary, '#2ECC71', JSON.stringify(colors.palette))
})

test('only faded floating boxes laid side by side are tiles, not stacked menu panels or a lone box', async t => {
  const box = (left, extra = '') =>
    `<div style="position:absolute;top:1200px;left:${left}px;width:300px;height:300px;background:#2ECC71;opacity:0;${extra}"></div>`
  const tiledFlags = async boxes => {
    const { page } = await openPage(t)
    await page.goto(
      await servePage(t, html(`<div style="position:relative;height:2000px">${boxes}</div>`))
    )
    const raw = await collectRaw(page)
    return raw.layers.filter(({ floating }) => floating).map(({ tiled }) => tiled)
  }
  t.deepEqual(await tiledFlags(box(0) + box(320)), [true, true])
  t.deepEqual(await tiledFlags(box(0) + box(0) + box(0)), [false, false, false])
  t.deepEqual(await tiledFlags(box(0)), [false])
  t.deepEqual(await tiledFlags(box(0) + box(320, 'opacity:1')), [false])
  t.deepEqual(await tiledFlags(box(0) + box(320, 'position:relative')), [false])
})

test('slotted text is counted in the color and font of the slot it renders in', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      html(`<p id="host" style="color:#222222;font-family:serif">${LOREM}</p>
      <script>document.getElementById('host').attachShadow({ mode: 'open' }).innerHTML = '<span style="color:#533AFD;font-family:monospace"><slot></slot></span>'</script>`)
    )
  )
  const raw = await collectRaw(page)
  const texts = raw.texts.map(([hex]) => hex)
  const families = raw.families.map(([family]) => family)
  t.true(texts.includes('#533AFD'), JSON.stringify(raw.texts))
  t.false(texts.includes('#222222'))
  t.true(families.includes('monospace'), JSON.stringify(raw.families))
  t.false(families.includes('serif'))
})

test('a control whose label is slotted is recorded in the font of the slot', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      html(`<div id="host" role="button" style="display:inline-block;padding:12px 24px;background:#533AFD;color:#FFFFFF;font-size:16px;font-weight:400">Get started</div>
      <script>document.getElementById('host').attachShadow({ mode: 'open' }).innerHTML = '<slot style="font-size:20px;font-weight:700"></slot>'</script>`)
    )
  )
  const raw = await collectRaw(page)
  const control = raw.controls.find(({ background }) => background === '#533AFD')
  t.like(control, { size: 20, weight: 700 })
})

test('a display: contents element clips, fades and contains nothing, since it has no box', async t => {
  const { page } = await openPage(t)
  const text = color => `<p style="color:${color}">${LOREM}</p>`
  await page.goto(
    await servePage(
      t,
      html(`<p id="slotted" style="color:#222222">${LOREM}</p>
      <div style="display:contents;overflow:hidden;width:0;height:0">${text('#1C8A1C')}</div>
      <div style="display:contents;opacity:0">${text('#1C1C8A')}</div>
      <div style="display:contents;clip-path:inset(50%)">${text('#8A8A1C')}</div>
      <div style="position:relative;height:200px">
        <div style="overflow:hidden;width:0;height:0">
          <div style="display:contents;position:relative">
            <p style="position:absolute;top:0;left:0;width:600px;margin:0;color:#1C8A8A">${LOREM}</p>
          </div>
        </div>
      </div>
      <script>document.getElementById('slotted').attachShadow({ mode: 'open' }).innerHTML = '<slot style="overflow:hidden;color:#8A1C1C"></slot>'</script>`)
    )
  )
  const raw = await collectRaw(page)
  const texts = raw.texts.map(([hex]) => hex)
  for (const hex of ['#8A1C1C', '#1C8A1C', '#1C1C8A', '#8A8A1C', '#1C8A8A']) {
    t.true(texts.includes(hex), `${hex} in ${JSON.stringify(raw.texts)}`)
  }
})

test('a positioned display: contents wrapper is not positioned out of the boxes clipping it', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      html(`<div style="overflow:hidden;width:100px;height:200px">
        <div style="display:contents;position:fixed;clip-path:inset(50%)">
          <p style="margin:0 0 0 200px;width:400px;color:#9A2B2B">${LOREM}</p>
        </div>
      </div>
      <div style="overflow:hidden;width:0;height:0">
        <div style="display:contents;position:absolute">
          <p style="width:400px;color:#2B9A2B">${LOREM}</p>
        </div>
      </div>`)
    )
  )
  const raw = await collectRaw(page)
  const texts = raw.texts.map(([hex]) => hex)
  t.false(texts.includes('#9A2B2B'), JSON.stringify(raw.texts))
  t.false(texts.includes('#2B9A2B'), JSON.stringify(raw.texts))
})

test('faded floating boxes laid side by side at the top of a shadow tree are tiles', async t => {
  const box = left =>
    `<div style="position:absolute;top:1200px;left:${left}px;width:300px;height:300px;background:#2ECC71;opacity:0"></div>`
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      html(`<div id="host" style="position:relative;height:2000px"><p>light</p></div>
      <script>document.getElementById('host').attachShadow({ mode: 'open' }).innerHTML = '${box(
        0
      )}${box(320)}<slot></slot>'</script>`)
    )
  )
  const raw = await collectRaw(page)
  t.deepEqual(
    raw.layers.filter(({ floating }) => floating).map(({ tiled }) => tiled),
    [true, true]
  )
})

test('controls below the visible part of an inner scroller count, since scrolling it shows them', async t => {
  const buttons =
    '<a href="#" style="display:inline-block;margin:8px;padding:12px 24px;background:#1ED760;color:#000000;border-radius:24px">Play</a>'.repeat(
      6
    )
  const url = await servePage(
    t,
    html(
      `<div style="height:600px;overflow:hidden"><div style="height:600px;overflow-y:auto"><div style="height:1200px"></div>${buttons}</div></div>`
    )
  )
  const { colors } = await extract(t, url)
  t.is(colors.primary, '#1ED760', JSON.stringify(colors.palette))
})

const PINK_BUTTONS =
  '<a href="#" style="display:inline-block;margin:8px;padding:12px 24px;background:#E91E63;color:#FFFFFF;border-radius:6px">Hidden</a>'.repeat(
    6
  )
const BLUE_BUTTON =
  '<a href="#" style="display:inline-block;padding:12px 24px;background:#2563EB;color:#FFFFFF;border-radius:6px">Start</a>'

const hiddenPanels = {
  'a drawer moved off the canvas that scrolls': `<aside style="position:absolute;top:0;right:0;width:400px;height:100vh;transform:translateX(100%);overflow-y:auto">${PINK_BUTTONS}</aside>`,
  'a closed dropdown that scrolls': `<div style="max-height:0;overflow-y:auto">${PINK_BUTTONS}</div>`,
  'a closed full-screen sheet that scrolls': `<div style="position:fixed;inset:0;transform:translateY(100%);overflow-y:auto">${PINK_BUTTONS}</div>`,
  'a closed bottom sheet': `<div style="position:fixed;left:0;right:0;bottom:0;height:300px;transform:translateY(100%)">${PINK_BUTTONS}</div>`,
  'carousel slides that scroll': `<div style="width:300px;overflow:hidden"><div style="display:flex"><div style="flex:0 0 300px"></div>${
    '<div style="flex:0 0 300px;overflow-y:auto">' + PINK_BUTTONS + '</div>'
  }</div></div>`,
  'the off-screen slides of a scroll-snap carousel': `<div style="width:300px;overflow-x:auto;scroll-snap-type:x mandatory;display:flex"><div style="flex:0 0 300px;scroll-snap-align:start"></div><div style="flex:0 0 300px;scroll-snap-align:start">${PINK_BUTTONS}</div></div>`,
  'the rows below the fold of a short scrolling list': `<div style="height:60px;overflow-y:auto"><div style="height:60px"></div>${PINK_BUTTONS}</div>`,
  'content-visibility auto': `<div style="width:300px;height:60px;content-visibility:auto"><div style="height:60px"></div>${PINK_BUTTONS}</div>`
}

for (const [name, panel] of Object.entries(hiddenPanels)) {
  test(`controls in ${name} never decide the primary color`, async t => {
    const url = await servePage(t, html(`<p>${LOREM}</p>${BLUE_BUTTON}${panel}`))
    const { colors } = await extract(t, url)
    t.is(colors.primary, '#2563EB')
  })
}

test('an element counts when most of it shows inside its clipping box, and not when most of it is clipped', async t => {
  const primaryWith = async visible => {
    const url = await servePage(
      t,
      html(
        `<p>${LOREM}</p>${BLUE_BUTTON}${`<div style="width:${visible}px;overflow:hidden;white-space:nowrap"><a href="#" style="display:inline-block;box-sizing:border-box;width:200px;padding:12px 24px;background:#E91E63;color:#FFFFFF">Hidden</a></div>`.repeat(
          3
        )}`
      )
    )
    const { colors } = await extract(t, url)
    return colors.primary
  }
  t.is(await primaryWith(150), '#E91E63')
  t.is(await primaryWith(50), '#2563EB')
})

test('the visible part of text whose box is mostly clipped still counts', async t => {
  const url = await servePage(
    t,
    `<!doctype html><body style="margin:0;color:#111111;font:16px Arial"><p>Intro</p><div style="width:1000px;overflow:hidden"><p style="width:4000px;color:#C0392B;white-space:nowrap">${LOREM.repeat(
      12
    )}</p></div></body>`
  )
  const { colors } = await extract(t, url)
  t.is(colors.text, '#C0392B')
})

for (const [wrapper, open, close] of [
  [
    'clips',
    '<div style="position:fixed;inset:0;overflow:hidden"><div id="content">',
    '</div></div>'
  ],
  ['is sized by', '<div id="content" style="position:fixed;top:0;left:0;width:100%">', '</div>']
]) {
  test(`text a fixed wrapper that ${wrapper} its content scrolls with the page counts below the first screen`, async t => {
    const url = await servePage(
      t,
      html(`${open}${BLUE_BUTTON}<div style="height:900px"></div>${RED_COPY}${close}
      <script>
        const content = document.getElementById('content')
        document.body.style.height = content.offsetHeight + 'px'
        window.addEventListener('scroll', () => { content.style.transform = 'translateY(' + -window.scrollY + 'px)' })
      </script>`)
    )
    const { colors } = await extract(t, url)
    t.is(colors.text, '#C0392B')
  })
}

for (const [where, htmlAttributes, bodyAttributes] of [
  ['html', ' dir="rtl"', ''],
  ['body', '', ' dir="rtl"']
]) {
  test(`a page set right-to-left on ${where} and wider than the viewport is read where it shows`, async t => {
    const url = await servePage(
      t,
      `<!doctype html><html${htmlAttributes}><body${bodyAttributes} style="margin:0;color:#111111;background:#FFFFFF;font:16px Arial"><div style="width:2600px;height:300px;position:relative"><div style="position:absolute;left:0;top:0;width:1200px;height:300px;background:#E91E63"></div></div><p>${LOREM}</p>${BLUE_BUTTON}</body></html>`
    )
    const { colors } = await extract(t, url)
    t.is(colors.primary, '#2563EB')
    t.false(
      colors.palette.some(({ hex }) => hex === '#E91E63'),
      JSON.stringify(colors.palette)
    )
  })
}

test('a vertical right-to-left page wider than the viewport is read where it shows', async t => {
  const url = await servePage(
    t,
    `<!doctype html><html style="writing-mode:vertical-rl"><body style="margin:0;color:#111111;background:#FFFFFF;font:16px Arial"><section style="inline-size:100vh;block-size:100vw">${BLUE_BUTTON}<p>${LOREM}</p></section><section style="inline-size:100vh;background:#FCE4EC;color:#C0392B">${PINK_BUTTONS}<p>${LOREM.repeat(
      4
    )}</p></section></body></html>`
  )
  const { colors } = await extract(t, url)
  t.is(colors.primary, '#2563EB')
  t.is(colors.text, '#111111')
})

test('a closed full-screen fixed menu waiting below the viewport counts for nothing', async t => {
  const url = await servePage(
    t,
    html(
      `${BLUE_BUTTON}<p>${LOREM.repeat(
        6
      )}</p><div style="position:fixed;inset:0;overflow:hidden;pointer-events:none"><nav style="position:absolute;top:100%;left:0;right:0;height:100%;background:#FCE4EC;color:#C0392B">${PINK_BUTTONS}<p>${LOREM.repeat(
        12
      )}</p></nav></div>`
    )
  )
  const { colors } = await extract(t, url)
  t.is(colors.primary, '#2563EB')
  t.is(colors.text, '#111111')
})

test('slides stacked below a full-screen fixed slideshow count for nothing', async t => {
  const url = await servePage(
    t,
    html(
      `<div style="position:fixed;inset:0;overflow:hidden"><section style="height:100vh">${BLUE_BUTTON}<p>${LOREM}</p></section><section style="height:100vh;background:#FCE4EC;color:#C0392B">${PINK_BUTTONS}<p>${LOREM.repeat(
        8
      )}</p></section></div>`
    )
  )
  const { colors } = await extract(t, url)
  t.is(colors.primary, '#2563EB')
  t.is(colors.text, '#111111')
})

test('sections rendered only near the viewport are rendered for the whole extraction, past the screens too', async t => {
  const section = height =>
    `<section style="content-visibility:auto;contain-intrinsic-size:auto ${height}px"><div style="height:2000px"></div></section>`
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      html(`${BLUE_BUTTON}${Array.from(
        { length: 500 },
        (_, index) =>
          `<div style="display:none"><p id="hidden-${index}" style="content-visibility:auto"></p></div>`
      ).join('')}${[900, 901].map(section).join('').repeat(15)}
      <script>
        const last = document.body.lastElementChild.previousElementSibling
        window.lastRendered = false
        ;(function watch () { window.lastRendered ||= last.offsetHeight === 2000; requestAnimationFrame(watch) })()
      </script>`)
    )
  )
  t.false(await page.evaluate(() => window.lastRendered))
  await createBrand.extract(page)
  t.true(await page.evaluate(() => window.lastRendered))
})

test('deferred sections keep their own rule when the page inserts content mid-extraction', async t => {
  const section =
    '<section style="content-visibility:auto;contain-intrinsic-size:auto 500px"><div style="height:700px;background:#FCE4EC;margin:40px 0"></div></section>'
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      html(`${BLUE_BUTTON}<div id="wrap"><div id="bar" style="position:fixed;top:0;left:0;right:0;height:60px;background:#1E3A8A"></div></div>${section.repeat(
        6
      )}
      <script>
        window.barTops = new Set()
        addEventListener('scroll', () => { if (!document.getElementById('promo')) document.body.insertAdjacentHTML('afterbegin', '<div id="promo">promo</div>') })
        ;(function watch () { window.barTops.add(document.getElementById('bar').getBoundingClientRect().top); requestAnimationFrame(watch) })()
      </script>`)
    )
  )
  await createBrand.extract(page)
  t.deepEqual(await page.evaluate(() => [...window.barTops]), [0])
})

test('the style that renders deferred sections is gone once the extraction ends', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(t, html(`<section style="content-visibility:auto">${BLUE_BUTTON}</section>`))
  )
  await createBrand.extract(page)
  t.is(await page.evaluate(() => document.adoptedStyleSheets.length), 0)
})

test('panels laid beside the viewport on a page that scrolls sideways count for nothing', async t => {
  const url = await servePage(
    t,
    html(
      `<div style="display:flex;width:300vw"><section style="width:100vw;height:100vh;flex:none">${BLUE_BUTTON}</section><section style="width:100vw;height:100vh;flex:none;background:#FCE4EC"></section><section style="width:100vw;height:100vh;flex:none;background:#FCE4EC"></section></div>`
    )
  )
  const { colors } = await extract(t, url)
  t.is(colors.background, '#FFFFFF')
})

test('a page read while scrolled sideways is never moved sideways and is left where it was', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(t, html(`<div style="width:300vw;height:300vh">${BLUE_BUTTON}</div>`))
  )
  await page.evaluate(() => {
    window.scrollTo(640, 300)
    window.horizontalPositions = new Set()
    window.addEventListener('scroll', () => window.horizontalPositions.add(window.scrollX))
  })
  await createBrand.extract(page)
  t.deepEqual(await page.evaluate(() => [window.scrollX, window.scrollY]), [640, 300])
  t.deepEqual(await page.evaluate(() => [...window.horizontalPositions]), [640])
})

test('slides off to the side of a tall full-width carousel count for nothing', async t => {
  const url = await servePage(
    t,
    html(
      `<div style="display:flex;overflow-x:auto;height:500px"><div style="flex:0 0 100%">${BLUE_BUTTON}</div><div style="flex:0 0 100%;color:#C0392B">${PINK_BUTTONS}<p>${LOREM.repeat(
        8
      )}</p></div></div>`
    )
  )
  const { colors } = await extract(t, url)
  t.is(colors.primary, '#2563EB')
  t.is(colors.text, '#111111')
})

test('text past the width of html counts in a quirks mode page', async t => {
  const url = await servePage(
    t,
    `<html style="width:600px"><body style="margin:0;color:#111111;font:16px Arial"><p>Intro</p><div style="position:absolute;left:700px;top:100px;width:500px;color:#1E3A8A">${LOREM.repeat(
      6
    )}</div></body></html>`
  )
  const { colors } = await extract(t, url)
  t.is(colors.text, '#1E3A8A')
})

test('a page read while scrolled sideways is judged by what shows there', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      html(
        '<div style="display:flex;width:200vw"><section style="width:100vw;height:300vh;flex:none;background:#FCE4EC"></section><section style="width:100vw;height:300vh;flex:none;background:#E0F2FE"></section></div>'
      )
    )
  )
  await page.evaluate(() => window.scrollTo(window.innerWidth, 0))
  const { colors } = await createBrand.extract(page)
  t.is(colors.background, '#E0F2FE', JSON.stringify(colors.palette))
})

test('a page-tall fixed layer whose content stays put while the page scrolls hides what it clips', async t => {
  const url = await servePage(
    t,
    html(`<main id="main">${BLUE_BUTTON}<p>${LOREM.repeat(
      4
    )}</p></main><div style="position:fixed;inset:0;overflow:hidden;pointer-events:none"><nav id="menu" style="position:absolute;top:100%;left:0;right:0;background:#FCE4EC;color:#C0392B">${PINK_BUTTONS}${`<p>${LOREM}</p>`.repeat(
      40
    )}</nav></div>
    <script>document.getElementById('main').style.minHeight = document.getElementById('menu').offsetHeight + 'px'</script>`)
  )
  const { colors } = await extract(t, url)
  t.is(colors.primary, '#2563EB')
  t.is(colors.text, '#111111')
  t.false(
    colors.palette.some(({ hex }) => hex === '#FCE4EC'),
    JSON.stringify(colors.palette)
  )
})

test('a fixed layer that eases its content after the scroll counts below the first screen', async t => {
  const url = await servePage(
    t,
    html(`<div style="position:fixed;inset:0;overflow:hidden"><div><div id="content">${BLUE_BUTTON}<div style="height:900px"></div>${RED_COPY}</div></div></div>
    <script>
      const content = document.getElementById('content')
      document.body.style.height = content.offsetHeight + 'px'
      let shown = 0
      ;(function ease () {
        shown += (window.scrollY - shown) * 0.15
        content.style.transform = 'translateY(' + -shown + 'px)'
        requestAnimationFrame(ease)
      })()
    </script>`)
  )
  const { colors } = await extract(t, url)
  t.is(colors.text, '#C0392B')
})

test('the background of a fixed box moved out of the viewport counts for nothing', async t => {
  const url = await servePage(
    t,
    html(
      `${BLUE_BUTTON}${`<p>${LOREM}</p>`.repeat(
        120
      )}<div style="position:fixed;bottom:0;left:0;right:0;height:80vh;transform:translateY(100%);background:#111827"></div>`
    )
  )
  const { colors } = await extract(t, url)
  t.false(
    colors.palette.some(({ hex }) => hex === '#111827'),
    JSON.stringify(colors.palette)
  )
})

test('a scroller closed by its clip-path hides what it holds', async t => {
  const url = await servePage(
    t,
    html(
      `${BLUE_BUTTON}<p>${LOREM.repeat(
        4
      )}</p><div style="position:fixed;inset:0;overflow-y:auto;clip-path:circle(1px at 100% 0);background:#FCE4EC;color:#C0392B"><nav>${PINK_BUTTONS}<p>${LOREM.repeat(
        16
      )}</p></nav></div>`
    )
  )
  const { colors } = await extract(t, url)
  t.is(colors.primary, '#2563EB')
  t.is(colors.text, '#111111')
  t.false(
    colors.palette.some(({ hex }) => hex === '#FCE4EC'),
    JSON.stringify(colors.palette)
  )
})

test('the motion probe leaves an easing layer at rest where it found it, and marks it as moving with the page', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      html(`<div id="layer" style="position:fixed;inset:0;overflow:hidden"><div id="content">${`<p>${LOREM}</p>`.repeat(
        60
      )}</div></div>
      <script>
        const content = document.getElementById('content')
        document.body.style.height = content.offsetHeight + 'px'
        window.shown = 0
        let last = performance.now()
        ;(function ease (now = last) {
          window.shown += (window.scrollY - window.shown) * (1 - 0.85 ** ((now - last) / 16.7))
          last = now
          content.style.transform = 'translateY(' + -window.shown + 'px)'
          requestAnimationFrame(ease)
        })()
      </script>`)
    )
  )
  const moving = await page.evaluate(`(async () => {
    await (${findScrollingLayers})({ documentKey: 'probe' })
    return globalThis['probe:scrolling-layers'].has(document.getElementById('layer'))
  })()`)
  t.true(moving)
  t.true(
    await page.evaluate(() => window.shown < 2),
    String(await page.evaluate(() => window.shown))
  )
  t.is(await page.evaluate(() => window.scrollY), 0)
})

test('a box clipped by its parent counts as much as the part of it that shows', async t => {
  const read = async height => {
    const url = await servePage(
      t,
      html(
        `${BLUE_BUTTON}<section style="height:2100px;overflow:hidden"><div style="height:${height}px;background:#0F172A;color:#F8FAFC">${`<p>${LOREM}</p>`.repeat(
          8
        )}</div></section>${`<p>${LOREM}</p>`.repeat(30)}`
      )
    )
    const { colors } = await extract(t, url)
    return colors.palette
  }
  t.deepEqual(await read(6300), await read(2100))
})

test('a page read while scrolled to the bottom finds the layer that moves its content', async t => {
  const smoother =
    html(`<div style="position:fixed;inset:0;overflow:hidden"><div><div id="content">${BLUE_BUTTON}<div style="height:900px"></div>${RED_COPY}<div style="height:900px"></div></div></div></div>
  <script>
    const content = document.getElementById('content')
    document.body.style.height = content.offsetHeight + 'px'
    window.addEventListener('scroll', () => { content.style.transform = 'translateY(' + -window.scrollY + 'px)' })
  </script>`)
  const read = async top => {
    const { page } = await openPage(t)
    await page.goto(await servePage(t, smoother))
    await page.evaluate(scrollTop => window.scrollTo(0, scrollTop), top)
    const { colors } = await createBrand.extract(page)
    return colors
  }
  const atTop = await read(0)
  t.is(atTop.text, '#C0392B')
  t.deepEqual(await read(99999), atTop)
})

test('a class shared with boxes rendered as usual never changes how those boxes paint', async t => {
  const url = await servePage(
    t,
    html(
      `<div class="panel" style="content-visibility:auto"></div><div class="panel" style="width:300px;height:0">${PINK_BUTTONS}</div>${BLUE_BUTTON}`
    )
  )
  const { colors } = await extract(t, url)
  t.is(colors.primary, '#E91E63')
})

test('a box faded up into a clipping section counts as much as the same box shown from the start', async t => {
  const read = async faded => {
    const box = `<section style="overflow:hidden;height:420px"><div class="reveal" style="height:420px;background:#0F172A;color:#F8FAFC">${`<p>${LOREM}</p>`.repeat(
      3
    )}</div></section>`
    const url = await servePage(
      t,
      html(`${
        faded
          ? '<style>.reveal { opacity: 0; transform: translateY(100px); transition: opacity .3s, transform .3s } .reveal.shown { opacity: 1; transform: none }</style>'
          : ''
      }${BLUE_BUTTON}${box.repeat(6)}
      <script>document.querySelectorAll('section').forEach(section => new IntersectionObserver(entries => entries.forEach(entry => { if (entry.isIntersecting) section.firstChild.classList.add('shown') })).observe(section))</script>`)
    )
    const { colors } = await extract(t, url)
    return colors.palette.find(({ hex }) => hex === '#0F172A').usage
  }
  const [faded, shown] = [await read(true), await read(false)]
  t.true(Math.abs(faded - shown) < 0.05, `${faded} against ${shown}`)
})

test('a page that snaps its own scroll is left where it was even when the motion probe scrolls it', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      html(`<nav style="position:fixed;top:0;left:0;width:300px;height:100vh;overflow:hidden;transform:translateX(-100%)"><div style="height:3000px"></div></nav>${'<section style="height:100vh"></section>'.repeat(
        6
      )}
      <script>
        let busy = false
        let last = window.scrollY
        window.addEventListener('scroll', () => {
          const direction = Math.sign(window.scrollY - last)
          if (busy || !direction) return
          const from = window.scrollY
          const to = Math.max(0, Math.min(document.documentElement.scrollHeight - innerHeight, (Math.round(last / innerHeight) + direction) * innerHeight))
          busy = true
          const start = performance.now()
          ;(function step (now) {
            const progress = Math.min(1, (now - start) / 700)
            window.scrollTo(0, from + (to - from) * progress)
            if (progress < 1) return requestAnimationFrame(step)
            busy = false
            last = window.scrollY
          })(start)
        })
      </script>`)
    )
  )
  await createBrand.extract(page)
  t.is(await page.evaluate(() => window.scrollY), 0)
})

const MOVED_COLOR = '#7C3AED'
const MOVED_FILL = '#0EA5E9'

const onScrolledInto = (selector, reveal) => `<script>
  const observer = new IntersectionObserver(entries => entries.forEach(entry => {
    if (!entry.isIntersecting) return
    observer.unobserve(entry.target)
    ;(${reveal})(entry.target)
  }))
  document.querySelectorAll('${selector}').forEach(target => observer.observe(target))
</script>`

const maskedLinesPage = ({
  raised
}) => `<!doctype html><body style="margin:0;background:#FFFFFF;font:16px Helvetica,sans-serif;color:#111111">
  <style>.mask { display: block; overflow: hidden } .line { display: block; transform: translateY(110%); transition: transform 500ms }</style>
  <p>${LOREM}</p><div style="height:100vh"></div>
  <section class="split" style="color:${MOVED_COLOR};padding:40px">
    <h2 style="font:700 64px Georgia,serif;margin:0">${Array.from(
      { length: 4 },
      (_, index) =>
        `<span class="mask"><span class="line">Raised line ${index} of the story</span></span>`
    ).join('')}</h2>
    <p><span class="mask"><span class="line">${LOREM.repeat(3)}</span></span></p>
  </section>
  <div style="height:100vh"></div>
  ${
    raised
      ? onScrolledInto(
        '.split',
        "section => section.querySelectorAll('.line').forEach((line, index) => setTimeout(() => { line.style.transform = 'none' }, index * 80))"
      )
      : ''
  }
</body>`

for (const raised of [true, false]) {
  ;(raised ? clockTest : test)(
    `lines ${
      raised
        ? 'raised out of their masks on scroll count'
        : 'that stay inside their masks paint no text, though their heading keeps its style'
    }`,
    async t => {
      const { page } = await openPage(t)
      await page.goto(await servePage(t, maskedLinesPage({ raised })))
      const { colors, typography } = await extractComplete(t, page)
      t.is(typography.scale.h2?.size, 64, JSON.stringify(typography.scale))
      t.is(colors.text, raised ? MOVED_COLOR : '#111111')
    }
  )
}

const PANEL = `<div style="flex:0 0 100vw;background:${MOVED_FILL};color:${MOVED_COLOR}"><h2 style="font:700 56px Georgia,serif">Next panel</h2><p>${LOREM.repeat(
  8
)}</p>
  <a href="#" style="display:inline-block;padding:12px 24px;background:${MOVED_COLOR};color:#FFFFFF;border-radius:8px">Book a demo</a></div>`

const PLAIN_PANEL = `<div style="flex:0 0 100vw;background:#FFFFFF"><p>${LOREM}</p></div>`

const pinnedPanelsPage =
  panels => `<!doctype html><body style="margin:0;background:#FFFFFF;font:16px Helvetica,sans-serif;color:#111111">
  <p>${LOREM}</p><div style="height:100vh"></div>
  <section class="pinned" style="height:${panels * 100}vh;position:relative">
    <div style="position:sticky;top:0;height:100vh;overflow:hidden">
      <div class="track" style="display:flex;width:${panels * 100}vw;height:100%">
        ${PLAIN_PANEL}${PANEL.repeat(panels - 2)}${PLAIN_PANEL}
      </div>
    </div>
  </section>
  <div style="height:100vh"></div>
  <script>
    const section = document.querySelector('.pinned')
    const track = document.querySelector('.track')
    const move = () => {
      const progress = Math.min(1, Math.max(0, (window.scrollY - section.offsetTop) / (section.offsetHeight - window.innerHeight)))
      track.style.transform = 'translateX(' + (-progress * ${(panels - 1) * 100}) + 'vw)'
    }
    window.addEventListener('scroll', move, { passive: true })
    move()
  </script>
</body>`

for (const panels of [3, 5]) {
  test(`panels a pinned section slides in sideways while the page scrolls count (${panels} panels)`, async t => {
    const { page } = await openPage(t)
    await page.goto(await servePage(t, pinnedPanelsPage(panels)))
    const { colors, components, typography } = await createBrand.extract(page)
    t.true(
      colors.palette.some(({ hex }) => hex === MOVED_FILL),
      JSON.stringify(colors.palette)
    )
    t.is(colors.primary, MOVED_COLOR)
    t.is(components.button.primary?.background, MOVED_COLOR, JSON.stringify(components.button))
    t.is(typography.scale.h2?.size, 56)
  })
}

const grownClipPage = ({
  grown
}) => `<!doctype html><body style="margin:0;background:#FFFFFF;font:16px Helvetica,sans-serif;color:#111111">
  <p>${LOREM}</p><div style="height:100vh"></div>
  <div class="wipe" style="width:0;overflow:hidden;transition:width 500ms">
    <div style="width:100vw;height:70vh;background:${MOVED_FILL};color:${MOVED_COLOR}"><p>${LOREM.repeat(
  10
)}</p></div>
  </div>
  <div style="height:100vh"></div>
  ${grown ? onScrolledInto('.wipe', "wipe => { wipe.style.width = '100%' }") : ''}
</body>`

for (const grown of [true, false]) {
  test(`content ${
    grown
      ? 'uncovered by a clipping box that grows on scroll counts'
      : 'inside a clipping box that never grows does not count'
  }`, async t => {
    const { page } = await openPage(t)
    await page.goto(await servePage(t, grownClipPage({ grown })))
    const { colors } = await createBrand.extract(page)
    t.is(
      colors.palette.some(({ hex }) => hex === MOVED_FILL),
      grown,
      JSON.stringify(colors.palette)
    )
    t.is(colors.text === MOVED_COLOR, grown)
  })
}

test('a drawer moved off the canvas that a scroll never opens does not count', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      html(
        `<div style="height:200vh"></div><aside style="position:absolute;top:0;left:0;width:320px;height:100vh;transform:translateX(-100%);background:${MOVED_FILL};color:${MOVED_COLOR}">${PINK_BUTTONS}<p>${LOREM.repeat(
          8
        )}</p></aside><div style="position:fixed;top:0;right:0;width:320px;height:100vh;transform:translateX(100%);background:${MOVED_FILL};color:${MOVED_COLOR}">${PINK_BUTTONS}<p>${LOREM.repeat(
          8
        )}</p></div>`
      )
    )
  )
  const { colors, components } = await createBrand.extract(page)
  t.false(
    colors.palette.some(({ hex }) => hex === MOVED_FILL),
    JSON.stringify(colors.palette)
  )
  t.is(colors.text, '#111111')
  t.not(components.button?.primary?.background, '#E91E63')
})

test('a header that slides down once the page is scrolled counts', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      html(
        `<header class="bar" style="position:fixed;top:0;left:0;right:0;height:80px;background:#0F766E;transform:translateY(-100%);transition:transform 600ms">
          <a href="#" style="display:inline-block;margin:16px;padding:12px 24px;background:${MOVED_COLOR};color:#FFFFFF;border-radius:8px">Sign up</a></header>
        <div style="height:300vh"></div>
        <script>window.addEventListener('scroll', () => { document.querySelector('.bar').style.transform = window.scrollY > 200 ? 'none' : 'translateY(-100%)' }, { passive: true })</script>`
      )
    )
  )
  const { colors, components } = await createBrand.extract(page)
  t.true(
    colors.palette.some(({ hex }) => hex === '#0F766E'),
    JSON.stringify(colors.palette)
  )
  t.is(components.button.primary?.background, MOVED_COLOR, JSON.stringify(components.button))
})

const ESCAPED_PATHS = {
  'through a collapsed box': inner => `<div style="width:0;overflow:hidden">${inner}</div>`,
  directly: inner => inner,
  'through an empty box': inner => `<div>${inner}</div>`
}

for (const [path, wrap] of Object.entries(ESCAPED_PATHS)) {
  test(`text positioned out of a raised line to a box around it counts once (${path})`, async t => {
    const { page } = await openPage(t)
    await page.goto(
      await servePage(
        t,
        `<!doctype html><body style="margin:0;background:#FFFFFF;font:16px Helvetica,sans-serif;color:#111111">
        <p>${LOREM.repeat(3)}</p><div style="height:100vh"></div>
        <div class="frame" style="position:relative;padding-top:400px">
          <div style="overflow:hidden;height:40px"><div class="line" style="margin-top:60px;height:40px;transition:margin-top 300ms;color:${MOVED_COLOR}">Raised
            ${wrap(
              `<p style="position:absolute;top:0;left:0;margin:0;color:#B91C1C">${LOREM.repeat(
                2
              )}</p>`
            )}
          </div></div>
        </div>
        <div style="height:100vh"></div>
        ${onScrolledInto(
          '.frame',
          "frame => { frame.querySelector('.line').style.marginTop = '0px' }"
        )}
        </body>`
      )
    )
    const { colors } = await createBrand.extract(page)
    t.is(colors.text, '#111111')
  })
}

const staggeredLinesPage = ({
  padded
}) => `<!doctype html><body style="margin:0;background:#FFFFFF;font:16px Helvetica,sans-serif;color:#111111">
  <style>.mask { display: block; overflow: hidden; padding-bottom: ${
    padded ? '0.12em' : '0'
  } } .line { display: block; transform: translateY(${
  padded ? 100 : 110
}%); transition: transform 1000ms cubic-bezier(0.22, 1, 0.36, 1); background: ${MOVED_FILL} }</style>
  <p>${LOREM.repeat(3)}</p><div style="height:100vh"></div>
  <section class="split" style="color:${MOVED_COLOR};padding:40px">
    <h2 style="font:700 28px Georgia,serif;margin:0">${Array.from(
      { length: 8 },
      (_, index) =>
        `<span class="mask"><span class="line">Staggered line ${index} of the story</span></span>`
    ).join('')}</h2>
  </section>
  <div style="height:100vh"></div>
  ${onScrolledInto(
    '.split',
    "section => section.querySelectorAll('.line').forEach((line, index) => setTimeout(() => { line.style.transform = 'none' }, index * 150))"
  )}
</body>`

for (const padded of [false, true]) {
  clockTest(
    `every line of a slow staggered reveal counts, small lines${
      padded ? ' peeking out of padded masks' : ''
    } included`,
    async t => {
      const { page } = await openPage(t)
      await page.goto(await servePage(t, staggeredLinesPage({ padded })))
      const { colors, typography } = await extractComplete(t, page)
      const fill = colors.palette.find(({ hex }) => hex === MOVED_FILL)?.usage ?? 0
      t.true(fill > 0.03, JSON.stringify(colors.palette))
      t.is(typography.scale.h2?.size, 28, JSON.stringify(typography.scale))
    }
  )
}

test('a card that slides in slowly from off the canvas counts', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      `<!doctype html><body style="margin:0;background:#FFFFFF;overflow-x:hidden;font:16px Helvetica,sans-serif;color:#111111">
      <p>${LOREM.repeat(3)}</p><div style="height:100vh"></div>
      <section class="slide"><div class="card" style="margin:40px;height:60vh;background:${MOVED_FILL};color:${MOVED_COLOR};transform:translateX(110vw);transition:transform 700ms ease-out">
        <h3 style="font:700 44px Georgia,serif">Sliding card</h3></div></section>
      <div style="height:100vh"></div>
      ${onScrolledInto(
        '.slide',
        "section => { section.querySelector('.card').style.transform = 'none' }"
      )}
      </body>`
    )
  )
  const { colors, typography } = await createBrand.extract(page)
  t.true(
    colors.palette.some(({ hex }) => hex === MOVED_FILL),
    JSON.stringify(colors.palette)
  )
  t.is(typography.scale.h3?.size, 44)
})

test('text of a line already in view before it is raised counts once', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      `<!doctype html><body style="margin:0;background:#FFFFFF;font:16px Helvetica,sans-serif;color:#111111">
      <p>${LOREM.repeat(3)}</p><div style="height:100vh"></div>
      <section class="reveal" style="padding:40px"><div style="overflow:hidden;height:300px"><div class="line" style="height:300px;transform:translateY(100%);transition:transform 600ms">
        <span style="position:relative;top:-260px;display:block;color:#0A7D5A">${LOREM.repeat(
          2
        )}</span></div></div></section>
      <div style="height:100vh"></div>
      ${onScrolledInto(
        '.reveal',
        "section => { section.querySelector('.line').style.transform = 'none' }"
      )}
      </body>`
    )
  )
  const { colors } = await createBrand.extract(page)
  t.is(colors.text, '#111111')
})

test('text positioned out of a collapsed box into view while its line waits off the canvas counts once', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      `<!doctype html><body style="margin:0;background:#FFFFFF;font:16px Helvetica,sans-serif;color:#111111">
      <p>${LOREM.repeat(3)}</p><div style="height:100vh"></div>
      <section class="reveal" style="position:relative;height:400px">
        <div class="line" style="position:absolute;top:0;left:-3000px;width:600px;height:300px;transition:left 300ms;color:${MOVED_COLOR}">Raised
          <div style="width:0;height:300px;overflow:hidden"><div style="height:300px"><p style="position:absolute;top:0;left:3000px;width:600px;margin:0;color:#B91C1C">${LOREM.repeat(
            2
          )}</p></div></div>
        </div>
      </section>
      <div style="height:100vh"></div>
      ${onScrolledInto(
        '.reveal',
        "section => { section.querySelector('.line').style.left = '0px' }"
      )}
      </body>`
    )
  )
  const { colors } = await createBrand.extract(page)
  t.is(colors.text, '#111111')
})

const SHOWN_IN_HIDDEN = {
  directly: text => `<p style="visibility:visible;margin:0;color:#B91C1C">${text}</p>`,
  'out of a collapsed box': text =>
    `<div style="width:0;height:400px;overflow:hidden"><p style="position:absolute;top:0;left:0;width:600px;visibility:visible;margin:0;color:#B91C1C">${text}</p></div>`
}

for (const [path, shown] of Object.entries(SHOWN_IN_HIDDEN)) {
  test(`text shown inside a section hidden until it is scrolled to counts once (${path})`, async t => {
    const { page } = await openPage(t)
    await page.goto(
      await servePage(
        t,
        `<!doctype html><body style="margin:0;background:#FFFFFF;font:16px Helvetica,sans-serif;color:#111111">
        <p>${LOREM.repeat(3)}</p><div style="height:100vh"></div>
        <section class="reveal" style="position:relative;visibility:hidden;height:400px;background:${MOVED_FILL}">${shown(
          LOREM.repeat(2)
        )}</section>
        <div style="height:100vh"></div>
        ${onScrolledInto('.reveal', "section => { section.style.visibility = 'visible' }")}
        </body>`
      )
    )
    const { colors } = await createBrand.extract(page)
    t.is(colors.text, '#111111')
  })
}

test('text a fixed chat panel has scrolled above the top of the page does not count', async t => {
  const url = await servePage(
    t,
    html(
      `<div id="chat" style="position:fixed;right:20px;bottom:20px;width:320px;height:480px;overflow-y:auto">${`<p style="color:#C0392B">${LOREM}</p>`.repeat(
        40
      )}${'<p>Latest reply.</p>'.repeat(
        20
      )}</div><script>const chat = document.getElementById('chat'); chat.scrollTop = chat.scrollHeight</script>`
    )
  )
  const { colors } = await extract(t, url)
  t.is(colors.text, '#111111')
})

const TWEEN_SCRIPT = `<script>
  const tween = (element, { delay = 0, duration = 800 }) => {
    const startsAt = performance.now() + delay
    const place = progress => { element.style.transform = 'translateY(' + 100 * (1 - progress) + '%)' }
    const frame = now => {
      const progress = Math.min(1, Math.max(0, (now - startsAt) / duration))
      place(1 - Math.pow(1 - progress, 3))
      if (progress < 1) requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  }
</script>`

const risingBandPage = ({
  reveal,
  after = ''
}) => `<!doctype html><body style="margin:0;background:#FFFFFF;font:16px Helvetica,sans-serif;color:#111111">
  ${TWEEN_SCRIPT}
  <p>${LOREM.repeat(3)}</p><div style="height:100vh"></div>
  <section class="reveal"><div style="overflow:hidden"><div class="band" style="height:60vh;background:${MOVED_FILL};transform:translateY(100%);transition:transform 800ms 300ms">
    <a href="#" style="display:inline-block;margin:40px;padding:12px 24px;background:${MOVED_COLOR};color:#FFFFFF;border-radius:8px">Start now</a></div></div></section>
  ${after}
  ${onScrolledInto('.reveal', reveal)}
</body>`

const DELAYED_REVEALS = {
  'a transition delay': "section => { section.querySelector('.band').style.transform = 'none' }",
  'a script tween that waits':
    "section => { const band = section.querySelector('.band'); band.style.transition = 'none'; tween(band, { delay: 500 }) }"
}

for (const [delay, reveal] of Object.entries(DELAYED_REVEALS)) {
  ;(reveal.includes('tween(') ? clockTest : test)(
    `a band that rises after ${delay} at the end of the page counts`,
    async t => {
      const { page } = await openPage(t)
      await page.goto(await servePage(t, risingBandPage({ reveal })))
      const { colors } = await extractComplete(t, page)
      t.true(
        colors.palette.some(({ hex }) => hex === MOVED_FILL),
        JSON.stringify(colors.palette)
      )
    }
  )
}

clockTest('a band a script tween leaves mid-move when the next screen is taken counts', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      risingBandPage({
        reveal:
          "section => { const band = section.querySelector('.band'); band.style.transition = 'none'; tween(band, { duration: 1200 }) }",
        after: `<div style="height:200vh"><p>${LOREM.repeat(4)}</p></div>`
      })
    )
  )
  const { colors } = await extractComplete(t, page)
  t.true(
    colors.palette.some(({ hex }) => hex === MOVED_FILL),
    JSON.stringify(colors.palette)
  )
})

test('a reveal that drops back once it leaves the viewport counts', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      risingBandPage({
        reveal: "section => { section.querySelector('.band').style.transform = 'none' }",
        after: `<div style="height:200vh"><p>${LOREM.repeat(4)}</p></div>
        <script>new IntersectionObserver(([entry]) => { if (!entry.isIntersecting) entry.target.querySelector('.band').style.transform = 'translateY(100%)' }).observe(document.querySelector('.reveal'))</script>`
      })
    )
  )
  const { colors } = await createBrand.extract(page)
  t.true(
    colors.palette.some(({ hex }) => hex === MOVED_FILL),
    JSON.stringify(colors.palette)
  )
})

test('a fixed nav that slides down once the page loads counts', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      html(
        `<nav style="position:fixed;top:0;left:0;right:0;height:72px;background:#1E3A8A;transform:translateY(-100%);transition:transform 800ms 300ms">
          <a href="#" style="display:inline-block;margin:16px;padding:12px 24px;background:#F59E0B;color:#FFFFFF;border-radius:8px">Sign up</a></nav>
        <div style="height:150vh"></div>
        <script>addEventListener('load', () => requestAnimationFrame(() => { document.querySelector('nav').style.transform = 'none' }))</script>`
      )
    )
  )
  const { colors } = await createBrand.extract(page)
  t.true(
    colors.palette.some(({ hex }) => hex === '#1E3A8A'),
    JSON.stringify(colors.palette)
  )
})

const carouselPage =
  script => `<!doctype html><body style="margin:0;background:#FFFFFF;font:16px Helvetica,sans-serif;color:#111111">
  <div class="frame" style="overflow:hidden;height:300px"><div class="track" style="display:flex;height:100%">
    ${['#2563EB', '#C0392B', '#16A34A']
      .map(fill => `<div style="flex:0 0 100%;background:${fill}"></div>`)
      .join('')}</div></div>
  ${`<p>${LOREM.repeat(6)}</p>`.repeat(12)}
  <script>const track = document.querySelector('.track'); const step = () => { track.style.transform = 'translateX(-100%)' }; ${script}</script>
</body>`

const CAROUSEL_STEPS = {
  'it steps to its next slide as it is scrolled into view below the first screen': `const frame = document.querySelector('.frame')
    frame.style.marginTop = '120vh'
    track.style.transition = 'transform 600ms'
    new IntersectionObserver(([entry]) => { if (entry.isIntersecting) step() }).observe(frame)`,
  'its timer moves it once its screen is gone':
    "new IntersectionObserver(([entry]) => { if (!entry.isIntersecting) step() }).observe(document.querySelector('.frame'))",
  'its slides are stepping when its screen is taken': `const slides = [...track.children]
    track.style.position = 'relative'
    slides.forEach((slide, index) => Object.assign(slide.style, { position: 'absolute', inset: '0', transform: 'translateX(' + index * 100 + '%)', transition: 'transform 2s linear' }))
    addEventListener('load', () => requestAnimationFrame(() => slides.forEach((slide, index) => { slide.style.transform = 'translateX(' + (index - 1) * 100 + '%)' })))`
}

for (const [moment, script] of Object.entries(CAROUSEL_STEPS)) {
  test(`a carousel is read as its screen showed it when ${moment}`, async t => {
    const { page } = await openPage(t)
    await page.goto(await servePage(t, carouselPage(script)))
    const { colors } = await createBrand.extract(page)
    const usageOf = hex => colors.palette.find(palette => palette.hex === hex)?.usage ?? 0
    t.true(usageOf('#2563EB') > usageOf('#C0392B'), JSON.stringify(colors.palette))
  })
}

test('a headline whose lines rise after a preloader keeps its heading', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      `<!doctype html><body style="margin:0;background:#FFFFFF;font:16px Helvetica,sans-serif;color:#111111">
      ${TWEEN_SCRIPT}
      <h1 style="font:700 72px Georgia,serif;margin:0">${['Brand design', 'line by line']
        .map(
          line =>
            `<span style="display:block;overflow:hidden"><span class="line" style="display:block;transform:translateY(100%)">${line}</span></span>`
        )
        .join('')}</h1>
      <p>${LOREM.repeat(4)}</p>
      <script>setTimeout(() => document.querySelectorAll('.line').forEach((line, index) => tween(line, { delay: index * 120 })), 2000)</script>
      </body>`
    )
  )
  const { typography } = await createBrand.extract(page)
  t.is(typography.scale.h1?.size, 72, JSON.stringify(typography.scale))
})

const risingHeadingPage = ({
  before = '',
  line
}) => `<!doctype html><body style="margin:0;background:#FFFFFF;font:16px Helvetica,sans-serif;color:#111111">
  ${before}<p>${LOREM.repeat(3)}</p><div style="height:100vh"></div>
  <div class="reveal" style="overflow:hidden"><h2 style="font:700 48px Georgia,serif;margin:0"><span style="display:block;overflow:hidden"><span class="line" style="display:block;transform:translateY(110%);transition:transform 300ms">${line}</span></span></h2></div>
  <div style="height:100vh"></div>
  ${onScrolledInto('.reveal', "frame => { frame.querySelector('.line').style.transform = 'none' }")}
</body>`

const RISING_HEADINGS = {
  'keeps its heading': { line: 'Brand design', size: 48 },
  'leaves the heading read before it': {
    before: '<h2 style="font:700 32px Georgia,serif">Read first</h2>',
    line: 'Brand design',
    size: 32
  },
  'with no text sets no heading': {
    line: '<span style="display:block;height:48px;width:200px;background:#0EA5E9"></span>',
    size: undefined
  }
}

for (const [name, { before, line, size }] of Object.entries(RISING_HEADINGS)) {
  test(`a heading whose only line rises into a frame clipped tight around it ${name}`, async t => {
    const { page } = await openPage(t)
    await page.goto(await servePage(t, risingHeadingPage({ before, line })))
    const { typography } = await createBrand.extract(page)
    t.is(typography.scale.h2?.size, size, JSON.stringify(typography.scale))
  })
}

test('collapsed answers below the last screen of a long page of rising cards do not count', async t => {
  const { page } = await openPage(t)
  const sections = Array.from(
    { length: 22 },
    (_, index) =>
      `<section class="reveal"><div class="mask"><div class="card">Feature ${index}</div></div><p>Feature copy ${index}.</p></section>`
  ).join('')
  const answers = Array.from(
    { length: 4 },
    (_, index) =>
      `<div class="question">Question ${index}?</div><div class="answer"><div class="inner">Collapsed answer ${index}, never opened.</div></div>`
  ).join('')
  await page.goto(
    await servePage(
      t,
      `<!doctype html><style>body{margin:0;font-family:Arial,sans-serif;color:#111111;background:#FFFFFF}section{min-height:100vh;padding:80px 60px;box-sizing:border-box}p{font-size:18px;line-height:1.6;max-width:700px}
      .mask{overflow:hidden}.card{height:220px;background:#1E3A8A;color:#FFFFFF;font-size:22px;padding:24px;box-sizing:border-box;transform:translateY(100%);transition:transform .3s}.in .card{transform:none}
      .faq{padding:40px 60px}.question{font-size:20px;margin:24px 0 8px;font-weight:700}.answer{max-height:0;overflow:hidden}.inner{background:#FEF3C7;color:#78350F;padding:24px;font-size:18px}</style>
      <body>${sections}<div class="faq">${answers}</div>
      <script>const observer = new IntersectionObserver(entries => entries.forEach(entry => { if (entry.isIntersecting) { entry.target.classList.add('in'); observer.unobserve(entry.target) } }), { threshold: 0.1 }); document.querySelectorAll('.reveal').forEach(section => observer.observe(section))</script>
      </body>`
    )
  )
  const { colors } = await createBrand.extract(page)
  t.true(
    colors.palette.some(({ hex }) => hex === '#1E3A8A'),
    JSON.stringify(colors.palette)
  )
  t.false(
    colors.palette.some(({ hex }) => hex === '#FEF3C7'),
    JSON.stringify(colors.palette)
  )
})

const tickerPage = ({
  ticker
}) => `<!doctype html><body style="margin:0;background:#FFFFFF;font:16px Helvetica,sans-serif;color:#111111">
  <p>${LOREM.repeat(3)}</p><div style="height:100vh"></div>
  <div style="overflow:hidden"><div class="track" style="display:flex;width:400vw">
    ${Array.from(
      { length: 8 },
      () => '<div style="flex:0 0 50vw;height:80px;background:#F59E0B"></div>'
    ).join('')}</div></div>
  <div style="height:50vh"></div>
  ${
    ticker
      ? "<script>const track = document.querySelector('.track'); new IntersectionObserver(([entry], observer) => { if (!entry.isIntersecting) return; observer.disconnect(); let x = 0; let last = performance.now(); const frame = now => { x -= (now - last) * 0.5; last = now; track.style.transform = 'translateX(' + (x % 1280) + 'px)'; requestAnimationFrame(frame) }; requestAnimationFrame(frame) }).observe(track)</script>"
      : ''
  }
</body>`

test('a ticker that starts looping once scrolled into view adds no wait', async t => {
  const timeOf = async ticker => {
    const { page } = await openPage(t)
    await page.goto(await servePage(t, tickerPage({ ticker })))
    const startedAt = Date.now()
    await createBrand.extract(page)
    return Date.now() - startedAt
  }
  const still = await timeOf(false)
  const looping = await timeOf(true)
  t.true(looping - still < 1000, `${looping}ms against ${still}ms`)
})

test('a band wiped in by a clip path on scroll counts', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      `<!doctype html><body style="margin:0;background:#FFFFFF;font:16px Helvetica,sans-serif;color:#111111">
      <p>${LOREM.repeat(3)}</p><div style="height:100vh"></div>
      <section class="reveal"><div class="wipe" style="clip-path:inset(0 100% 0 0);transition:clip-path 1s 300ms"><div style="height:40vh;background:${MOVED_FILL}"></div></div></section>
      ${onScrolledInto(
        '.reveal',
        "section => { section.querySelector('.wipe').style.clipPath = 'inset(0)' }"
      )}
      </body>`
    )
  )
  const { colors } = await createBrand.extract(page)
  t.true(
    colors.palette.some(({ hex }) => hex === MOVED_FILL),
    JSON.stringify(colors.palette)
  )
})

test('a color behind a box its gradient covers counts no area in a band wiped in by a clip path', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      `<!doctype html><body style="margin:0;background:#FFFFFF;font:16px Helvetica,sans-serif;color:#111111">
      <p>${LOREM.repeat(3)}</p><div style="height:100vh"></div>
      <section class="reveal"><div class="wipe" style="clip-path:inset(0 100% 0 0);transition:clip-path 1s 300ms"><div style="height:40vh;background:#16A34A"><div style="height:100%;${GRADIENT_OVER_TINT}"></div></div></div></section>
      ${onScrolledInto(
        '.reveal',
        "section => { section.querySelector('.wipe').style.clipPath = 'inset(0)' }"
      )}
      </body>`
    )
  )
  const { colors } = await createBrand.extract(page)
  t.is(usageOf(colors, '#16A34A'), 0, JSON.stringify(colors.palette))
  t.is(usageOf(colors, TINT), 0, JSON.stringify(colors.palette))
})

const growingClipPage =
  height => `<!doctype html><body style="margin:0;background:#FFFFFF;font:16px Helvetica,sans-serif;color:#111111">
  <p>${LOREM.repeat(3)}</p><div style="height:100vh"></div>
  <section class="reveal"><div class="grow" style="overflow:hidden;height:${height}px;transition:height 4s linear"><div style="height:400px;background:${MOVED_FILL}"></div></div></section>
  ${onScrolledInto(
    '.reveal',
    "section => { section.querySelector('.grow').style.height = '400px' }"
  )}
</body>`

test('content a clipping box uncovers as it slowly grows taller on scroll counts where it ends', async t => {
  const atRest = await usageIn(t, growingClipPage(400), MOVED_FILL)
  const grown = await usageIn(t, growingClipPage(20), MOVED_FILL)
  t.true(atRest > 0)
  t.true(grown >= atRest * 0.9, `${grown} against ${atRest} at rest`)
})

test('a popup set to slide in long after the page loads does not count', async t => {
  const { page } = await openPage(t)
  await page.goto(
    await servePage(
      t,
      html(
        `<div class="popup" style="position:fixed;right:20px;bottom:20px;width:360px;height:240px;background:#DB2777;transform:translateY(150%);transition:transform 600ms 30s"></div>
        <div style="height:150vh"></div>
        <script>addEventListener('load', () => requestAnimationFrame(() => { document.querySelector('.popup').style.transform = 'none' }))</script>`
      )
    )
  )
  const { colors } = await createBrand.extract(page)
  t.false(
    colors.palette.some(({ hex }) => hex === '#DB2777'),
    JSON.stringify(colors.palette)
  )
})

const extractionTime = async (t, body) => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, body))
  const startedAt = Date.now()
  await createBrand.extract(page)
  return Date.now() - startedAt
}

const belowTheFold =
  content => `<!doctype html><body style="margin:0;background:#FFFFFF;font:16px Helvetica,sans-serif;color:#111111">
  <p>${LOREM.repeat(
    3
  )}</p><div style="height:100vh"></div>${content}<div style="height:50vh"></div></body>`

const STILL_CONTENT = {
  'a clip that holds thousands of rows': `<div style="overflow:hidden;height:400px">${'<div style="height:40px;background:#E0E7FF;border-bottom:1px solid #FFFFFF"></div>'.repeat(
    3000
  )}</div>`,
  'a carousel whose track holds loop clones': `<div style="overflow:hidden"><div style="display:flex;transform:translate3d(-100%,0,0)">${[
    '#DC2626',
    '#2563EB',
    '#DC2626',
    '#2563EB'
  ]
    .map(fill => `<div style="flex:0 0 100%;height:320px;background:${fill}"></div>`)
    .join('')}</div></div>`,
  'tab panels stacked in one grid cell': `<div style="overflow:hidden;display:grid">${[
    '#FFFFFF',
    '#DC2626',
    '#2563EB'
  ]
    .map(
      (fill, index) =>
        `<div style="grid-area:1/1;height:300px;background:${fill};transform:translateX(${
          index ? 100 : 0
        }%)"><p>${LOREM}</p></div>`
    )
    .join('')}</div>`,
  'captions waiting for hover over grid cards': `<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:20px">${Array.from(
    { length: 6 },
    () =>
      '<div style="overflow:hidden;height:300px;display:grid"><div style="grid-area:1/1;background:#CBD5E1"></div><div style="grid-area:1/1;align-self:end;height:120px;background:#0F172A;transform:translateY(100%)"></div></div>'
  ).join('')}</div>`
}

for (const [name, content] of Object.entries(STILL_CONTENT)) {
  test(`no wait is added for ${name}`, async t => {
    const plain = await extractionTime(t, belowTheFold(''))
    const still = await extractionTime(t, belowTheFold(content))
    t.true(still - plain < 450, `${still}ms against ${plain}ms`)
  })
}

const STYLE_TWEEN_SCRIPT = `<script>
  const tweenStyle = (element, styleAt, { delay = 0, duration = 800, linear = false } = {}) => {
    const startsAt = performance.now() + delay
    const frame = now => {
      const progress = Math.min(1, Math.max(0, (now - startsAt) / duration))
      Object.assign(element.style, styleAt(linear ? progress : 1 - Math.pow(1 - progress, 3)))
      if (progress < 1) requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  }
</script>`

const lastScreenPage = (
  content,
  script = ''
) => `<!doctype html><body style="margin:0;background:#FFFFFF;font:16px Helvetica,sans-serif;color:#111111">
  ${STYLE_TWEEN_SCRIPT}<p>${LOREM.repeat(3)}</p><div style="height:100vh"></div>
  <section class="reveal" style="padding:40px">${content}</section>
  ${script ? onScrolledInto('.reveal', script) : ''}
</body>`

const usageIn = async (t, body, hex) => {
  const { page } = await openPage(t)
  await page.goto(await servePage(t, body))
  const { colors } = await extractComplete(t, page)
  return colors.palette.find(palette => palette.hex === hex)?.usage ?? 0
}

const WIPED = '#2563EB'

const midPageWipePage = `<!doctype html><body style="margin:0;background:#FFFFFF;font:16px Helvetica,sans-serif;color:#111111">
  ${STYLE_TWEEN_SCRIPT}<p>${LOREM.repeat(3)}</p><div style="height:100vh"></div>
  <section class="reveal" style="padding:40px"><div class="band" style="height:300px;background:${WIPED};clip-path:inset(0 100% 0 0)"></div></section>
  <div style="height:200vh"></div>
  ${onScrolledInto(
    '.reveal',
    "section => tweenStyle(section.querySelector('.band'), progress => ({ clipPath: 'inset(0 ' + 100 * (1 - progress) + '% 0 0)' }), { delay: 400, duration: 1000 })"
  )}
</body>`

test('a band a script wipes in through its clip path in the middle of the page counts once the screens have passed it', async t => {
  const usage = await usageIn(t, midPageWipePage, WIPED)
  t.true(usage > 0, String(usage))
})

const delayedWipePage =
  delay => `<!doctype html><body style="margin:0;background:#FFFFFF;font:16px Helvetica,sans-serif;color:#111111">
  <style>.wipe { clip-path: inset(0 100% 0 0) } .wipe.in { animation: open 1s ${delay} forwards } @keyframes open { to { clip-path: inset(0) } }</style>
  <p>${LOREM.repeat(3)}</p><div style="height:100vh"></div>
  <section class="reveal" style="padding:40px"><div class="wipe" style="height:60vh;padding:40px;background:${WIPED}">
    <h2 style="font:700 48px Georgia,serif;margin:0 0 24px;color:#FFFFFF">Wiped in late</h2>
    <a href="#start" style="display:inline-block;padding:12px 24px;text-decoration:none;background:#F59E0B;color:#111111;border-radius:8px">Start now</a>
  </div></section>
  <div style="height:50vh"></div>
  ${onScrolledInto('.reveal', "section => section.querySelector('.wipe').classList.add('in')")}
</body>`

for (const delay of ['0s', '3s']) {
  test(`the heading and controls of a section a CSS animation wipes in ${delay} after it is scrolled to count`, async t => {
    const { page } = await openPage(t)
    await page.goto(await servePage(t, delayedWipePage(delay)))
    const { colors, typography, components } = await createBrand.extract(page)
    t.true(
      colors.palette.some(({ hex }) => hex === WIPED),
      JSON.stringify(colors.palette)
    )
    t.is(typography.scale.h2?.size, 48, JSON.stringify(typography.scale))
    t.true(JSON.stringify(components).includes('#F59E0B'), JSON.stringify(components))
  })
}

const WIPED_CONTENT = {
  directly: `<div style="height:300px;background:${WIPED}"></div>`,
  'under a transparent box': `<div><div style="height:300px;background:${WIPED}"></div></div>`
}

for (const [path, content] of Object.entries(WIPED_CONTENT)) {
  test(`a band inside a transparent box a script wipes in through its clip path once the screens have passed it counts (${path})`, async t => {
    const usage = await usageIn(
      t,
      `<!doctype html><body style="margin:0;background:#FFFFFF;font:16px Helvetica,sans-serif;color:#111111">
      ${STYLE_TWEEN_SCRIPT}<p>${LOREM.repeat(3)}</p><div style="height:100vh"></div>
      <section class="reveal" style="padding:40px"><div class="wipe" style="clip-path:inset(0 100% 0 0)">${content}</div></section>
      <div style="height:200vh"></div>
      ${onScrolledInto(
        '.reveal',
        "section => tweenStyle(section.querySelector('.wipe'), progress => ({ clipPath: 'inset(0 ' + 100 * (1 - progress) + '% 0 0)' }), { delay: 400, duration: 1000 })"
      )}
      </body>`,
      WIPED
    )
    t.true(usage > 0, String(usage))
  })
}

const SCRIPT_REVEALS = {
  'split lines set solid, with glyphs taller than their line box': {
    hex: '#0F766E',
    content: hidden =>
      Array.from(
        { length: 3 },
        () =>
          `<div style="overflow:hidden;font:700 72px/1 Georgia,serif"><div class="line" style="background:#0F766E;color:#FFFFFF;${
            hidden ? 'transform:translateY(100%)' : ''
          }">Gyp display</div></div>`
      ).join(''),
    script:
      "section => section.querySelectorAll('.line').forEach((line, index) => tweenStyle(line, progress => ({ transform: 'translateY(' + 100 * (1 - progress) + '%)' }), { delay: 200 + index * 100 }))"
  },
  'a band a script wipes in through its clip path after a delay': {
    hex: '#2563EB',
    content: hidden =>
      `<div class="band" style="height:50vh;background:#2563EB;${
        hidden ? 'clip-path:inset(0 100% 0 0)' : ''
      }"></div>`,
    script:
      "section => tweenStyle(section.querySelector('.band'), progress => ({ clipPath: 'inset(0 ' + 100 * (1 - progress) + '% 0 0)' }), { delay: 400, duration: 1000 })"
  },
  'cards a script slides in from off the canvas after a delay': {
    hex: '#7C3AED',
    content: hidden =>
      `<div style="overflow:hidden;display:flex;gap:20px">${Array.from(
        { length: 3 },
        () =>
          `<div class="card" style="flex:1;height:240px;background:#7C3AED;${
            hidden ? 'transform:translateX(-120vw)' : ''
          }"></div>`
      ).join('')}</div>`,
    script:
      "section => section.querySelectorAll('.card').forEach((card, index) => tweenStyle(card, progress => ({ transform: 'translateX(' + -120 * (1 - progress) + 'vw)' }), { delay: 400 + index * 200, duration: 900 }))"
  },
  'a panel a script slides in at a linear pace': {
    hex: '#7C3AED',
    content: hidden =>
      `<div style="overflow:hidden"><div class="panel" style="height:240px;background:#7C3AED;${
        hidden ? 'transform:translateX(120vw)' : ''
      }"></div></div>`,
    script:
      "section => tweenStyle(section.querySelector('.panel'), progress => ({ transform: 'translateX(' + 120 * (1 - progress) + 'vw)' }), { delay: 200, duration: 1500, linear: true })"
  },
  'a panel a script eases in under the same clip as a ticker': {
    hex: '#EA580C',
    content: hidden =>
      `<div style="overflow:hidden"><div class="strip" style="position:relative;height:120px">${Array.from(
        { length: 8 },
        (_, index) =>
          `<div class="item" style="position:absolute;top:0;left:0;width:360px;height:120px;background:#4F46E5;transform:translateX(${
            index * 384
          }px)"></div>`
      ).join('')}</div><div class="panel" style="margin-top:20px;height:240px;background:#EA580C;${
        hidden ? 'transform:translateX(120vw)' : ''
      }"></div></div>
      <script>
        const items = [...document.querySelectorAll('.item')]
        const span = 384 * items.length
        const offsets = items.map((_, index) => index * 384)
        let last = performance.now()
        const frame = now => {
          items.forEach((item, index) => {
            offsets[index] -= (now - last) * 0.15
            if (offsets[index] < -384) offsets[index] += span
            item.style.transform = 'translateX(' + offsets[index] + 'px)'
          })
          last = now
          requestAnimationFrame(frame)
        }
        requestAnimationFrame(frame)
      </script>`,
    script:
      "section => tweenStyle(section.querySelector('.panel'), progress => ({ transform: 'translateX(' + 120 * (1 - progress) + 'vw)' }), { delay: 200, duration: 1500 })"
  },
  'lines a script rolls in as the lines before them roll out': {
    hex: '#1D4ED8',
    content: hidden =>
      Array.from(
        { length: 3 },
        () =>
          `<div class="mask" style="overflow:hidden;position:relative;width:max-content;font:700 56px/1.1 Helvetica,sans-serif;color:#FFFFFF"><div class="out" style="padding:0 8px;background:#B91C1C;${
            hidden ? '' : 'transform:translateY(-100%)'
          }">We design products</div><div class="in" style="position:absolute;left:0;top:0;padding:0 8px;background:#1D4ED8;${
            hidden ? 'transform:translateY(100%)' : ''
          }">We design products</div></div>`
      ).join(''),
    script:
      "section => section.querySelectorAll('.mask').forEach((mask, index) => { tweenStyle(mask.querySelector('.out'), progress => ({ transform: 'translateY(' + -100 * progress + '%)' }), { delay: index * 100, duration: 900 }); tweenStyle(mask.querySelector('.in'), progress => ({ transform: 'translateY(' + 100 * (1 - progress) + '%)' }), { delay: index * 100, duration: 900 }) })"
  },
  'a three-per-view carousel a script steps by one slide': {
    hex: '#7C3AED',
    content: hidden =>
      `<div style="overflow:hidden;position:relative;width:880px;height:220px">${[
        '#B91C1C',
        '#0F766E',
        '#B45309',
        '#7C3AED'
      ]
        .map(
          (color, index) =>
            `<div class="slide" style="position:absolute;top:0;left:0;width:280px;height:220px;background:${color};transform:translateX(${
              (index - (hidden ? 0 : 1)) * 300
            }px)"></div>`
        )
        .join('')}</div>`,
    script:
      "section => section.querySelectorAll('.slide').forEach((slide, index) => tweenStyle(slide, progress => ({ transform: 'translateX(' + (index - progress) * 300 + 'px)' }), { duration: 900 }))"
  },
  'sixteen tiles a long CSS stagger raises': {
    hex: '#0D9488',
    content: hidden =>
      `<div style="display:grid;grid-template-columns:repeat(8,1fr);gap:16px">${Array.from(
        { length: 16 },
        (_, index) =>
          `<div style="overflow:hidden"><div class="tile" style="height:120px;background:#0D9488;transition:transform 800ms ${
            index * 200
          }ms;${hidden ? 'transform:translateY(100%)' : ''}"></div></div>`
      ).join('')}</div>`,
    script:
      "section => section.querySelectorAll('.tile').forEach(tile => { tile.style.transform = 'none' })"
  }
}

for (const [name, { hex, content, script }] of Object.entries(SCRIPT_REVEALS)) {
  ;(script.includes('tweenStyle(') ? clockTest : test)(
    `${name} on the last screen count as much as the same content at rest`,
    async t => {
      const atRest = await usageIn(t, lastScreenPage(content(false)), hex)
      const revealed = await usageIn(t, lastScreenPage(content(true), script), hex)
      t.true(atRest > 0)
      t.true(revealed >= atRest * 0.9, `${revealed} against ${atRest} at rest`)
    }
  )
}

const itemTickerPage = ({
  moving,
  speed = 0.04,
  width = 260,
  item = 'background:#F59E0B',
  wrapped = false
}) => `<!doctype html><body style="margin:0;background:#FFFFFF;font:16px Helvetica,sans-serif;color:#111111">
  <p>${LOREM.repeat(3)}</p><div style="height:100vh"></div>
  <div class="ticker" style="overflow:hidden;position:relative;height:40px">${Array.from(
    { length: 8 },
    (_, index) =>
      (wrapped ? '<div class="slot">' : '') +
      `<div class="item" style="position:absolute;left:0;top:0;width:${width}px;height:40px;${item};transform:translateX(${
        index * 400
      }px)">Breaking news ${index}</div>` +
      (wrapped ? '</div>' : '')
  ).join('')}</div><div style="height:100vh"></div>
  ${
    moving
      ? `<script>
    const items = [...document.querySelectorAll('.item')]
    const span = items.length * 400
    let offset = 0
    let last = performance.now()
    const frame = now => {
      offset = (offset + (now - last) * ${speed}) % span
      last = now
      items.forEach((item, index) => { item.style.transform = 'translateX(' + (((index * 400 - offset) % span + span) % span - 400) + 'px)' })
      requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  </script>`
      : ''
  }
</body>`

const LOOP_FOLLOW_BUDGET_MS = 1400

const ITEM_TICKERS = {
  'a crawl': { speed: 0.04 },
  'a brisk pace': { speed: 0.15, width: 360 },
  'a fast pace': { speed: 0.3, width: 360 },
  'a brisk pace, with each item wrapped one level deeper': {
    speed: 0.15,
    width: 360,
    wrapped: true
  },
  'a brisk pace, with text alone for items': {
    speed: 0.15,
    width: 360,
    item: 'font:800 32px Helvetica,sans-serif;color:#4F46E5;white-space:nowrap'
  }
}

for (const [pace, ticker] of Object.entries(ITEM_TICKERS)) {
  test(`a ticker whose items each move and wrap on their own at ${pace} is followed for one second at most`, async t => {
    const still = await extractionTime(t, itemTickerPage({ ...ticker, moving: false }))
    const moving = await extractionTime(t, itemTickerPage({ ...ticker, moving: true }))
    t.true(moving - still < LOOP_FOLLOW_BUDGET_MS, `${moving}ms against ${still}ms`)
  })
}

const servicesPage =
  sliding => `<!doctype html><style>body{margin:0;font-family:Arial,sans-serif;color:#111111;background:#FFFFFF}section{min-height:100vh;padding:80px 60px;box-sizing:border-box}
  .clip{overflow:hidden}.row{display:flex;gap:24px}.card{width:300px;height:260px;background:#7C3AED;color:#FFFFFF;padding:20px;box-sizing:border-box${
    sliding ? ';transform:translateX(-120vw)' : ''
  }}</style>
  <body>${STYLE_TWEEN_SCRIPT}<section><p>${LOREM.repeat(3)}</p></section><section></section>
  <section class="clip reveal"><h2>Our services</h2><div class="row">${[1, 2, 3]
    .map(index => `<div class="card">Card ${index}</div>`)
    .join('')}</div></section>
  ${
    sliding
      ? onScrolledInto(
        '.reveal',
        "section => section.querySelectorAll('.card').forEach((card, index) => tweenStyle(card, progress => ({ transform: 'translateX(' + -120 * (1 - progress) + 'vw)' }), { delay: index * 150, duration: 900 }))"
      )
      : ''
  }
</body>`

clockTest(
  'cards a script slides in one after another are painted where they land, not where they first showed in full',
  async t => {
    const atRest = await usageIn(t, servicesPage(false), '#7C3AED')
    const revealed = await usageIn(t, servicesPage(true), '#7C3AED')
    t.true(atRest > 0)
    t.true(revealed >= atRest * 0.95, `${revealed} against ${atRest} at rest`)
  }
)

const scrubbedLinesPage =
  easing => `<!doctype html><style>body{margin:0;font-family:Arial,sans-serif;color:#111111;background:#FFFFFF}section{min-height:100vh;padding:80px 60px;box-sizing:border-box}
  .mask{overflow:hidden}.line{font-size:64px;line-height:1.1;color:#FFFFFF;background:#0F766E;width:max-content;font-weight:700${
    easing ? ';transform:translateY(100%)' : ''
  }}</style>
  <body><section><p>${LOREM.repeat(3)}</p></section><section></section><section></section>
  <section class="scrubbed">${['one', 'two']
    .map(word => `<div class="mask"><div class="line">Scrubbed heading ${word}</div></div>`)
    .join('')}</section><section></section>
  ${
    easing
      ? `<script>
    const lines = [...document.querySelectorAll('.line')]
    let current = 100
    const target = () => {
      const { top } = document.querySelector('.scrubbed').getBoundingClientRect()
      return 100 * (1 - Math.min(1, Math.max(0, (innerHeight - top) / (innerHeight * 0.8))))
    }
    const frame = () => {
      current += (target() - current) * ${easing}
      lines.forEach(line => { line.style.transform = 'translateY(' + current + '%)' })
      requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  </script>`
      : ''
  }
</body>`

clockTest(
  'lines a script eases in behind the scroll count as much as the same lines at rest',
  async t => {
    const atRest = await usageIn(t, scrubbedLinesPage(0), '#0F766E')
    const eased = await usageIn(t, scrubbedLinesPage(0.1), '#0F766E')
    t.true(atRest > 0)
    t.true(eased >= atRest * 0.9, `${eased} against ${atRest} at rest`)
  }
)
