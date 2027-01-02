'use strict'

const { getBrowserContext, runServer } = require('@browserless/test')
const { default: test } = require('ava')

const { createCapture } = require('..')
const timeSpan = require('../src/time-span')

const TIMEOUT = 30000
const VIEWPORT = { width: 1280, height: 800 }
const PAGE_HEIGHT = 1400
const PAGES = 20
const PAGES_LOADED_AHEAD = 3
const LATE_MS = 900
const FEW_PAGES = 8
const AFTER_THE_SETTLE_MS = 2000
const AFTER_THE_FIRST_VISITS_MS = 4000
const NEVER_MS = 60000
const ONE_BY_ONE_MS = 700
const SHORT_TIMEOUT = 8000
const SLOW_LOAD_MS = 3000
const SLOW_HOST_MS = 1500
const SLOW_LOAD_PAGES = 14
const POLL_MS = 500
const TIGHT_TIMEOUT = 6000
const TIGHT_LOAD_MS = 3000
const SLOW_IMAGE_MS = 700
const DEAD_IMAGES = 60
const MAX_DEAD_VISITS = 3
const HEADER_HEIGHTS = [300, 900]
const SMALL_IMAGE_PAGES = 6
const CAROUSEL_SLIDES = 60
const SLIDE_HEIGHTS = [300, 900]
const MAX_CAROUSEL_VISITS = 2
const CAROUSELS = 4
const HUNG_LOAD_MS = 3000
const HUNG_TIMEOUT = 6000
const STRIPES = 'repeating-linear-gradient(0deg,#c84,#c84 40px,#26c 40px,#26c 80px)'

const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
)

const HANGING_IMAGE = '<img loading="lazy" src="/PAGE.hanging" width="900" height="1300">'

const VIEWER_IMAGES = {
  'an image with no src until it is seen': {
    image: '<img data-src="/PAGE.png" width="900" height="1300">',
    onArrival: 'images.observe(page.firstChild)'
  },
  'an image hidden until its page is on screen': {
    image: '<div hidden><img data-src="/PAGE.png" width="900" height="1300"></div>',
    onArrival: `new IntersectionObserver(([{ isIntersecting }]) => {
      if (isIntersecting) page.firstChild.hidden = false
    }).observe(page)
    images.observe(page.querySelector('img'))`
  },
  'the top slice of a tall image': {
    image: `<div style="position:relative">
      <img data-src="/PAGE.png" width="900" height="1300" style="position:absolute;clip:rect(0,900px,80px,0)">
    </div>`,
    onArrival: "images.observe(page.querySelector('img'))"
  },
  'a loading="lazy" image': {
    image: '<img loading="lazy" src="/PAGE.png" width="900" height="1300">',
    onArrival: ''
  }
}

const seenImage = VIEWER_IMAGES['an image with no src until it is seen']

const pagesOf = count => `<div class="page" style="height:${PAGE_HEIGHT}px"></div>`.repeat(count)

const hiddenMenu = '<ul><li hidden><img data-src="/never.png"></li></ul>'.repeat(DEAD_IMAGES)

const viewer = (
  { image, onArrival },
  { count = PAGES, isInner = false, menu = '' } = {}
) => `<!doctype html>
<html>
  <body style="margin:0;background:${STRIPES}">
    ${menu}
    ${
      isInner
        ? `<main style="height:100vh;overflow-y:auto">${pagesOf(count)}</main>`
        : pagesOf(count)
    }
    <script>
      const scroller = ${isInner ? "document.querySelector('main')" : 'document.scrollingElement'}
      const pages = [...document.querySelectorAll('.page')]
      const images = new IntersectionObserver(entries => {
        for (const { isIntersecting, target } of entries) {
          if (!isIntersecting) continue
          target.src = target.dataset.src
          images.unobserve(target)
        }
      })
      const load = async index => {
        const page = pages[index]
        if (!page || page.requested) return
        page.requested = true
        page.innerHTML = await (await fetch('/page/' + index)).text()
        ${onArrival}
      }
      const loadAround = () => {
        const current = Math.floor(scroller.scrollTop / ${PAGE_HEIGHT})
        for (let index = current; index <= current + ${PAGES_LOADED_AHEAD}; index++) load(index)
      }
      addEventListener('scroll', loadAround, true)
      loadAround()
    </script>
  </body>
</html>`

