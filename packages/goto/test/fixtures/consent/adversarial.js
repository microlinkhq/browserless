'use strict'
const doc = (body, head = '') =>
  `<!doctype html><html><head><meta charset="utf-8">${head}</head><body>${body}</body></html>`
const P = s => `<p>${s}</p>`
const filler = (s, n) => s.repeat(n)

module.exports = [
  {
    name: 'A1 GDPR FAQ accordion answers (hidden, class gdpr-*)',
    html: doc(`<h1>GDPR for small businesses</h1>${P('Intro to the regulation for shop owners.')}
<div class="faq"><button>Do I need a DPO?</button><div class="gdpr-faq-answer" style="display:none">${P(
      'FAQANSWER1 Only if you process special categories of data at scale.'
    )}</div>
<button>What is lawful basis?</button><div class="gdpr-faq-answer" style="display:none">${P(
      'FAQANSWER2 One of six bases in Article 6, such as contract or legitimate interest.'
    )}</div></div>`),
    keep: ['FAQANSWER1', 'FAQANSWER2']
  },
  {
    name: 'A2 privacy page tab panels (hidden, id cookie-settings / class consent-tab)',
    html: doc(`<h1>Privacy center</h1><div role="tablist"><button>Overview</button><button>Cookie settings</button><button>Consent records</button></div>
<div role="tabpanel">${P('Overview of how we handle data.')}</div>
<div role="tabpanel" id="cookie-settings" hidden>${P(
      'TABPANEL1 We set a session cookie to keep you signed in, and analytics cookies only after you opt in.'
    )}</div>
<div role="tabpanel" class="consent-tab" hidden>${P(
      'TABPANEL2 Every consent you give is stored with a timestamp for 5 years.'
    )}</div>`),
    keep: ['TABPANEL1', 'TABPANEL2']
  },
  {
    name: 'A3 reveal-on-scroll section opacity 0 (class consent-explainer)',
    html: doc(`<h1>Informed consent in clinical trials</h1>${P('Short intro.')}
<section class="consent-explainer" style="opacity:0" data-aos="fade-up">${P(
      'REVEAL1 Participants sign the consent form after the investigator explains risks, benefits and alternatives.'
    )}</section>`),
    keep: ['REVEAL1']
  },
  {
    name: 'A4 carousel slides position:absolute with WP classes category-gdpr',
    html: doc(`<h1>Blog</h1><div class="carousel" style="position:relative;height:300px">
<div class="slide post-1 post type-post category-gdpr" style="position:absolute;inset:0">${P(
      'SLIDE1 How the CNIL fined a retailer for cookie walls'
    )}</div>
<div class="slide post-2 post type-post category-news" style="position:absolute;inset:0;left:100%">${P(
      'SLIDE2 Our new office opens in Lyon'
    )}</div></div>
${P(filler('Body text of the blog index page with many posts listed below. ', 10))}`),
    keep: ['SLIDE1', 'SLIDE2']
  },
  {
    name: 'A5 split app shell: fixed big sidebar + fixed content pane, section.consent-form',
    html: doc(`<nav style="position:fixed;left:0;top:0;bottom:0;width:250px;overflow:auto">${filler(
      '<a href="#">Documentation chapter link</a> ',
      80
    )}</nav>
<div id="content" style="position:fixed;left:250px;right:0;top:0;bottom:0;overflow:auto"><h1>Patient consent form</h1>
<section class="consent-form">${P(
      'PANE1 The patient confirms that the procedure, its risks and alternatives were explained.'
    )}${P('Signature and date fields follow.')}</section></div>`),
    keep: ['PANE1']
  },
  {
    name: 'A6 short article in fixed scroll pane mentions consent (text path)',
    html: doc(`<aside style="position:fixed;left:0;top:0;bottom:0;width:250px;overflow:auto"><ul>${filler(
      '<li>Glossary term entry here</li>',
      60
    )}</ul></aside>
<div class="pane" style="position:fixed;left:250px;right:0;top:0;bottom:0;overflow:auto"><h1>Consent</h1>${P(
      'SHORTART1 In law, consent is the voluntary agreement of a person to accept what another proposes. Consent must be informed, specific and freely given; silence is not consent.'
    )}</div>`),
    keep: ['SHORTART1']
  },
  {
    name: 'A7 fixed promo bar about cookies (text path)',
    html: doc(`<main><h1>Bakery</h1>${P(
      filler('We bake every morning with local flour and butter. ', 10)
    )}</main>
<div style="position:fixed;bottom:0;left:0;right:0">PROMO1 Use code COOKIE10 for 10% off every cookie box this week.</div>`),
    keep: ['PROMO1']
  },
  {
    name: 'A8 CMP vendor landing: sticky hero named consent-hero',
    html: doc(`<section class="consent-hero" style="position:sticky;top:0">${'<h1>HERO1 The consent management platform for privacy-led marketing</h1>'}${P(
      'Collect, manage and document consent across web and apps.'
    )}</section>
<div>${P(
      filler('Customer story and product feature paragraph for the vendor homepage. ', 12)
    )}</div>`),
    keep: ['HERO1']
  },
  {
    name: 'A9 dialog is the content (ubuntu.com rule via #modal>div>header), adblock on',
    adblock: true,
    html: doc(`<div id="modal"><div><header><h2>Sign up</h2></header></div></div>
<dialog open><header><h1>DIALOGTITLE1 Annual report 2026</h1></header>${P(
      'The report body text for the year, with revenue and growth.'
    )}</dialog>`),
    keep: ['DIALOGTITLE1']
  },
  {
    name: 'A10 websale rule: :has(> .ws_useragreement4alls) removes the page wrapper, adblock on',
    adblock: true,
    html: doc(`<div id="wrapper"><h1>WRAPPER1 Leather Boots</h1>${P(
      'WRAPPER2 Hand-stitched leather boots, sizes 38-46.'
    )}
<div class="ws_useragreement4alls">Wir verwenden Cookies <button onclick="ws_agreementcookies_set()">OK</button></div></div>`),
    keep: ['WRAPPER1', 'WRAPPER2']
  },
  {
    name: 'A11 shadow DOM CMP + flattenShadowDOM: banner text survives',
    opts: { flattenShadowDOM: true },
    html: doc(`<main><h1>News</h1>${P(
      filler('Article body text about local news events. ', 10)
    )}</main><div id="cmp-root"></div>
<script>const r=document.getElementById('cmp-root').attachShadow({mode:'open'});r.innerHTML='<div style="position:fixed;bottom:0;left:0;right:0">SHADOW'+'BANNER We use cookies to improve your experience. <button>Accept</button></div>'</script>`),
    drop: ['SHADOWBANNER']
  },
  {
    name: 'A12 hidden mobile nav named cookie-bar? -> "cookie-bars" recipe hidden variant',
    html: doc(
      `<h1>Recipes</h1><div class="recipe-tabs"><div class="cookie-bars-recipe" hidden>${P(
        'BARS1 Press the dough into a tray and bake 25 minutes.'
      )}</div><div class="cookie-boxes" hidden>${P(
        'BOXES1 Gift boxes of 12 cookies ship in 2 days.'
      )}</div></div>${P('Visible recipe intro.')}`
    ),
    keep: ['BARS1', 'BOXES1']
  },
  {
    name: 'A13 fixed chat widget legal line (expected removal? reports)',
    html: doc(
      `<main>${P(
        filler('Pricing page content with three plans and a feature table. ', 10)
      )}</main><div style="position:fixed;right:10px;bottom:10px">CHAT1 Chat with us. By using this chat you accept our privacy policy.</div>`
    ),
    keep: ['CHAT1']
  },
  {
    name: 'A14 named element inside sticky article header (class gdpr-badge)',
    html: doc(
      `<article-wrapper><div class="article-head" style="position:sticky;top:0"><h1>HEAD1 Inside the EU cookie law</h1><span class="gdpr-badge">GDPRBADGE1 Explainer series</span></div>${P(
        filler('Long explainer text about ePrivacy directive and recitals. ', 20)
      )}</article-wrapper>`
    ),
    keep: ['HEAD1', 'GDPRBADGE1']
  }
]
