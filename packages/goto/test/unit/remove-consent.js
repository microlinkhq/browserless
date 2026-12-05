'use strict'

const { readFileSync } = require('fs')
const path = require('path')
const { default: test } = require('ava')

const { runServer, getBrowserContext } = require('@browserless/test')

const removeConsent = require('../../src/remove-consent')
const adversarial = require('../fixtures/consent/adversarial')

const BUDGET_MS = 150
const BUDGET_SLACK_MS = 40
const RULES_BUDGET_MS = 10000

const fixture = name =>
  readFileSync(path.resolve(__dirname, '../fixtures/consent', `${name}.html`), 'utf8')

const ARTICLE = `<main>
  <h1>Hercules</h1>
  <p>A display typeface drawn in 2004 with sharp serifs and tall capitals for posters and headlines.</p>
  <p>The family comes in four weights, each with italics, small caps and a set of swash capitals.</p>
  <p>Hercules was cut for the stage bills of a Prague theatre and later redrawn for screens and print.</p>
  <p>Its figures are tabular by default, so prices and timetables line up without any extra setting.</p>
</main>`

const BANNER_TEXT =
  'We use cookies to optimise site functionality and give you the best possible experience.'

const KEPT_TEXT = 'A display typeface drawn in 2004'

const NONE = { known: 0, named: 0, text: 0 }

const fixedBanner = inner => `<div style="position:fixed;bottom:0">${inner}</div>`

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

const removeAfterGoto = async (t, body, removeOptions = { budgetMs: RULES_BUDGET_MS }) => {
  const url = await serve(t, body)
  const browserless = await getBrowserContext(t)
  return browserless.withPage((page, goto) => async () => {
    await goto(page, { url, waitUntil: 'load', adblock: false })
    const removed = await removeConsent(page, removeOptions)
    return { removed, html: await page.content() }
  })()
}

const removeAtUrl = async (t, url, body) => {
  const browserless = await getBrowserContext(t)
  return browserless.withPage(page => async () => {
    await page.setRequestInterception(true)
    page.on('request', request =>
      request.respond({ status: 200, contentType: 'text/html; charset=utf-8', body })
    )
    await page.goto(url, { waitUntil: 'load' })
    const before = await page.content()
    const removed = await removeConsent(page, { budgetMs: RULES_BUDGET_MS })
    return { before, removed, html: await page.content() }
  })()
}

const countsOf = ({ known, named, text }) => ({ known, named, text })

const removing = { removeConsent: true, adblock: false }

const ISSUE_PAGES = [
  {
    name: 'prestontravelcentre',
    url: 'https://www.prestontravelcentre.co.uk/special-offers',
    banner: [
      'We use cookies to enhance your browsing experience',
      'You will find detailed information about all cookies under each consent category below'
    ],
    page: 'Most recent',
    removed: { known: 2 }
  },
  {
    name: 'kaplaninternational',
    url: 'https://pathways.kaplaninternational.com/login/index.php',
    banner: ['We use cookies to optimise site functionality'],
    page: 'please use the below link to access Moodle',
    removed: { named: 1 }
  },
  {
    name: 'thermalpark',
    url: 'https://thermalpark.sk/',
    banner: ['používa cookies aby pre vás zabezpečil'],
    page: 'Ubytujte sa priamo v areáli Thermalparku',
    removed: { known: 1 }
  },
  {
    name: 'google-cloud-docs',
    url: 'https://docs.cloud.google.com/docs/security/compliance/fedramp-dod-compliance-scope',
    banner: ['uses cookies from Google to deliver'],
    page: 'FedRAMP and DoD compliance scope',
    removed: { known: 1 }
  },
  {
    name: 'platformagency',
    url: 'https://www.platformagency.be/',
    banner: ['Met cookies werkt deze website'],
    page: 'bookings@platform.dj',
    removed: { named: 1 }
  },
  {
    name: 'libmanuels',
    url: 'https://www.libmanuels.fr/reader/9782210115491/2/116',
    banner: ['utilise des cookies techniques'],
    page: 'Accédez à vos manuels numériques',
    removed: { named: 1 }
  }
]