const placeholder = '<img data-src="/never.png" width="600" height="400">'

const imagesPage = (image, { sidebar = '' } = {}) => `<!doctype html>
<html>
  <body style="margin:0;background:${STRIPES}">
    <nav style="position:fixed;right:0;width:200px;height:100vh;overflow-y:auto">${sidebar}</nav>
    ${`<div style="height:${VIEWPORT.height}px">${image}</div>`.repeat(DEAD_IMAGES)}
    <script>
      let isBackOnTop = false
      window.visits = new Set()
      addEventListener('scroll', () => {
        if (isBackOnTop && scrollY > 0) window.visits.add(scrollY)
        if (!isBackOnTop && scrollY === 0) isBackOnTop = true
      })
    </script>
  </body>
</html>`

const pageThatOnceScrolled = script => `<!doctype html>
<html>
  <body style="margin:0;height:${VIEWPORT.height * FEW_PAGES}px;background:${STRIPES}">
    <script>addEventListener('scroll', () => { ${script} }, { once: true })</script>
  </body>
</html>`

const deadPlaceholders = imagesPage(placeholder)
const brokenImages = imagesPage('<img loading="lazy" src="/broken.jpg" width="600" height="400">')

const serve = (t, html, { image = '' } = {}, lateMs = () => LATE_MS, { loadMs = 0 } = {}) =>
  runServer(t, ({ req, res }) => {
    if (req.url.endsWith('.png')) {
      res.setHeader('content-type', 'image/png')
      return setTimeout(() => res.end(PIXEL), SLOW_IMAGE_MS)
    }
    if (req.url.startsWith('/page/')) {
      const index = req.url.split('/').pop()
      return setTimeout(() => res.end(image.replace('PAGE', index)), lateMs(Number(index)))
    }
    if (req.url.endsWith('.hanging')) return
    if (req.url.endsWith('.jpg')) return res.writeHead(404).end()
    res.setHeader('content-type', 'text/html')
    setTimeout(() => res.end(html), loadMs)
  })

const prepareAndRead = async (
  t,
  url,
  read,
  { timeout = TIMEOUT, waitUntil = 'load', isPageReady } = {}
) => {
  const browserless = await getBrowserContext(t)
  return browserless.withPage((page, goto) => async () => {
    const duration = timeSpan()
    const { isContentCut } = await createCapture(goto).prepare(page, url, {
      adblock: false,
      fullPage: true,
      timeout,
      viewport: VIEWPORT,
      waitUntil,
      isPageReady
    })
    return { duration: duration(), isContentCut, value: await page.evaluate(read) }
  })()
}

const capture = async (t, url, read) => (await prepareAndRead(t, url, read)).value

const readViewer = () => ({
  loaded: [...document.images].filter(({ complete, naturalWidth }) => complete && naturalWidth > 0)
    .length,
  top: window.scrollY
})

const EVERY_IMAGE = { loaded: PAGES, top: 0 }
const EVERY_IMAGE_OF_FEW_PAGES = { loaded: FEW_PAGES, top: 0 }

for (const [name, viewerImage] of Object.entries(VIEWER_IMAGES)) {
  test(`${name} loads when its content arrives after the scroll passed it`, async t => {
    const url = await serve(t, viewer(viewerImage), viewerImage)

    t.deepEqual(await capture(t, url, readViewer), EVERY_IMAGE)
  })
}

test('an image inside an inner scroller loads when its content arrives after the scroll', async t => {
  const url = await serve(t, viewer(seenImage, { isInner: true }), seenImage)

  t.deepEqual(await capture(t, url, readViewer), EVERY_IMAGE)
})

