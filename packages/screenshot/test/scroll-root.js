'use strict'

const { getBrowserContext, runServer } = require('@browserless/test')
const { default: test } = require('ava')

const { prepareFullDocument, scrollFullPageToLoadContent } = require('../src/prepare-full-document')

const TIMEOUT = 30000
const VIEWPORT = { width: 1280, height: 800 }
const DOCUMENT_HEIGHT = 20000
const SHORTER_LIST_HEIGHT = 9000
const TALLER_LIST_HEIGHT = 30000
const SECTION_EVERY_PX = 2000
const SECTIONS = Math.floor((DOCUMENT_HEIGHT - 1) / SECTION_EVERY_PX)
const STRIPES = 'repeating-linear-gradient(0deg,#c84,#c84 40px,#26c 40px,#26c 80px)'

const sections = Array.from(
  { length: SECTIONS },
  (_, index) =>
    `<div class="section" style="position:absolute;top:${
      (index + 1) * SECTION_EVERY_PX
    }px;left:300px;width:600px;height:400px"></div>`
).join('')

const pageWithSidebar = (listHeight, setup = '') => `<!doctype html>
<html>
  <body style="margin:0;position:relative;height:${DOCUMENT_HEIGHT}px;background:${STRIPES}">
    <nav style="position:fixed;top:0;left:0;width:227px;height:100vh;overflow-y:auto">
      <div style="height:${listHeight}px">Thumbnails</div>
    </nav>
    ${sections}
    <script>${setup}</script>
    <script>
      const observer = new IntersectionObserver(entries => {
        for (const { isIntersecting, target } of entries) if (isIntersecting) target.textContent = 'Loaded'
      })
      for (const section of document.querySelectorAll('.section')) observer.observe(section)
    </script>
  </body>
</html>`

const countLoaded = page =>
  page.evaluate(
    () => [...document.querySelectorAll('.section')].filter(node => node.textContent).length
  )

const appShell = bodyMargin => `<!doctype html>
<html>
  <body style="margin:${bodyMargin}px;height:100vh;overflow:hidden">
    <div style="height:300px;overflow-y:auto"><div style="height:700px">Messages</div></div>
  </body>
</html>`

const documentWithScrollbar = `<!doctype html>
<html style="overflow-y:scroll">
  <body style="margin:0;height:${DOCUMENT_HEIGHT}px"></body>
</html>`

const SIDEBAR_SCROLLED_BEFORE_LOAD_PX = 6000

const pageLoadingAfterItsSidebar = pageWithSidebar(
  SHORTER_LIST_HEIGHT,
  `
      const late = [...document.querySelectorAll('.section')]
      document.body.style.height = '0px'
      late.forEach(section => (section.style.display = 'none'))
      const nav = document.querySelector('nav')
      nav.addEventListener('scroll', () => {
        if (nav.scrollTop < ${SIDEBAR_SCROLLED_BEFORE_LOAD_PX}) return
        document.body.style.height = '${DOCUMENT_HEIGHT}px'
        late.forEach(section => (section.style.display = ''))
      })
  `
)

const DOCUMENT_SCROLLED_BEFORE_GROWTH_PX = 6000

const pageWithSidebarOutgrowingIt = pageWithSidebar(
  SHORTER_LIST_HEIGHT,
  `
      const grow = () => {
        if (window.scrollY < ${DOCUMENT_SCROLLED_BEFORE_GROWTH_PX}) return
        window.removeEventListener('scroll', grow)
        const list = document.querySelector('nav div')
        list.style.cssText = 'position:relative;height:${TALLER_LIST_HEIGHT}px'
        const last = document.createElement('div')
        last.style.cssText = 'position:absolute;bottom:0;height:40px;width:100%'
        list.appendChild(last)
        new IntersectionObserver(([{ isIntersecting }]) => {
          if (isIntersecting) window.sawSidebarBottom = true
        }).observe(last)
      }
      window.addEventListener('scroll', grow)
  `
)