for (const { name, url, banner, page, removed: expected } of ISSUE_PAGES) {
  test(`issue page ${name} loses its banner and keeps its text`, async t => {
    const { before, removed, html } = await removeAtUrl(t, url, fixture(name))
    for (const text of banner) t.true(before.includes(text), `fixture shows "${text}"`)
    for (const text of banner) t.false(html.includes(text), `"${text}" is gone`)
    t.true(html.includes(page))
    t.deepEqual(countsOf(removed), { ...NONE, ...expected })
  })
}

test('issue page presentmodelmanagement keeps its banner, since the page around it is under 200 characters', async t => {
  const { removed, html } = await removeAtUrl(
    t,
    'https://www.presentmodelmanagement.com/',
    fixture('presentmodelmanagement')
  )
  t.true(html.includes('This site uses cookies'))
  t.deepEqual(countsOf(removed), NONE)
})

for (const { name, html: body, keep = [], drop = [], adblock = false, opts } of adversarial) {
  test(`adversarial ${name}`, async t => {
    const html = await contentAfterGoto(t, body, { removeConsent: true, adblock, ...opts })
    for (const text of keep) t.true(html.includes(text), `keeps ${text}`)
    for (const text of drop) t.false(html.includes(text), `drops ${text}`)
  })
}

const NOTICES = [
  ['English, we use cookies', 'We use cookies to measure traffic.', 'Accept'],
  ['English, this site uses cookies', 'This website uses cookies.', 'Accept'],
  ['English, by continuing', 'By browsing on, you consent to the use of cookies.', 'Accept'],
  ['French, nous utilisons', 'Nous utilisons des cookies pour mesurer l’audience.', 'Accepter'],
  ['French, ce site utilise', 'Ce site utilise des cookies.', 'Accepter'],
  ['Spanish, utilizamos', 'Utilizamos cookies para mejorar tu experiencia.', 'Aceptar'],
  ['Spanish, este sitio usa', 'Este sitio web utiliza cookies propias.', 'Aceptar'],
  ['Portuguese, este site usa', 'Este site usa cookies para melhorar a experiência.', 'Aceitar'],
  ['German, wir verwenden', 'Wir verwenden Cookies, um die Website zu verbessern.', 'Akzeptieren'],
  ['German, diese Website nutzt', 'Diese Website nutzt Cookies.', 'Akzeptieren'],
  ['Dutch, wij gebruiken', 'Wij gebruiken cookies om de site te verbeteren.', 'Accepteren'],
  ['Dutch, deze website gebruikt', 'Deze website gebruikt cookies.', 'Akkoord'],
  ['Dutch, met cookies werkt', 'Met cookies werkt deze website beter.', 'Akkoord'],
  ['Italian, utilizziamo', 'Utilizziamo i cookie per le statistiche.', 'Accetta'],
  ['Italian, questo sito utilizza', 'Questo sito utilizza cookie tecnici.', 'Accetta'],
  ['Slovak, používame', 'Používame súbory cookies.', 'Súhlasím'],
  ['Slovak, táto stránka používa', 'Táto stránka používa cookies.', 'Súhlasím'],
  ['Czech, používáme', 'Používáme soubory cookies.', 'Souhlasím'],
  ['Czech, tento web používá', 'Tento web používá soubory cookies.', 'Souhlasím'],
  ['a domain as the subject', 'example.com uses cookies to remember you.', 'Accept']
]

for (const [language, sentence, answer] of NOTICES) {
  test(`a fixed notice in ${language} is removed`, async t => {
    const { removed, html } = await removeAfterGoto(
      t,
      `${ARTICLE}${fixedBanner(`<p>${sentence}</p><button>${answer}</button>`)}`
    )
    t.deepEqual(countsOf(removed), { ...NONE, text: 1 })
    t.false(html.includes(sentence))
    t.true(html.includes(KEPT_TEXT))
  })
}

