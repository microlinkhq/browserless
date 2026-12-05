'use strict'

const { default: test } = require('ava')

const { runServer, getBrowserContext } = require('@browserless/test')

const removeConsent = require('../../src/remove-consent')

const ARTICLE = `<main>
  <h1>Hercules</h1>
  <p>A display typeface drawn in 2004 with sharp serifs and tall capitals for posters and headlines.</p>
  <p>The family comes in four weights, each with italics, small caps and a set of swash capitals.</p>
</main>`

const BANNER_TEXT =
  'We use cookies to optimise site functionality and give you the best possible experience.'

const serve = (t, body) =>
  runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html; charset=utf-8')
    res.end(`<!doctype html><html><body>${body}</body></html>`)
  })

const contentAfterGoto = async (t, body, options) => {
  const url = await serve(t, body)
  const browserless = await getBrowserContext(t)
  return browserless.withPage((page, goto) => async () => {
    await goto(page, { url, waitUntil: 'load', ...options })
    return page.content()
  })()
}

const removing = { removeConsent: true, adblock: false }

test('a matched consent tool loses the elements its popup rule detects', async t => {
  const body = `${ARTICLE}
<ytd-consent-bump-v2-lightbox style="position:fixed;inset:0;display:block">
  <tp-yt-paper-dialog style="display:block;width:600px;margin:80px auto;background:#fff">
    <p>Before you continue to the site</p>
    <a href="https://consent.youtube.com/d">More options</a>
    <div class="eom-buttons">
      <div class="eom-button-row">
        <ytd-button-renderer><button id="decline">Reject all</button></ytd-button-renderer>
        <ytd-button-renderer><button id="accept">Accept all</button></ytd-button-renderer>
      </div>
    </div>
  </tp-yt-paper-dialog>
</ytd-consent-bump-v2-lightbox>
<script>
  const dialog = document.querySelector('tp-yt-paper-dialog')
  for (const button of document.querySelectorAll('button')) {
    button.addEventListener('click', () => {
      document.cookie = 'SOCS=CAE' + button.id
      dialog.style.display = 'none'
    })
  }
</script>`

  const kept = await contentAfterGoto(t, body)
  t.true(kept.includes('Before you continue to the site'))

  const html = await contentAfterGoto(t, body, { removeConsent: true })
  t.false(html.includes('Before you continue to the site'))
  t.false(html.includes('<tp-yt-paper-dialog'))
  t.true(html.includes('A display typeface drawn in 2004'))
})

test('a consent banner a stylesheet hides is removed', async t => {
  const html = await contentAfterGoto(
    t,
    `<style>.is-hidden { display: none }</style>
${ARTICLE}
<div id="cookie-banner" class="is-hidden"><p>${BANNER_TEXT}</p><a href="/cookies">See our cookie policy</a></div>`,
    removing
  )
  t.false(html.includes(BANNER_TEXT))
  t.false(html.includes('id="cookie-banner"'))
  t.true(html.includes('A display typeface drawn in 2004'))
})

test('a visible consent banner fixed to the viewport is removed', async t => {
  const html = await contentAfterGoto(
    t,
    `${ARTICLE}
<div id="aa-cookiebar"><div id="aa-cookiebar-cn" style="position:fixed;bottom:0;left:0;right:0">
  <div id="aa-cookiebar-msg">${BANNER_TEXT}</div>
</div></div>`,
    removing
  )
  t.false(html.includes(BANNER_TEXT))
  t.true(html.includes('A display typeface drawn in 2004'))
})

test('a visible consent modal positioned over the page is removed', async t => {
  const html = await contentAfterGoto(
    t,
    `<div id="root" style="position:relative">${ARTICLE}
<div class="cookie-modal" style="position:absolute;inset:0"><div class="cookie-modal__content"><p>${BANNER_TEXT}</p></div></div></div>`,
    removing
  )
  t.false(html.includes(BANNER_TEXT))
  t.true(html.includes('A display typeface drawn in 2004'))
})

test('a fixed banner without a consent name is removed by its cookie text', async t => {
  const html = await contentAfterGoto(
    t,
    `<div id="__next">${ARTICLE}
<div class="w-full fixed bottom-0 z-50" style="position:fixed;bottom:0">
  <p>This site uses cookies to provide web functionality and performance measurement. <span>Got it</span></p>
</div></div>`,
    removing
  )
  t.false(html.includes('This site uses cookies'))
  t.true(html.includes('A display typeface drawn in 2004'))
})

