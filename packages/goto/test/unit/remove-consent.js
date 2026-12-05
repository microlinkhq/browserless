'use strict'

const { readFileSync } = require('fs')
const path = require('path')
const { default: test } = require('ava')

const { runServer, getBrowserContext } = require('@browserless/test')

const removeConsent = require('../../src/remove-consent')
const adversarial = require('../fixtures/consent/adversarial')

const fixture = name =>
  readFileSync(path.resolve(__dirname, '../fixtures/consent', `${name}.html`), 'utf8')

const ARTICLE = `<main>
  <h1>Hercules</h1>
  <p>A display typeface drawn in 2004 with sharp serifs and tall capitals for posters and headlines.</p>
  <p>The family comes in four weights, each with italics, small caps and a set of swash capitals.</p>
</main>`

const BANNER_TEXT =
  'We use cookies to optimise site functionality and give you the best possible experience.'

const KEPT_TEXT = 'A display typeface drawn in 2004'

const toDocument = body =>
  body.startsWith('<!doctype') ? body : `<!doctype html><html><body>${body}</body></html>`

const serve = (t, body) =>
  runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html; charset=utf-8')
    res.end(toDocument(body))
  })

const contentAfterGoto = async (t, body, options) => {
  const url = await serve(t, body)
  const browserless = await getBrowserContext(t)
  return browserless.withPage((page, goto) => async () => {
    await goto(page, { url, waitUntil: 'load', ...options })
    return page.content()
  })()
}

const removeAfterGoto = async (t, body, removeOptions) => {
  const url = await serve(t, body)
  const browserless = await getBrowserContext(t)
  return browserless.withPage((page, goto) => async () => {
    await goto(page, { url, waitUntil: 'load', adblock: false })
    const removed = await removeConsent(page, removeOptions)
    return { removed, html: await page.content() }
  })()
}

const removing = { removeConsent: true, adblock: false }

const ISSUE_PAGES = [
  {
    name: 'prestontravelcentre',
    banner: [
      'We use cookies to enhance your browsing experience',
      'We use cookies to help you navigate efficiently'
    ],
    page: 'Most recent',
    removed: { known: 2 }
  },
  {
    name: 'kaplaninternational',
    banner: ['We use cookies to optimise site functionality'],
    page: 'please use the below link to access Moodle',
    removed: { named: 1 }
  },
  {
    name: 'thermalpark',
    banner: ['používa cookies aby pre vás zabezpečil'],
    page: 'Ubytujte sa priamo v areáli Thermalparku',
    removed: { known: 1 }
  },
  {
    name: 'google-cloud-docs',
    banner: ['uses cookies from Google to deliver'],
    page: 'FedRAMP and DoD compliance scope',
    removed: { known: 1 }
  },
  {
    name: 'platformagency',
    banner: ['Met cookies werkt deze website'],
    page: 'bookings@platform.dj',
    removed: { named: 1 }
  },
  {
    name: 'presentmodelmanagement',
    banner: ['This site uses cookies'],
    page: 'PRESENT MODEL MANAGEMENT',
    removed: { text: 1 }
  },
  {
    name: 'libmanuels',
    banner: ['utilise des cookies techniques'],
    page: 'Accédez à vos manuels numériques',
    removed: { named: 1 }
  }
]

for (const { name, banner, page, removed: expected } of ISSUE_PAGES) {
  test(`issue page ${name} loses its banner and keeps its text`, async t => {
    const kept = await contentAfterGoto(t, fixture(name), { adblock: false })
    for (const text of banner) t.true(kept.includes(text), `fixture shows "${text}"`)

    const { removed, html } = await removeAfterGoto(t, fixture(name))
    for (const text of banner) t.false(html.includes(text), `"${text}" is gone`)
    t.true(html.includes(page))
    t.deepEqual(removed, { popup: 0, known: 0, named: 0, text: 0, ...expected })
  })
}

for (const { name, html: body, keep = [], drop = [], adblock = false, opts } of adversarial) {
  test(`adversarial ${name}`, async t => {
    const html = await contentAfterGoto(t, body, { removeConsent: true, adblock, ...opts })
    for (const text of keep) t.true(html.includes(text), `keeps ${text}`)
    for (const text of drop) t.false(html.includes(text), `drops ${text}`)
  })
}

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
  t.true(html.includes(KEPT_TEXT))
})