const NOTICE = `<p>${BANNER_TEXT}</p><button>Accept</button>`

const shadowBanner = `'<div style="position:fixed;bottom:0">' + ${JSON.stringify(
  BANNER_TEXT.split(' ')
)}.join(' ') + ' <button>Accept</button></div>'`

test('a fixed banner without a consent name is removed by its text', async t => {
  const { removed, html } = await removeAfterGoto(
    t,
    `<div id="__next">${ARTICLE}
<div class="w-full fixed bottom-0 z-50" style="position:fixed;bottom:0">
  <p>This site uses cookies to provide web functionality and performance measurement. <span>Got it</span></p>
</div></div>`
  )
  t.deepEqual(countsOf(removed), { ...NONE, text: 1 })
  t.false(html.includes('This site uses cookies'))
  t.true(html.includes(KEPT_TEXT))
})

test('a notice whose site is named by the page host is removed', async t => {
  const { removed } = await removeAtUrl(
    t,
    'https://www.lumenstudio.example/',
    `${ARTICLE}${fixedBanner(
      '<p>Lumenstudio uses cookies to remember you.</p><button>OK</button>'
    )}`
  )
  t.deepEqual(countsOf(removed), { ...NONE, text: 1 })
})

for (const sentence of [
  'The shop uses cookies to remember your basket.',
  'Le Monde utilise des cookies pour mesurer l’audience.',
  'We use cookies instead of graham crackers for the crust.',
  'Lumenstudio uses cookies to remember you.'
]) {
  test(`a fixed line whose cookie use is not the site's own is kept: ${sentence}`, async t => {
    const { removed } = await removeAfterGoto(
      t,
      `${ARTICLE}${fixedBanner(`<p>${sentence}</p><button>OK</button>`)}`
    )
    t.deepEqual(countsOf(removed), NONE)
  })
}

const extraText = length =>
  `<p>${'Ana shoots long projects about coastal towns. '.repeat(10).slice(0, length)}</p>`

test('a notice with up to 100 characters of other text is removed', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}${fixedBanner(`${extraText(95)}${NOTICE}`)}`
  )
  t.is(removed.text, 1)
})

test('a pinned element with more than 100 characters besides the notice is kept', async t => {
  const { removed, html } = await removeAfterGoto(
    t,
    `${ARTICLE}${fixedBanner(`${extraText(110)}${NOTICE}`)}`
  )
  t.deepEqual(countsOf(removed), NONE)
  t.true(html.includes('Ana shoots'))
})

test('a pinned element that asks something besides the notice is kept', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}${fixedBanner(`<p>Want our newsletter?</p>${NOTICE}`)}`
  )
  t.deepEqual(countsOf(removed), NONE)
})

for (const hiding of ['visibility:hidden', 'opacity:0']) {
  test(`a notice on a page whose other text is all under ${hiding} is kept`, async t => {
    const { removed } = await removeAfterGoto(
      t,
      `<div style="${hiding}">${ARTICLE}</div>${fixedBanner(NOTICE)}`
    )
    t.deepEqual(countsOf(removed), NONE)
  })
}

test('a fixed article that reads as a notice is kept', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}<article style="position:fixed;bottom:0">${NOTICE}</article>`
  )
  t.deepEqual(countsOf(removed), NONE)
})

test('a short part of the host name never names the site', async t => {
  const { removed } = await removeAtUrl(
    t,
    'https://www.bakery.co.uk/',
    `${ARTICLE}${fixedBanner(
      '<p>The UK uses cookies more than any other country.</p><button>OK</button>'
    )}`
  )
  t.deepEqual(countsOf(removed), NONE)
})

test('only the first 50 consent tool containers are examined', async t => {
  const empty = '<div class="cky-modal"><p>Preferences</p></div>'.repeat(50)
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}${empty}<div id="onetrust-banner-sdk"><p>${BANNER_TEXT}</p></div>`
  )
  t.deepEqual(countsOf(removed), NONE)
})