test('content that arrives once the page looked settled is waited for', async t => {
  const html = viewer(seenImage, { count: FEW_PAGES })
  const url = await serve(t, html, seenImage, () => AFTER_THE_SETTLE_MS)

  t.deepEqual(await capture(t, url, readViewer), EVERY_IMAGE_OF_FEW_PAGES)
})

test('content that arrives while the first images load is not left out', async t => {
  const html = viewer(seenImage, { count: FEW_PAGES })
  const url = await serve(t, html, seenImage, index =>
    index === FEW_PAGES - 1 ? AFTER_THE_FIRST_VISITS_MS : LATE_MS
  )

  t.deepEqual(await capture(t, url, readViewer), EVERY_IMAGE_OF_FEW_PAGES)
})

test('content is waited for while answers keep arriving', async t => {
  const html = viewer(seenImage, { count: FEW_PAGES })
  const url = await serve(t, html, seenImage, index => AFTER_THE_SETTLE_MS + index * ONE_BY_ONE_MS)

  t.deepEqual(await capture(t, url, readViewer), EVERY_IMAGE_OF_FEW_PAGES)
})

test('a request that is never answered does not hold the capture until its timeout', async t => {
  const html = viewer(seenImage, { count: FEW_PAGES })
  const url = await serve(t, html, seenImage, index =>
    index === FEW_PAGES - 1 ? NEVER_MS : LATE_MS
  )
  const duration = timeSpan()

  const { loaded } = await capture(t, url, readViewer)

  t.is(loaded, FEW_PAGES - 1)
  t.true(duration() < TIMEOUT / 2, `${duration()}ms`)
})

test('content asked for by the hydrate scroll is waited for', async t => {
  const html = viewer(seenImage, { count: FEW_PAGES })
  const url = await serve(t, html, seenImage, () => AFTER_THE_SETTLE_MS * 2)
  let checks = 0

  const { value } = await prepareAndRead(t, url, readViewer, {
    waitUntil: 'auto',
    isPageReady: () => checks++ > 0
  })

  t.deepEqual(value, EVERY_IMAGE_OF_FEW_PAGES)
})

for (const waitUntil of ['auto', 'load']) {
  test(`a slow load counts in the time late content is waited for, waitUntil ${waitUntil}`, async t => {
    const html = viewer(seenImage, { count: SLOW_LOAD_PAGES })
    const oneByOne = index => Math.max(1, index - PAGES_LOADED_AHEAD) * ONE_BY_ONE_MS
    const url = await serve(t, html, seenImage, oneByOne, { loadMs: SLOW_LOAD_MS })

    const { duration, isContentCut, value } = await prepareAndRead(t, url, readViewer, {
      timeout: SHORT_TIMEOUT,
      waitUntil
    })

    t.true(value.loaded < SLOW_LOAD_PAGES, 'content was still arriving')
    t.true(isContentCut)
    t.true(duration < SHORT_TIMEOUT + SLOW_HOST_MS, `${duration}ms`)
  })

  test(`content that all loads is not reported as cut, waitUntil ${waitUntil}`, async t => {
    const url = await serve(t, viewer(seenImage), seenImage)

    const { isContentCut, value } = await prepareAndRead(t, url, readViewer, { waitUntil })

    t.deepEqual(value, EVERY_IMAGE)
    t.false(isContentCut)
  })
}

test('a request that is never answered is not content still arriving', async t => {
  const url = await serve(t, pageThatOnceScrolled("fetch('/never.hanging')"), {}, undefined, {
    loadMs: TIGHT_LOAD_MS
  })

  const { isContentCut } = await prepareAndRead(t, url, () => undefined, { timeout: TIGHT_TIMEOUT })

  t.false(isContentCut)
})