test('a popup selector that matches the page heading is not removed', async t => {
  const { removed, html } = await removeAfterGoto(
    t,
    '<div class="popup"><h1>Annual report</h1><p>Revenue grew in every region.</p></div>',
    { popupSelectors: ['.popup'] }
  )
  t.is(removed.popup, 0)
  t.true(html.includes('Revenue grew in every region'))
})

test('a popup selector that matches most of the visible page is not removed', async t => {
  const body = 'Hand-stitched leather boots in sizes 38 to 46, with a free repair service. '.repeat(
    20
  )
  const { removed, html } = await removeAfterGoto(
    t,
    `<div class="popup"><p>${body}</p></div><p>Free shipping.</p>`,
    { popupSelectors: ['.popup'] }
  )
  t.is(removed.popup, 0)
  t.true(html.includes('Hand-stitched leather boots'))
})

test('a hidden popup with a long preference list is removed', async t => {
  const purposes =
    'Store and access information on a device to measure content performance. '.repeat(20)
  const { removed, html } = await removeAfterGoto(
    t,
    `${ARTICLE}<div class="popup" style="display:none"><p>${purposes}</p></div>`,
    { popupSelectors: ['.popup'] }
  )
  t.is(removed.popup, 1)
  t.false(html.includes('Store and access information'))
})

test('a short visible popup a third of the page long is removed', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `<p>Short page.</p><div class="popup"><p>${BANNER_TEXT}</p></div>`,
    { popupSelectors: ['.popup'] }
  )
  t.is(removed.popup, 1)
})

test('a long visible consent tool container is removed while it is a small share of the page', async t => {
  const purposes =
    'Store and access information on a device to measure content performance. '.repeat(10)
  const page = 'Every weight of the family ships with small caps and old style figures. '.repeat(60)
  const { removed, html } = await removeAfterGoto(
    t,
    `<main><p>${page}</p></main><div id="onetrust-consent-sdk"><p>${purposes}</p></div>`
  )
  t.is(removed.known, 1)
  t.false(html.includes('Store and access information'))
})

test('a popup selector the page cannot evaluate does not stop the others', async t => {
  const { removed, html } = await removeAfterGoto(
    t,
    `${ARTICLE}<div id="cmp" style="display:none">${BANNER_TEXT}</div>`,
    { popupSelectors: ['xpath///[[', '#cmp'] }
  )
  t.is(removed.popup, 1)
  t.false(html.includes(BANNER_TEXT))
})

test('a popup selector never removes the body', async t => {
  const { removed, html } = await removeAfterGoto(t, '<p>Short page.</p>', {
    popupSelectors: ['body']
  })
  t.is(removed.popup, 0)
  t.true(html.includes('Short page.'))
})

test('a popup selector that matches text nodes is ignored', async t => {
  const { removed } = await removeAfterGoto(t, `${ARTICLE}<p id="note">${BANNER_TEXT}</p>`, {
    popupSelectors: ['xpath///p[@id="note"]/text()']
  })
  t.is(removed.popup, 0)
})

test('an element both a popup rule and the known list match counts as the popup', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}<div id="onetrust-consent-sdk" style="display:none">${BANNER_TEXT}</div>`,
    { popupSelectors: ['#onetrust-consent-sdk'] }
  )
  t.deepEqual(removed, { popup: 1, known: 0, named: 0, text: 0 })
})

test('a Sourcepoint message container is removed', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}<div id="sp_message_container_1234" style="display:none">${BANNER_TEXT}</div>`
  )
  t.is(removed.known, 1)
})