test('a notice on a page whose other text is all hidden is kept', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `<div style="display:none">${ARTICLE}</div>${fixedBanner(NOTICE)}`
  )
  t.deepEqual(countsOf(removed), NONE)
})

test('a notice in a shadow root under main is kept', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `<main>${ARTICLE.replace(/<\/?main>/g, '')}<recipe-note></recipe-note></main>
<script>
  document.querySelector('recipe-note').attachShadow({ mode: 'open' }).innerHTML = ${shadowBanner}
</script>`
  )
  t.deepEqual(countsOf(removed), NONE)
})

test('a notice more than 256 levels deep is kept, as its page container is not checked', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}${'<div>'.repeat(300)}${fixedBanner(NOTICE)}${'</div>'.repeat(300)}`
  )
  t.deepEqual(countsOf(removed), NONE)
})

test('a notice stuck to the viewport is removed', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}<div style="position:sticky;bottom:0">${NOTICE}</div>`
  )
  t.is(removed.text, 1)
})

test('a banner mockup placed with absolute position is kept', async t => {
  const { removed, html } = await removeAfterGoto(
    t,
    `${ARTICLE}<figure style="position:relative"><div class="cookie-banner" style="position:absolute;bottom:0">${NOTICE}</div><figcaption>Our banner design</figcaption></figure>`
  )
  t.deepEqual(countsOf(removed), NONE)
  t.true(html.includes(BANNER_TEXT))
})

for (const container of ['main', 'article', 'div role="main"']) {
  test(`a pinned notice inside ${container} is kept`, async t => {
    const tag = container.split(' ')[0]
    const { removed } = await removeAfterGoto(
      t,
      `${ARTICLE}<${container}><p>Read about our cookies.</p>${fixedBanner(NOTICE)}</${tag}>`
    )
    t.deepEqual(countsOf(removed), NONE)
  })
}

for (const structure of ['main', 'article', 'h1', 'div role="main"']) {
  test(`a pinned notice that holds ${structure} is kept`, async t => {
    const tag = structure.split(' ')[0]
    const { removed } = await removeAfterGoto(
      t,
      `${ARTICLE}${fixedBanner(`<${structure}>Cookies</${tag}>${NOTICE}`)}`
    )
    t.deepEqual(countsOf(removed), NONE)
  })
}

for (const navigation of ['nav', 'header', 'div role="navigation"', 'div role="banner"']) {
  const tag = navigation.split(' ')[0]

  test(`a pinned ${navigation} with a cookie notice is kept`, async t => {
    const { removed } = await removeAfterGoto(
      t,
      `<${navigation} style="position:fixed;top:0">${NOTICE}</${tag}>${ARTICLE}`
    )
    t.deepEqual(countsOf(removed), NONE)
  })

  test(`a pinned notice that holds ${navigation} is kept`, async t => {
    const { removed } = await removeAfterGoto(
      t,
      `${fixedBanner(`<${navigation}><a href="/">Home</a></${tag}>${NOTICE}`)}${ARTICLE}`
    )
    t.deepEqual(countsOf(removed), NONE)
  })
}

for (const field of [
  '<input type="email">',
  '<input>',
  '<select><option>EN</option></select>',
  '<textarea></textarea>'
]) {
  test(`a pinned notice that holds a form field ${field} is kept`, async t => {
    const { removed } = await removeAfterGoto(t, `${ARTICLE}${fixedBanner(`${NOTICE}${field}`)}`)
    t.deepEqual(countsOf(removed), NONE)
  })
}

for (const toggle of ['<input type="checkbox">', '<input type="hidden" value="1">']) {
  test(`a pinned notice that holds ${toggle} is removed`, async t => {
    const { removed } = await removeAfterGoto(t, `${ARTICLE}${fixedBanner(`${NOTICE}${toggle}`)}`)
    t.is(removed.text, 1)
  })
}