test('a page that polls does not hold the capture', async t => {
  const poll = `fetch('/never.hanging')
    setInterval(() => fetch('/page/0'), ${POLL_MS})`
  const url = await serve(t, pageThatOnceScrolled(poll), {}, () => POLL_MS)
  const duration = timeSpan()

  const { isContentCut } = await prepareAndRead(t, url, () => undefined)

  t.false(isContentCut)
  t.true(duration() < TIMEOUT / 2, `${duration()}ms`)
})

test('images that answer 404 are not visited again', async t => {
  const url = await serve(t, brokenImages)

  t.is(await capture(t, url, () => window.visits.size), 0)
})

test('a loading="lazy" image that is never answered does not hold the capture', async t => {
  const html = viewer({ image: HANGING_IMAGE, onArrival: '' }, { count: FEW_PAGES })
  const url = await serve(t, html, { image: HANGING_IMAGE })
  const duration = timeSpan()

  await capture(t, url, () => undefined)

  t.true(duration() < TIMEOUT / 2, `${duration()}ms`)
})

test('hidden loading="lazy" images are not visited', async t => {
  const url = await serve(t, imagesPage('<img hidden loading="lazy" src="/hidden.png">'))

  t.is(await capture(t, url, () => window.visits.size), 0)
})

test('images inside another scroller are not visited', async t => {
  const url = await serve(t, imagesPage('', { sidebar: placeholder.repeat(DEAD_IMAGES) }))

  t.is(await capture(t, url, () => window.visits.size), 0)
})

test('hidden placeholders of a menu do not keep the images below from loading', async t => {
  const url = await serve(t, viewer(seenImage, { menu: hiddenMenu }), seenImage)

  t.deepEqual(await capture(t, url, readViewer), EVERY_IMAGE)
})

test('placeholders that never load are given up after a few visits', async t => {
  const url = await serve(t, deadPlaceholders)

  const visits = await capture(t, url, () => window.visits.size)

  t.true(visits <= MAX_DEAD_VISITS, `${visits} visits`)
})

const smallImage = {
  image: '<img data-src="/PAGE.png" width="600" height="150" style="display:block">',
  onArrival: seenImage.onArrival
}

for (const height of HEADER_HEIGHTS) {
  test(`small images of an inner scroller under a ${height}px header all load`, async t => {
    const html = viewer(smallImage, { count: SMALL_IMAGE_PAGES, isInner: true }).replace(
      '<main style="height:100vh;',
      `<header style="height:${height}px"></header><main style="height:600px;`
    )
    const url = await serve(t, html, smallImage)

    t.deepEqual(await capture(t, url, readViewer), { loaded: SMALL_IMAGE_PAGES, top: 0 })
  })
}

test('an inner scroller is left where its scroll was after its images are visited', async t => {
  const html = viewer(seenImage, { count: FEW_PAGES, isInner: true }).replace(
    '</main>',
    `</main><script>
      addEventListener('scroll', () => {
        window.lastTop = document.querySelector('main').scrollTop
      }, true)
      let isTall = false
      document.addEventListener('load', () => {
        const loaded = [...document.images].filter(({ naturalWidth }) => naturalWidth > 0)
        if (loaded.length < ${FEW_PAGES} || isTall) return
        isTall = true
        document.body.insertAdjacentHTML('beforeend', '<div style="height:90000px"></div>')
      }, true)
    </script>`
  )
  const url = await serve(t, html, seenImage)

  const { loaded, lastTop } = await capture(t, url, () => ({
    loaded: [...document.images].filter(({ naturalWidth }) => naturalWidth > 0).length,
    lastTop: window.lastTop
  }))

  t.is(loaded, FEW_PAGES)
  t.is(lastTop, 0)
})

const carousel = height =>
  imagesPage(
    `<div style="display:flex;overflow-x:auto;width:600px">${Array.from(
      { length: CAROUSEL_SLIDES },
      (_, index) =>
        `<img loading="lazy" src="/slide-${index}.png" style="min-width:600px;height:${height}px">`
    ).join('')}</div>`
  ).replace(/(<div style="height:800px">.*?<\/div><\/div>)+/s, '$1')