test('content whose name or text mentions cookies is kept', async t => {
  const html = await contentAfterGoto(
    t,
    `<main>
  <h1>Chocolate chip cookies</h1>
  <div class="cookie-recipe"><p>Cream the butter and sugar, then fold in the chocolate chips.</p></div>
  <div class="cookie-recipe-variations" hidden><p>Swap half of the chips for walnuts.</p></div>
  <section id="cookie-consent-guide"><p>A cookie consent banner has to let visitors reject every cookie.</p></section>
</main>
<aside style="position:sticky;top:0"><p>More cookie recipes: oatmeal cookies, sugar cookies.</p></aside>`,
    removing
  )
  t.true(html.includes('Cream the butter and sugar'))
  t.true(html.includes('Swap half of the chips for walnuts'))
  t.true(html.includes('A cookie consent banner has to let visitors reject every cookie'))
  t.true(html.includes('More cookie recipes'))
})

test('a fixed header that links to the cookie policy is kept', async t => {
  const html = await contentAfterGoto(
    t,
    `<header style="position:fixed;top:0"><nav><a href="/">Home</a> <a href="/cookies">Cookie policy</a></nav></header>
${ARTICLE}`,
    removing
  )
  t.true(html.includes('Cookie policy'))
})

test('a consent-named container that holds the page is kept', async t => {
  const longText =
    'Every weight of the family ships with small caps and old style figures. '.repeat(20)
  const html = await contentAfterGoto(
    t,
    `<div class="gdpr-layout" style="position:fixed;inset:0;overflow:auto">${ARTICLE}</div>
<div class="consent-shell" style="position:fixed;inset:0;overflow:auto"><p>${longText}</p><p>${BANNER_TEXT}</p></div>`,
    removing
  )
  t.true(html.includes('A display typeface drawn in 2004'))
  t.true(html.includes('Every weight of the family'))
})

test('the consent banner stays in the page unless asked to remove it', async t => {
  const html = await contentAfterGoto(
    t,
    `<style>.is-hidden { display: none }</style>
${ARTICLE}
<div id="cookie-banner" class="is-hidden"><p>${BANNER_TEXT}</p></div>`,
    { adblock: false }
  )
  t.true(html.includes(BANNER_TEXT))
})

test('a document without a body has nothing to remove', async t => {
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'image/svg+xml')
    res.end(
      '<svg xmlns="http://www.w3.org/2000/svg"><text class="cookie-banner">We use cookies</text></svg>'
    )
  })
  const browserless = await getBrowserContext(t)
  const removed = await browserless.withPage((page, goto) => async () => {
    await goto(page, { url, waitUntil: 'load', adblock: false })
    return removeConsent(page)
  })()
  t.deepEqual(removed, { popup: 0, named: 0, text: 0 })
})

test('a consent section inside a fixed app shell is kept', async t => {
  const html = await contentAfterGoto(
    t,
    `<div id="root" style="position:fixed;inset:0;overflow:auto">
  <h1>Informed consent</h1>
  <section class="consent-guide"><p>${'Before the procedure your doctor explains its risks and alternatives. '.repeat(
    4
  )}</p></section>
  <p>${'Patients can withdraw at any time, and the hospital keeps a signed copy. '.repeat(6)}</p>
</div>`,
    removing
  )
  t.true(html.includes('Before the procedure your doctor explains'))
})

test('a fixed bar that sells cookies is kept', async t => {
  const html = await contentAfterGoto(
    t,
    `${ARTICLE}<div style="position:fixed;bottom:0">Chocolate Cookie Box, $12 <button>Add to cart</button></div>`,
    removing
  )
  t.true(html.includes('Chocolate Cookie Box'))
})

test('a hidden preference center is removed even when it holds most of the page text', async t => {
  const purposes =
    'Store and access information on a device to measure content performance. '.repeat(40)
  const html = await contentAfterGoto(
    t,
    `${ARTICLE}<div id="onetrust-consent-sdk" style="display:none"><p>${BANNER_TEXT}</p><p>${purposes}</p></div>`,
    removing
  )
  t.false(html.includes(BANNER_TEXT))
  t.true(html.includes('A display typeface drawn in 2004'))
})

test('banners of consent tools without a cookie name are removed', async t => {
  const html = await contentAfterGoto(
    t,
    `<style>.closed { display: none }</style>${ARTICLE}
<div id="didomi-host" class="closed"><p>Didomi: ${BANNER_TEXT}</p></div>
<div id="BorlabsCookieBox" class="closed"><p>Borlabs: ${BANNER_TEXT}</p></div>
<div id="qc-cmp2-container" class="closed"><p>Quantcast: ${BANNER_TEXT}</p></div>
<div id="iubenda-cs-banner" class="closed"><p>Iubenda: ${BANNER_TEXT}</p></div>`,
    removing
  )
  t.false(html.includes(BANNER_TEXT))
})

test('a selector the page cannot evaluate finds nothing instead of throwing', async t => {
  const findTargets = require('../../src/find-targets')
  const browserless = await getBrowserContext(t)
  const found = await browserless.withPage(page => async () => {
    await page.setContent('<div id="banner">consent</div>')
    return page.evaluate(
      `(${findTargets})('xpath///[[') .length + (${findTargets})(['#banner', 'xpath/(']).length`
    )
  })()
  t.is(found, 0)
})