test('a pinned notice whose only control is a link that is not an answer is kept', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}${fixedBanner(`<p>${BANNER_TEXT}</p><a href="/cookies">Read the cookie policy</a>`)}`
  )
  t.deepEqual(countsOf(removed), NONE)
})

test('a pinned notice without any answer is kept', async t => {
  const { removed } = await removeAfterGoto(t, `${ARTICLE}${fixedBanner(`<p>${BANNER_TEXT}</p>`)}`)
  t.deepEqual(countsOf(removed), NONE)
})

test('a pinned notice whose label merely ends with an answer word is kept', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}${fixedBanner(`<p>${BANNER_TEXT}</p><span>Tap the oven door to close</span>`)}`
  )
  t.deepEqual(countsOf(removed), NONE)
})

test('a hidden banner answered by "Yes, I agree" is removed', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}<div id="cookiePrompt" class="cookie-banner" hidden><p>${BANNER_TEXT}</p><button>Yes, I agree</button><button>No, take me to settings</button></div>`
  )
  t.deepEqual(countsOf(removed), { ...NONE, named: 1 })
})

for (const control of [
  '<button aria-label="Close">×</button>',
  '<a href="#" aria-label="Close">×</a>',
  '<div role="button" aria-label="Close">×</div>',
  '<input type="button" value="OK">',
  '<input type="submit" value="Accept">'
]) {
  test(`a pinned notice answered by ${control} is removed`, async t => {
    const { removed } = await removeAfterGoto(
      t,
      `${ARTICLE}${fixedBanner(`<p>${BANNER_TEXT}</p>${control}`)}`
    )
    t.is(removed.text, 1)
  })
}

test('a notice up to 600 characters is removed', async t => {
  const detail = ' We keep these cookies for a year and never share them.'.repeat(6)
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}${ARTICLE}${fixedBanner(`<p>${BANNER_TEXT}${detail}</p><button>Accept</button>`)}`
  )
  t.is(removed.text, 1)
})

test('a notice longer than 600 characters is kept', async t => {
  const detail = ' We keep these cookies for a year and never share them.'.repeat(10)
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}${ARTICLE}${ARTICLE}${fixedBanner(
      `<p>${BANNER_TEXT}${detail}</p><button>Accept</button>`
    )}`
  )
  t.deepEqual(countsOf(removed), NONE)
})

test('a notice on a page with under 200 characters of its own is kept', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `<p>Orbit is launching soon. Plan trips with friends.</p>${fixedBanner(NOTICE)}`
  )
  t.deepEqual(countsOf(removed), NONE)
})

test('a notice longer than the rest of the page is kept', async t => {
  const detail = ' We keep these cookies for a year and never share them.'.repeat(5)
  const { removed } = await removeAfterGoto(
    t,
    `<p>${'Orbit plans trips with friends on one shared map. '.repeat(5)}</p>${fixedBanner(
      `<p>${BANNER_TEXT}${detail}</p><button>Accept</button>`
    )}`
  )
  t.deepEqual(countsOf(removed), NONE)
})

test('a pinned body that reads as a notice is kept', async t => {
  const { removed, html } = await removeAfterGoto(
    t,
    `<!doctype html><html><body style="position:fixed;inset:0">${NOTICE}</body></html>`
  )
  t.deepEqual(countsOf(removed), NONE)
  t.true(html.includes(BANNER_TEXT))
})

test('a notice whose text sits more than 64 levels under its pinned element is kept', async t => {
  const deep = `${'<div>'.repeat(70)}${BANNER_TEXT}${'</div>'.repeat(70)}`
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}${fixedBanner(`${deep}<button>Accept</button>`)}`
  )
  t.deepEqual(countsOf(removed), NONE)
})