for (const height of SLIDE_HEIGHTS) {
  test(`slides of ${height}px a scroll cannot bring on screen are not visited one by one`, async t => {
    const url = await serve(t, carousel(height))

    const visits = await capture(t, url, () => window.visits.size)

    t.true(visits <= MAX_CAROUSEL_VISITS, `${visits} visits`)
  })
}

const PLACEHOLDER_SOURCES = {
  'an empty srcset':
    '<img loading="lazy" srcset="" data-src="/PAGE.png" width="900" height="1300">',
  'a picture with no source yet': `<picture><source data-srcset="/PAGE.png">
    <img loading="lazy" data-src="/PAGE.png" width="900" height="1300"></picture>`
}

for (const [name, image] of Object.entries(PLACEHOLDER_SOURCES)) {
  test(`a lazy placeholder with ${name} loads once it is seen`, async t => {
    const placeholderImage = { image, onArrival: "images.observe(page.querySelector('img'))" }
    const html = viewer(placeholderImage, { count: FEW_PAGES })
    const url = await serve(t, html, placeholderImage, () => AFTER_THE_SETTLE_MS)

    t.deepEqual(await capture(t, url, readViewer), EVERY_IMAGE_OF_FEW_PAGES)
  })
}

test('small images of a scroller with a thick top border all load', async t => {
  const html = viewer(smallImage, { count: SMALL_IMAGE_PAGES, isInner: true }).replace(
    '<main style="height:100vh;',
    '<main style="border-top:300px solid;height:400px;'
  )
  const url = await serve(t, html, smallImage)

  t.deepEqual(await capture(t, url, readViewer), { loaded: SMALL_IMAGE_PAGES, top: 0 })
})

const HIDDEN_LAZY_SOURCES = {
  'only a srcset': '<img hidden loading="lazy" srcset="/hidden.png 1x">',
  'a picture source':
    '<picture><source srcset="/hidden.png 1x"><img hidden loading="lazy"></picture>'
}

for (const [name, image] of Object.entries(HIDDEN_LAZY_SOURCES)) {
  test(`hidden loading="lazy" images with ${name} are not visited`, async t => {
    const url = await serve(t, imagesPage(image))

    t.is(await capture(t, url, () => window.visits.size), 0)
  })
}

test('images that loaded from a srcset are not visited', async t => {
  const url = await serve(t, imagesPage('<img srcset="/loaded.png 1x" width="600" height="400">'))

  t.is(await capture(t, url, () => window.visits.size), 0)
})

const lowerEndImage = {
  image: `<div style="position:relative;height:1300px">
    <img data-src="/PAGE.png" width="900" height="1300"><i style="position:absolute;bottom:0"></i>
  </div>`,
  onArrival: `new IntersectionObserver(([{ isIntersecting }]) => {
    if (isIntersecting) page.querySelector('img').src = page.querySelector('img').dataset.src
  }).observe(page.querySelector('i'))`
}

test('a tall image that loads once its lower end is seen loads', async t => {
  const html = viewer(lowerEndImage, { count: FEW_PAGES })
  const url = await serve(t, html, lowerEndImage, () => AFTER_THE_SETTLE_MS)

  t.deepEqual(await capture(t, url, readViewer), EVERY_IMAGE_OF_FEW_PAGES)
})

const carousels = Array.from(
  { length: CAROUSELS },
  () => `<div style="display:flex;overflow-x:auto;width:600px;margin-bottom:${PAGE_HEIGHT}px">
    <div style="min-width:600px"></div><img data-src="/never.png" style="min-width:600px;height:300px">
  </div>`
).join('')

test('carousels above do not keep the images below from loading', async t => {
  const html = viewer(seenImage, { count: FEW_PAGES, menu: carousels })
  const url = await serve(t, html, seenImage, () => AFTER_THE_SETTLE_MS)

  const readLoaded = () =>
    [...document.images].filter(({ naturalWidth }) => naturalWidth > 0).length

  t.is(await capture(t, url, readLoaded), FEW_PAGES)
})