test('only the first 50 consent-named candidates are examined', async t => {
  const rows = '<div class="cookie-notice" hidden>An old notice.</div>'.repeat(50)
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}${rows}<div id="cookie-banner" hidden>${BANNER_TEXT} <button>Accept</button></div>`
  )
  t.is(removed.named, 0)
})

test('only the first 300 texts that mention cookies are examined', async t => {
  const recipes = '<p>Oatmeal cookies with raisins.</p>'.repeat(300)
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}${recipes}<div style="position:fixed;bottom:0">${BANNER_TEXT} <button>Accept</button></div>`
  )
  t.is(removed.text, 0)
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
  t.true(html.includes(KEPT_TEXT))
})

test('a consent banner hidden by visibility is removed', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}<div class="cookie-notice" style="visibility:hidden"><p>${BANNER_TEXT}</p><button>Accept</button></div>`
  )
  t.is(removed.named, 1)
})

test('a consent banner faded out is removed', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}<div class="cookie-notice" style="opacity:0"><p>${BANNER_TEXT}</p><button>Accept</button></div>`
  )
  t.is(removed.named, 1)
})

test('a visible consent banner fixed to the viewport is removed', async t => {
  const { removed, html } = await removeAfterGoto(
    t,
    `${ARTICLE}<div class="cookie-bar" style="position:fixed;bottom:0">${BANNER_TEXT} <button>Accept</button></div>`
  )
  t.is(removed.named, 1)
  t.false(html.includes(BANNER_TEXT))
})

test('a visible consent-named banner that is not pinned is kept', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}<div class="cookie-bar">${BANNER_TEXT} <button>Accept</button></div>`
  )
  t.is(removed.named, 0)
})

test('a display: contents consent wrapper is not taken as hidden', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}<div class="cookie-notice" style="display:contents"><p>${BANNER_TEXT}</p><button>Accept</button></div>`
  )
  t.is(removed.named, 0)
})

test('a hidden banner without an answer is kept', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}<div class="cookie-notice" hidden><p>${BANNER_TEXT}</p></div>`
  )
  t.is(removed.named, 0)
})

test('a hidden banner answered by a short text control is removed', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}<div class="cookie-notice" hidden><p>${BANNER_TEXT}</p><span>Got it</span></div>`
  )
  t.is(removed.named, 1)
})

test('a hidden banner whose only label merely ends with an answer word is kept', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}<div class="cookie-notice" hidden><p>${BANNER_TEXT}</p><span>Tap the oven door to close</span></div>`
  )
  t.is(removed.named, 0)
})

test('a hidden element named like a banner only up to a longer word is kept', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}<div class="cookie-boxes" hidden>We use cookies from local bakeries. <button>Order</button></div>`
  )
  t.is(removed.named, 0)
})

test('a hidden element whose name only ends like a banner is kept', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}<div class="fortunecookie-banner" hidden>We use cookies with paper fortunes. <button>Order</button></div>`
  )
  t.is(removed.named, 0)
})

test('a consent banner stuck to the viewport is removed', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}<div class="cookie-bar" style="position:sticky;bottom:0">${BANNER_TEXT} <button>Accept</button></div>`
  )
  t.is(removed.named, 1)
})

test('a banner mockup placed with absolute position is kept', async t => {
  const { removed, html } = await removeAfterGoto(
    t,
    `${ARTICLE}<figure style="position:relative"><div class="cookie-banner" style="position:absolute;bottom:0">${BANNER_TEXT} <button>Accept</button></div><figcaption>Our banner design</figcaption></figure>`
  )
  t.is(removed.named, 0)
  t.true(html.includes(BANNER_TEXT))
})

test('a pinned notice that holds the page heading is kept', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `<div style="position:fixed;inset:0"><h1>Cookie policy</h1><p>${BANNER_TEXT}</p><a href="/accept">Accept</a></div>`
  )
  t.is(removed.text, 0)
})

test('a notice split across elements is read as separate words', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}<div class="cookie-notice" hidden><strong>Privacy</strong><span>We use cookies to measure traffic.</span><button>Accept</button></div>`
  )
  t.is(removed.named, 1)
})

test('a hidden consent dialog that never mentions cookies is kept', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}<div class="consent-dialog" hidden>By continuing you agree to take part in the trial. <button>Continue</button></div>`
  )
  t.is(removed.named, 0)
})