test('a fixed notice whose cookie text is only in a script is kept', async t => {
  const { removed, html } = await removeAfterGoto(
    t,
    `${ARTICLE}${fixedBanner(
      "Chat with us <button>Close</button><script>window.label = 'We use cookies'</script>"
    )}`
  )
  t.deepEqual(countsOf(removed), NONE)
  t.true(html.includes('Chat with us'))
})

test('a fixed promotion about cookies is kept', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}${fixedBanner(
      'Use code COOKIE10 for 10% off every cookie box. <button>Shop now</button>'
    )}`
  )
  t.deepEqual(countsOf(removed), NONE)
})

const CONTINUING = 'By continuing to use this site you agree to our Cookie Policy.'

test('a fixed banner that agrees to the cookie policy by continuing is removed', async t => {
  const { removed, html } = await removeAfterGoto(
    t,
    `${ARTICLE}${fixedBanner(`<p>${CONTINUING}</p><button>Accept</button>`)}`
  )
  t.deepEqual(countsOf(removed), { ...NONE, text: 1 })
  t.false(html.includes(CONTINUING))
})

test('a fixed login modal that agrees to the cookie policy by continuing is kept', async t => {
  const { removed, html } = await removeAfterGoto(
    t,
    `${ARTICLE}${fixedBanner(
      `<h2>Sign in</h2><input type="email"><p>${CONTINUING}</p><button>Accept</button>`
    )}`
  )
  t.deepEqual(countsOf(removed), NONE)
  t.true(html.includes(CONTINUING))
})

test('a fixed line that agrees to the terms by continuing without naming cookies is kept', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}${fixedBanner(
      '<p>By continuing to use this site you agree to our terms. Our cookies page has details.</p><button>Accept</button>'
    )}`
  )
  t.deepEqual(countsOf(removed), NONE)
})

test('only the first 300 texts that mention cookies are examined', async t => {
  const recipes = '<p>Oatmeal cookies with raisins.</p>'.repeat(300)
  const { removed } = await removeAfterGoto(t, `${ARTICLE}${recipes}${fixedBanner(NOTICE)}`)
  t.deepEqual(countsOf(removed), NONE)
})

test('a notice split across elements is read as separate words', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}<div class="cookie-notice" hidden><strong>Privacy</strong><span>We use cookies to measure traffic.</span><button>Accept</button></div>`
  )
  t.is(removed.named, 1)
})

test('a consent banner a stylesheet hides is removed', async t => {
  const html = await contentAfterGoto(
    t,
    `<style>.is-hidden { display: none }</style>
${ARTICLE}
<div id="cookie-banner" class="is-hidden">${NOTICE}</div>`,
    removing
  )
  t.false(html.includes(BANNER_TEXT))
  t.true(html.includes(KEPT_TEXT))
})

test('a consent banner hidden by visibility is removed', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}<div class="cookie-notice" style="visibility:hidden">${NOTICE}</div>`
  )
  t.is(removed.named, 1)
})

test('a consent banner faded out is removed', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}<div class="cookie-notice" style="opacity:0">${NOTICE}</div>`
  )
  t.is(removed.named, 1)
})

test('a visible consent-named banner fixed to the viewport is removed once', async t => {
  const { removed, html } = await removeAfterGoto(
    t,
    `${ARTICLE}<div class="cookie-bar" style="position:fixed;bottom:0">${NOTICE}</div>`
  )
  t.deepEqual(countsOf(removed), { ...NONE, named: 1 })
  t.false(html.includes(BANNER_TEXT))
})

test('a visible consent-named banner that is not pinned is kept', async t => {
  const { removed } = await removeAfterGoto(t, `${ARTICLE}<div class="cookie-bar">${NOTICE}</div>`)
  t.deepEqual(countsOf(removed), NONE)
})

test('a display: contents consent wrapper is not taken as hidden', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}<div class="cookie-notice" style="display:contents">${NOTICE}</div>`
  )
  t.deepEqual(countsOf(removed), NONE)
})