const EMPTY_SOURCES = {
  'an empty src': '<img src="" data-src="/PAGE.png" width="900" height="1300">',
  'an empty src and loading="lazy"':
    '<img loading="lazy" src="" data-src="/PAGE.png" width="900" height="1300">'
}

for (const [name, image] of Object.entries(EMPTY_SOURCES)) {
  test(`an image with ${name} until it is seen loads`, async t => {
    const emptySource = { image, onArrival: seenImage.onArrival }
    const html = viewer(emptySource, { count: FEW_PAGES })
    const url = await serve(t, html, emptySource, () => AFTER_THE_SETTLE_MS)

    t.deepEqual(await capture(t, url, readViewer), EVERY_IMAGE_OF_FEW_PAGES)
  })
}

test('images inside a box that could scroll and does not overflow load', async t => {
  const html = viewer(seenImage, { count: FEW_PAGES }).replaceAll(
    'class="page" style="',
    'class="page" style="overflow-y:auto;'
  )
  const url = await serve(t, html, seenImage, () => AFTER_THE_SETTLE_MS)

  t.deepEqual(await capture(t, url, readViewer), EVERY_IMAGE_OF_FEW_PAGES)
})

test('a tall image in a short inner scroller loads once its lower end is seen', async t => {
  const html = viewer(lowerEndImage, { count: FEW_PAGES, isInner: true }).replace(
    '<main style="height:100vh;',
    '<main style="height:300px;'
  )
  const url = await serve(t, html, lowerEndImage, () => AFTER_THE_SETTLE_MS)

  t.deepEqual(await capture(t, url, readViewer), EVERY_IMAGE_OF_FEW_PAGES)
})

test('an image that is never answered when the time ends is not content still arriving', async t => {
  const html = `<!doctype html><body style="margin:0"><div style="height:8000px"></div>
    <img loading="lazy" src="/never.hanging" width="600" height="300">`
  const url = await serve(t, html, {}, undefined, { loadMs: HUNG_LOAD_MS })

  const { isContentCut } = await prepareAndRead(t, url, () => undefined, { timeout: HUNG_TIMEOUT })

  t.false(isContentCut)
})

const LISTENED = ['requestfinished', 'requestfailed']

const LEAVES_NO_LISTENER = {
  'a ready capture, waitUntil load': { waitUntil: 'load' },
  'a ready capture, waitUntil auto': { waitUntil: 'auto' },
  'a capture never ready after its hydrate scroll': {
    waitUntil: 'auto',
    timeout: SHORT_TIMEOUT,
    isPageReady: () => false
  }
}

for (const [name, opts] of Object.entries(LEAVES_NO_LISTENER)) {
  test(`${name} stops listening to the requests of the page`, async t => {
    const url = await serve(t, pageThatOnceScrolled(''))
    const browserless = await getBrowserContext(t)

    await browserless.withPage((page, goto) => async () => {
      const counts = () => LISTENED.map(event => page.listenerCount(event))
      const prepare = fullPage =>
        createCapture(goto).prepare(page, url, {
          adblock: false,
          fullPage,
          timeout: TIMEOUT,
          viewport: VIEWPORT,
          ...opts
        })

      await prepare(false)
      const before = counts()
      await prepare(true)

      t.deepEqual(counts(), before)
    })()
  })
}

for (const waitUntil of ['auto', 'load']) {
  test(`a capture of the viewport reports no content cut, waitUntil ${waitUntil}`, async t => {
    const url = await serve(t, pageThatOnceScrolled(''))
    const browserless = await getBrowserContext(t)

    const { isContentCut } = await browserless.withPage(
      (page, goto) => () =>
        createCapture(goto).prepare(page, url, { adblock: false, timeout: TIMEOUT, waitUntil })
    )()

    t.is(isContentCut, false)
  })
}