const pageWithScrolledSidebar = pageWithSidebar(
  TALLER_LIST_HEIGHT,
  `
      const nav = document.querySelector('nav')
      const middle = document.createElement('div')
      middle.style.cssText = 'position:absolute;top:10000px;height:40px;width:100%'
      nav.firstElementChild.style.position = 'relative'
      nav.firstElementChild.appendChild(middle)
      const first = middle.cloneNode()
      first.style.top = '100px'
      nav.firstElementChild.appendChild(first)
      nav.scrollTop = 20000
      new IntersectionObserver(([{ isIntersecting }]) => {
        if (isIntersecting) window.sawSidebarMiddle = true
      }).observe(middle)
      new IntersectionObserver(([{ isIntersecting }]) => {
        if (isIntersecting) window.sawSidebarTop = true
      }).observe(first)
  `
)

const appShellGrowingASecondScroller = `<!doctype html>
<html>
  <body style="margin:0;height:100vh;overflow:hidden">
    <div id="first" style="height:400px;overflow-y:auto"><div style="height:${SHORTER_LIST_HEIGHT}px"></div></div>
    <script>
      document.getElementById('first').addEventListener('scroll', () => {
        const second = document.createElement('div')
        second.style.cssText = 'height:400px;overflow-y:auto'
        second.innerHTML = '<div style="height:${TALLER_LIST_HEIGHT}px"></div>'
        document.body.appendChild(second)
      }, { once: true })
    </script>
  </body>
</html>`

const appShellReplacingItsScroller = `<!doctype html>
<html>
  <body style="margin:0;height:100vh;overflow:hidden">
    <div id="first" style="height:400px;overflow-y:auto"><div style="height:${SHORTER_LIST_HEIGHT}px"></div></div>
    <script>
      const first = document.getElementById('first')
      first.addEventListener('scroll', () => {
        const second = first.cloneNode()
        second.innerHTML = '<div style="height:${TALLER_LIST_HEIGHT}px"></div>'
        first.replaceWith(second)
      }, { once: true })
    </script>
  </body>
</html>`

const appShellReplacingItsScrollerOnRewind = appShellReplacingItsScroller
  .replace(
    "first.addEventListener('scroll', () => {",
    `first.scrollTop = 3000
      first.addEventListener('scroll', () => {
        if (first.scrollTop !== 0 || !first.isConnected) return`
  )
  .replace('}, { once: true })', '})')

const open = async (t, html) => {
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(html)
  })
  const browserless = await getBrowserContext(t)
  const page = await browserless.page()
  t.teardown(() => page.close())
  await page.setViewport(VIEWPORT)
  await page.goto(url, { waitUntil: 'load' })
  return { browserless, goto: browserless.goto, page, url }
}

for (const lockScrollRoot of [false, true]) {
  test(`a document taller than its sidebar is what scrolls, lockScrollRoot=${lockScrollRoot}`, async t => {
    const { page } = await open(t, pageWithSidebar(SHORTER_LIST_HEIGHT))

    const scroll = await scrollFullPageToLoadContent(page, TIMEOUT, { lockScrollRoot })

    t.false(scroll.hasOverflow)
    t.is(scroll.pageHeight, DOCUMENT_HEIGHT)
    t.is(await countLoaded(page), SECTIONS)
    t.true(scroll.scrolledPx >= DOCUMENT_HEIGHT)
  })
}

test('an inner scroller taller than the document is what scrolls', async t => {
  const { page } = await open(t, pageWithSidebar(TALLER_LIST_HEIGHT))

  const scroll = await scrollFullPageToLoadContent(page, TIMEOUT)

  t.true(scroll.hasOverflow)
  t.is(scroll.pageHeight, TALLER_LIST_HEIGHT)
  t.true(scroll.hydrated)
})

test('beforeScroll and onScrollStep are told the height of the document', async t => {
  const { browserless, url } = await open(t, pageWithSidebar(SHORTER_LIST_HEIGHT))
  const before = new Set()
  const steps = new Set()

  await browserless.screenshot(url, {
    adblock: false,
    beforeScroll: ({ height }) => before.add(height),
    fullPage: true,
    onScrollStep: ({ height }) => steps.add(height),
    timeout: TIMEOUT,
    viewport: VIEWPORT
  })

  t.deepEqual([...before], [DOCUMENT_HEIGHT])
  t.deepEqual([...steps], [DOCUMENT_HEIGHT])
})