test('a hidden element named like a banner only up to a longer word is kept', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}<div class="cookie-boxes" hidden>We use cookies from local bakeries. <button>OK</button></div>`
  )
  t.deepEqual(countsOf(removed), NONE)
})

test('a hidden element whose name only ends like a banner is kept', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}<div class="fortunecookie-banner" hidden>We use cookies with paper fortunes. <button>OK</button></div>`
  )
  t.deepEqual(countsOf(removed), NONE)
})

test('a hidden consent-named notice inside main is kept', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}<main><div class="cookie-notice" hidden>${NOTICE}</div></main>`
  )
  t.deepEqual(countsOf(removed), NONE)
})

test('only the first 50 consent-named candidates are examined', async t => {
  const rows = '<div class="cookie-notice" hidden>An old notice.</div>'.repeat(50)
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}${rows}<div id="cookie-banner" hidden>${NOTICE}</div>`
  )
  t.deepEqual(countsOf(removed), NONE)
})

test('a consent tool container with its exact id is removed', async t => {
  const { removed, html } = await removeAfterGoto(
    t,
    `${ARTICLE}<div id="CybotCookiebotDialog"><p>This website uses cookies. We use them to personalise content.</p></div>`
  )
  t.deepEqual(countsOf(removed), { ...NONE, known: 1 })
  t.false(html.includes('personalise content'))
})

test('a consent tool container among other classes is removed', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}<div class="cky-box-bottom-left cky-consent-container"><p>We value your privacy and your cookies.</p></div>`
  )
  t.is(removed.known, 1)
})

test('a consent tool container that only mentions consent is removed', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}<div id="usercentrics-root"><p>We need your consent before you continue.</p></div>`
  )
  t.is(removed.known, 1)
})

test('a Sourcepoint message container is removed', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}<div id="sp_message_container_1234"><p>We and our partners use cookies.</p></div>`
  )
  t.is(removed.known, 1)
})

test('a consent tool container that never mentions cookies or consent is kept', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}<div id="onetrust-banner-sdk"><p>Download our annual report.</p></div>`
  )
  t.deepEqual(countsOf(removed), NONE)
})

test('a hidden consent tool preference center longer than a notice is removed', async t => {
  const preferences = 'Choose which cookies we may set for you. '.repeat(30)
  const { removed, html } = await removeAfterGoto(
    t,
    `${ARTICLE}<div id="onetrust-pc-sdk" hidden><p>${preferences}</p></div>`
  )
  t.deepEqual(countsOf(removed), { ...NONE, known: 1 })
  t.false(html.includes('Choose which cookies'))
})

for (const structure of ['main', 'article', 'h1', 'div role="main"']) {
  test(`a consent tool container that holds ${structure} is kept`, async t => {
    const tag = structure.split(' ')[0]
    const { removed } = await removeAfterGoto(
      t,
      `<div id="onetrust-consent-sdk"><${structure}>We use cookies on this page.</${tag}></div>${ARTICLE}`
    )
    t.deepEqual(countsOf(removed), NONE)
  })
}

test('an element that is both a consent tool container and a named notice counts as the container', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}<div id="onetrust-banner-sdk" class="cookie-banner" style="position:fixed;bottom:0">${NOTICE}</div>`
  )
  t.deepEqual(countsOf(removed), { ...NONE, known: 1 })
})

test('nested consent banners are counted once', async t => {
  const { removed, html } = await removeAfterGoto(
    t,
    `${ARTICLE}<div id="onetrust-consent-sdk" style="display:none"><div id="onetrust-banner-sdk">${BANNER_TEXT}</div></div>`
  )
  t.deepEqual(countsOf(removed), { ...NONE, known: 1 })
  t.false(html.includes(BANNER_TEXT))
})

test('a banner inside an open shadow root is removed before it is flattened', async t => {
  const html = await contentAfterGoto(
    t,
    `${ARTICLE}<div id="cmp-root"></div>