test('a fixed chat prompt that asks to accept a policy is kept', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}<div style="position:fixed;bottom:0">By using this chat you accept our privacy policy. <button>Start chat</button></div>`
  )
  t.is(removed.text, 0)
})

test('a fixed promotion about cookies is kept', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}<div style="position:fixed;bottom:0">Use code COOKIE10 for 10% off every cookie box. <button>Shop now</button></div>`
  )
  t.is(removed.text, 0)
})

test('a hidden consent-named element longer than a notice is kept', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}<div class="cookie-notice" hidden><p>${BANNER_TEXT} ${'More detail about each purpose. '.repeat(
      20
    )}</p><button>Accept</button></div>`
  )
  t.is(removed.named, 0)
})

test('a fixed banner without a consent name is removed by its text', async t => {
  const { removed, html } = await removeAfterGoto(
    t,
    `<div id="__next">${ARTICLE}
<div class="w-full fixed bottom-0 z-50" style="position:fixed;bottom:0">
  <p>This site uses cookies to provide web functionality and performance measurement. <span>Got it</span></p>
</div></div>`
  )
  t.is(removed.text, 1)
  t.false(html.includes('This site uses cookies'))
  t.true(html.includes(KEPT_TEXT))
})

test('a fixed notice whose cookie text is only in a script is kept', async t => {
  const { removed, html } = await removeAfterGoto(
    t,
    `${ARTICLE}<div style="position:fixed;bottom:0">Chat with us <a href="/chat">Open</a><script>window.label = 'We use cookies'</script></div>`
  )
  t.is(removed.text, 0)
  t.true(html.includes('Chat with us'))
})

test('a fixed header that links to the cookie notice is kept', async t => {
  const { removed, html } = await removeAfterGoto(
    t,
    `<div style="position:fixed;top:0"><nav><a href="/">Home</a> We use cookies. <a href="/cookies">Accept</a></nav></div>${ARTICLE}`
  )
  t.is(removed.text, 0)
  t.true(html.includes('Home'))
})

test('a fixed header element with a cookie notice is kept', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `<header style="position:fixed;top:0">We use cookies. <a href="/cookies">Accept</a></header>${ARTICLE}`
  )
  t.is(removed.text, 0)
})

test('nested consent banners are counted once', async t => {
  const { removed, html } = await removeAfterGoto(
    t,
    `${ARTICLE}<div id="onetrust-consent-sdk" style="display:none"><div id="onetrust-banner-sdk">${BANNER_TEXT}</div></div>`,
    { popupSelectors: ['#onetrust-banner-sdk'] }
  )
  t.deepEqual(removed, { popup: 0, known: 1, named: 0, text: 0 })
  t.false(html.includes(BANNER_TEXT))
})

test('a banner inside an open shadow root is removed before it is flattened', async t => {
  const html = await contentAfterGoto(
    t,
    `${ARTICLE}<div id="cmp-root"></div>
<script>
  document.getElementById('cmp-root').attachShadow({ mode: 'open' }).innerHTML =
    '<div style="position:fixed;bottom:0">' + ${JSON.stringify(
      BANNER_TEXT.split(' ')
    )}.join(' ') + ' <button>Accept</button></div>'
</script>`,
    { ...removing, flattenShadowDOM: true }
  )
  t.false(html.includes(BANNER_TEXT))
  t.true(html.includes(KEPT_TEXT))
})

test('a run over its time budget leaves the page untouched', async t => {
  const { removed, html } = await removeAfterGoto(
    t,
    `${ARTICLE}${'<p>row</p>'.repeat(
      2000
    )}<div id="cookie-banner" hidden>${BANNER_TEXT} <button>Accept</button></div>`,
    { budgetMs: 0 }
  )
  t.true(removed.outOfBudget)
  t.true(html.includes(BANNER_TEXT))
})

test('the consent banner stays in the page unless asked to remove it', async t => {
  const html = await contentAfterGoto(
    t,
    `<style>.is-hidden { display: none }</style>
${ARTICLE}
<div id="cookie-banner" class="is-hidden"><p>${BANNER_TEXT}</p><button>Accept</button></div>`,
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
  t.deepEqual(removed, { popup: 0, known: 0, named: 0, text: 0 })
})