test('a document longer than its sidebar keeps its height for the capture', async t => {
  const { goto, page } = await open(t, pageWithSidebar(SHORTER_LIST_HEIGHT))

  const { expanded } = await prepareFullDocument(page, { goto, timeout: TIMEOUT })

  t.false(expanded)
  t.is(await page.evaluate(() => document.scrollingElement.scrollHeight), DOCUMENT_HEIGHT)
})

for (const bodyMargin of [0, 8]) {
  test(`a short scroller is what scrolls in an app shell, body margin ${bodyMargin}px`, async t => {
    const { page } = await open(t, appShell(bodyMargin))

    const scroll = await scrollFullPageToLoadContent(page, TIMEOUT)

    t.true(scroll.hasOverflow)
  })
}

test('a document with its own scrollbar is not taken for an inner scroller', async t => {
  const { page } = await open(t, documentWithScrollbar)

  const scroll = await scrollFullPageToLoadContent(page, TIMEOUT)

  t.false(scroll.hasOverflow)
})

for (const placement of ['position:fixed;top:0', 'position:absolute;top:3000px']) {
  test(`a document that loads after its sidebar at ${placement} takes the scroll back`, async t => {
    const { page } = await open(
      t,
      pageLoadingAfterItsSidebar.replace('position:fixed;top:0', placement)
    )

    const scroll = await scrollFullPageToLoadContent(page, TIMEOUT)

    t.false(scroll.hasOverflow)
    t.is(scroll.pageHeight, DOCUMENT_HEIGHT)
    t.is(await countLoaded(page), SECTIONS)
    t.is(await page.$eval('nav', node => node.scrollTop), 0)
  })
}

test('a locked scroll keeps the sidebar it started on when the document loads late', async t => {
  const { page } = await open(t, pageLoadingAfterItsSidebar)

  const scroll = await scrollFullPageToLoadContent(page, TIMEOUT, { lockScrollRoot: true })

  t.true(scroll.hasOverflow)
  t.is(scroll.pageHeight, SHORTER_LIST_HEIGHT)
})

for (const placement of [
  'position:fixed;top:0',
  'position:absolute;top:0',
  'position:absolute;top:7000px'
]) {
  test(`a sidebar at ${placement} that outgrows the document mid-scroll is scrolled from its top`, async t => {
    const { page } = await open(
      t,
      pageWithSidebarOutgrowingIt.replace('position:fixed;top:0', placement)
    )

    const scroll = await scrollFullPageToLoadContent(page, TIMEOUT)

    t.true(scroll.hydrated)
    t.is(scroll.pageHeight, TALLER_LIST_HEIGHT)
    t.true(await page.evaluate(() => window.sawSidebarBottom === true))
    t.is(await page.evaluate(() => window.scrollY), 0)
  })
}

test('a sidebar the page already scrolled is scrolled from its top', async t => {
  const { page } = await open(t, pageWithScrolledSidebar)

  const seenTopByStep = []

  await scrollFullPageToLoadContent(page, TIMEOUT, {
    onScrollStep: async () => {
      seenTopByStep.push(await page.evaluate(() => window.sawSidebarTop === true))
    }
  })

  t.true(seenTopByStep[0])
  t.true(await page.evaluate(() => window.sawSidebarMiddle === true))
})

test('the scroll stays on the scroller it found while that one still qualifies', async t => {
  const { page } = await open(t, appShellGrowingASecondScroller)

  const scroll = await scrollFullPageToLoadContent(page, TIMEOUT)

  t.is(scroll.pageHeight, SHORTER_LIST_HEIGHT)
})

test('a scroller the page renders again mid-scroll is found again', async t => {
  const { page } = await open(t, appShellReplacingItsScroller)

  const scroll = await scrollFullPageToLoadContent(page, TIMEOUT)

  t.true(scroll.hydrated)
  t.is(scroll.pageHeight, TALLER_LIST_HEIGHT)
})

test('a locked scroll does not lock a scroller replaced before its first step', async t => {
  const { page } = await open(t, appShellReplacingItsScrollerOnRewind)

  const scroll = await scrollFullPageToLoadContent(page, TIMEOUT, { lockScrollRoot: true })

  t.true(scroll.hydrated)
  t.is(scroll.pageHeight, TALLER_LIST_HEIGHT)
})