<script>
  document.getElementById('cmp-root').attachShadow({ mode: 'open' }).innerHTML = ${shadowBanner}
</script>`,
    { ...removing, flattenShadowDOM: true }
  )
  t.false(html.includes(BANNER_TEXT))
  t.true(html.includes(KEPT_TEXT))
})

test('a banner inside a shadow root nested in another is removed', async t => {
  const { removed } = await removeAfterGoto(
    t,
    `${ARTICLE}<div id="cmp-root"></div>
<script>
  const outer = document.getElementById('cmp-root').attachShadow({ mode: 'open' })
  outer.innerHTML = '<div id="inner"></div>'
  outer.getElementById('inner').attachShadow({ mode: 'open' }).innerHTML = ${shadowBanner}
</script>`
  )
  t.deepEqual(countsOf(removed), { ...NONE, text: 1 })
})

test('a run over its time budget leaves a small page untouched', async t => {
  const { removed, html } = await removeAfterGoto(
    t,
    `${ARTICLE}<div id="cookie-banner" hidden>${NOTICE}</div>`,
    { budgetMs: -1 }
  )
  t.true(removed.outOfBudget)
  t.deepEqual(countsOf(removed), NONE)
  t.true(html.includes(BANNER_TEXT))
})

test('a run over its time budget leaves a large page untouched', async t => {
  const { removed, html } = await removeAfterGoto(
    t,
    `${ARTICLE}${'<p>row</p>'.repeat(2000)}<div id="cookie-banner" hidden>${NOTICE}</div>`,
    { budgetMs: 0 }
  )
  t.true(removed.outOfBudget)
  t.true(html.includes(BANNER_TEXT))
})

const generated = script => `${ARTICLE}<div id="host" hidden></div><script>${script}</script>`

const nestedOver = (depth, spans, decorate) =>
  `let node = document.getElementById('host')
   for (let i = 0; i < ${depth}; i++) {
     const child = document.createElement('div')
     ${decorate}
     node = node.appendChild(child)
   }
   const fragment = document.createDocumentFragment()
   for (let i = 0; i < ${spans}; i++) fragment.appendChild(document.createElement('span'))
   node.appendChild(fragment)`

const LARGE_PAGES = [
  [
    'a thousand nested consent tool containers over 200,000 elements',
    nestedOver(1000, 200000, "child.className = 'cky-modal'")
  ],
  [
    'a thousand nested Sourcepoint containers over 50,000 elements',
    nestedOver(1000, 50000, "child.id = 'sp_message_container_' + i")
  ],
  [
    'a chain 40,000 elements deep',
    `let node = document.getElementById('host')
     for (let i = 0; i < 40000; i++) node = node.appendChild(document.createElement('span'))
     node.textContent = ${JSON.stringify(BANNER_TEXT)}`
  ],
  [
    'a million elements',
    `const fragment = document.createDocumentFragment()
     for (let i = 0; i < 1000000; i++) fragment.appendChild(document.createElement('b')).textContent = 'x'
     document.getElementById('host').appendChild(fragment)`
  ]
]

for (const [name, script] of LARGE_PAGES) {
  test(`a page with ${name} is decided within the time budget and left untouched`, async t => {
    const { removed, html } = await removeAfterGoto(t, generated(script), {})
    t.true(removed.elapsedMs <= BUDGET_MS + BUDGET_SLACK_MS, `took ${removed.elapsedMs}ms`)
    t.deepEqual(countsOf(removed), NONE)
    t.true(html.includes(KEPT_TEXT))
  })
}

test('the consent banner stays in the page unless asked to remove it', async t => {
  const html = await contentAfterGoto(
    t,
    `<style>.is-hidden { display: none }</style>
${ARTICLE}
<div id="cookie-banner" class="is-hidden">${NOTICE}</div>`,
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
  t.deepEqual(countsOf(removed), NONE)
})
