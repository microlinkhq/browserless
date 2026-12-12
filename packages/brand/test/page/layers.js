'use strict'

const { default: test } = require('ava')

const { findScrollingLayers } = require('../../src/page/scrolling-layers')
const { renderDeferred } = require('../../src/page/deferred')
const { openDocument } = require('./_page')

const KEY = 'probe'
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

test('a tall fixed layer that stays still is settled at once, not after the longest wait', async t => {
  const { page } = await openDocument(t, layerPage(TALL))
  const started = Date.now()
  await findLayers(page)
  const elapsed = Date.now() - started
  t.true(elapsed < 1000, String(elapsed))
  t.false(await isScrollingLayer(page))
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
