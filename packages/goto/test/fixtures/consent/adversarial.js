'use strict'
const doc = (body, head = '') =>
  `<!doctype html><html><head><meta charset="utf-8">${head}</head><body>${body}</body></html>`
const P = s => `<p>${s}</p>`
const filler = (s, n) => s.repeat(n)
const PAGE = `<main><h1>Title</h1>${P(
  filler('Ordinary body text about the topic of the page. ', 12)
)}</main>`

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
  },
  {
    name: 'F1 privacy page closed <details> section id=cookie-notice',
    html: doc(`<main><h1>Privacy policy</h1>${P(
      filler('We collect your name and email when you sign up. ', 8)
    )}
<details><summary>Cookie notice</summary><div id="cookie-notice"><p>DETAILS1 We use cookies to keep you signed in and to measure traffic. You can change this at any time in <a href="/settings">your settings</a>.</p></div></details>
<details><summary>Data retention</summary><div id="retention"><p>We keep data for 5 years.</p></div></details></main>`),
    keep: ['DETAILS1']
  },
  {
    name: 'F2 visible section id=ccc (not Civic), no cookie text at all',
    html: doc(
      `${PAGE}<section id="ccc"><h2>Climate Change Committee</h2>${P(
        'CCC1 The CCC advises the UK government on emissions targets and reports to Parliament on progress.'
      )}</section>`
    ),
    keep: ['CCC1']
  },
  {
    name: 'F3 hidden tab panel id=ccc, 3000 chars of real content',
    html: doc(
      `<h1>Courses</h1><div role="tablist"><button>Intro</button><button>CCC</button></div><div role="tabpanel">${P(
        'Intro panel.'
      )}</div><div role="tabpanel" id="ccc" hidden>${P(
        'CCCTAB1 ' + filler('Certified Cloud Course syllabus module with labs and exams. ', 50)
      )}</div>`
    ),
    keep: ['CCCTAB1']
  },
  {
    name: 'F4 hidden docs modal class=cli-modal (CLI help), no cookie text',
    html: doc(
      `<main><h1>Deploy CLI</h1>${P(
        filler('Install the CLI and run deploy from your project. ', 6)
      )}</main><div class="cli-modal" hidden><h2>CLI reference</h2>${P(
        'CLIREF1 ' + filler('deploy --prod pushes the build to production. ', 30)
      )}</div>`
    ),
    keep: ['CLIREF1']
  },
  {
    name: 'F5 cookie-policy page: sticky summary aside inside main',
    html: doc(
      `<main><h1>Cookie policy</h1><aside style="position:sticky;top:0"><p>SUMMARY1 In short: this website uses cookies to remember your language and to count visits. Nothing is sold.</p><a href="#full">Read the full policy</a></aside>${P(
        filler('Section text describing each cookie name and duration in a long table. ', 15)
      )}</main>`
    ),
    keep: ['SUMMARY1']
  },
  {
    name: 'F6 SPA cookie-policy page whose only content is a fixed overlay (h2)',
    html: doc(
      '<div class="logo">Acme</div><div class="policy" style="position:fixed;inset:0;overflow:auto;background:#fff"><h2>Cookie policy</h2><p>POLICY1 We use cookies to run the shop, to remember your basket and to measure visits. By using our site you agree to this policy. Analytics cookies are set only after you opt in.</p><a href="/">Back to the shop</a></div>'
    ),
    keep: ['POLICY1']
  },
  {
    name: 'F7 coming-soon page: full-viewport fixed hero with a form',
    html: doc(
      '<div style="position:fixed;inset:0;display:grid;place-items:center"><div><h2>LAUNCH1 Orbit is launching soon</h2><p>Plan trips with friends in one shared map.</p><input type="email" placeholder="Email"><button>Notify me</button><p>By clicking Notify me you agree to our terms and cookie policy.</p></div></div>'
    ),
    keep: ['LAUNCH1']
  },
  {
    name: 'F8 login page as fixed modal (no h1) with terms line',
    html: doc(
      '<div class="backdrop" style="position:fixed;inset:0"><div class="card"><h2>LOGIN1 Sign in to Pathways</h2><p>Use your student account to reach your courses.</p><button>Continue with Google</button><a href="/forgot">Forgot password?</a><small>By continuing, you agree to our Terms and acknowledge our Cookie Policy.</small></div></div>'
    ),
    keep: ['LOGIN1']
  },
  {
    name: 'F9 GDPR SaaS landing: sticky product demo card is real copy',
    html: doc(
      `<header><nav><a href="/">Consently</a></nav></header><section><h1>Cookie banners that pass audits</h1>${P(
        filler('Consently scans your site and builds a compliant banner. ', 6)
      )}</section><div class="demo" style="position:sticky;bottom:0"><p>DEMO1 Live preview: "We use cookies to improve your experience." Customize the text, colors and buttons from the dashboard.</p><a href="/signup">Start free trial</a></div>`
    ),
    keep: ['DEMO1']
  },
  {
    name: 'F10 news reader view: sticky container, short article on cookie law, no article tag',
    html: doc(
      '<div class="reader" style="position:sticky;top:0"><h2>EU fines retailer over cookie banner</h2><p>NEWS1 The regulator said the line "by continuing to browse you agree to our cookies" does not count as consent, and fined the retailer 2 million euros.</p><a href="/share">Share</a></div>'
    ),
    keep: ['NEWS1']
  },
  {
    name: 'F11 shadow app shell: fixed shell inside shadow root, login content',
    html: doc(
      "<app-root></app-root><script>document.querySelector('app-root').attachShadow({mode:'open'}).innerHTML='<div style=\"position:fixed;inset:0\"><h2>SHADOW'+'LOGIN1 Welcome back</h2><p>Sign in to see your orders.</p><button>Sign in</button><p>We use cookies to keep you signed in.</p></div>'</script>"
    ),
    opts: { flattenShadowDOM: true },
    keep: ['SHADOWLOGIN1']
  },
  {
    name: 'F12 hidden FAQ answer id=consent-popup that only quotes the button labels',
    html: doc(
      '<main><h1>Help</h1><button>How do I change cookie consent?</button></main><div id="consent-popup" hidden><h3>FAQ</h3><p>FAQ1 We use cookies for login. To change consent open settings and click Accept all or Reject all.</p></div>'
    ),
    keep: ['FAQ1']
  },
  {
    name: 'F13 thin page: a visible OneTrust container over 600 chars that mentions cookies is removed',
    html: doc(
      `<h1>Hi</h1>${P('SMALL1 tiny page text.')}<div id="onetrust-consent-sdk">${P(
        filler('OneTrust preference center: choose which cookies we may set. ', 12)
      )}</div>`
    ),
    drop: ['OneTrust preference center']
  },
  {
    name: 'P1 ubuntu.com rule probes a dialog header: an unrelated release-notes dialog stays, adblock on',
    adblock: true,
    html: doc(`<main><h1>Ubuntu Pro</h1><p>${filler(
      'Security maintenance for open source packages. ',
      10
    )}</p></main>
<dialog class="cookie-policy" open><header><h2>Cookies</h2></header><p>We use cookies to improve your experience.</p><button class="js-close">Accept all and visit site</button><button>Manage your tracker settings</button></dialog>
<dialog id="notes" open style="position:static"><header><h3>Release notes</h3><p>NOTES1 Ubuntu 26.04 LTS ships Linux 7.0 and GNOME 50.</p></header></dialog>`),
    keep: ['NOTES1']
  },
  {
    name: 'G1 portfolio: fixed div sidebar holds bio + inline cookie note',
    html: doc(
      `<div class="side" style="position:fixed;left:0;top:0;width:300px;height:100vh"><div class="name">Ana Ruiz</div><div class="bio">BIO1 Ana Ruiz is a documentary photographer based in Lisbon who works on long projects about coastal towns and the people who leave them.</div><div class="links"><a href="/work">Work</a> <a href="/about">About</a> <a href="/contact">Contact</a></div><div class="cookie">This site uses cookies. <a href="#" class="ok">OK</a></div></div><div class="gallery" style="margin-left:320px">${filler(
        '<div class="cap">Gallery caption describing the photograph, the client and the year it was shot. </div>',
        6
      )}</div>`
    ),
    keep: ['BIO1']
  },
  {
    name: 'G2 SPA fixed app wrapper (all divs) with static cookie p, hidden menu outside',
    html: doc(
      `<div id="app" style="position:fixed;inset:0;overflow:auto"><div class="hero">APP1 Lumen Studio designs quiet interiors for small hotels and restaurants across southern Europe.</div><div class="intro">Our team of six works from Porto and Valencia, from first sketch to the last lamp.</div><p class="cc">We use cookies to measure visits. <button>Got it</button></p></div><div class="menu" style="display:none">${filler(
        '<div>Projects Studio Journal Press Contact Careers Instagram </div>',
        8
      )}</div>`
    ),
    keep: ['APP1']
  },
  {
    name: 'G3 cookie recipe blog: sticky jump-to-recipe bar outside article (div layout)',
    html: doc(
      `<div class="post"><div class="title">Oreo cheesecake</div>${filler(
        '<div>Step text describing how to bake the base and fill the cheesecake slowly. </div>',
        6
      )}</div><div class="jump" style="position:sticky;bottom:0">JUMP1 No-bake crust: we use cookies instead of graham crackers, about 24 Oreos. <a href="#recipe">Jump to recipe</a> <button>Close</button></div>`
    ),
    keep: ['JUMP1']
  },
  {
    name: 'G4 bakery sticky cart drawer: our box uses cookies from',
    html: doc(
      `<div class="shop">${filler(
        '<div>Product card: brown butter cookie, sea salt, 6 pack, 12 euro. </div>',
        6
      )}</div><div class="cart" style="position:fixed;right:0;top:0">CART1 Your box: the ice cream sandwich uses cookies from our Ruzafa bakery. 2 items, 24 euro. <a href="/checkout">Checkout</a> <button>Close</button></div>`
    ),
    keep: ['CART1']
  },
  {
    name: 'G5 shadow web component inside main: sticky part of article',
    opts: { flattenShadowDOM: true },
    html: doc(
      `<main><h1>Tiramisu</h1><p>${filler(
        'Classic tiramisu has mascarpone, coffee and cocoa layered in a dish. ',
        5
      )}</p><recipe-note></recipe-note></main><script>document.querySelector('recipe-note').attachShadow({mode:'open'}).innerHTML='<div style="position:sticky;bottom:0">NO'+'TE1 Tip: this version uses cookies for the base instead of savoiardi, so it holds better. <button>OK</button></div>'</script>`
    ),
    keep: ['NOTE1']
  },
  {
    name: 'G6 shadow app root (closed) inside article: sticky banner-like card',
    html: doc(
      `<article><h1>Story</h1><p>${filler(
        'Article text with enough characters to pass the guard easily. ',
        5
      )}</p><x-app></x-app></article><script>window.r=document.querySelector('x-app').attachShadow({mode:'closed'});r.innerHTML='<div style="position:fixed;bottom:0">CLO'+'SED1 We use cookies. <button>OK</button></div>'</script>`
    ),
    keep: ['Article text with enough characters'],
    drop: ['CLOSED1']
  },
  {
    name: 'G7 age gate in Spanish',
    html: doc(
      `<div style="position:fixed;inset:0">AGE1 ¿Eres mayor de 18 años? Este sitio usa cookies para recordar tu respuesta. <button>Aceptar</button></div><div>${filler(
        'Vinos de Rioja y Ribera, envío en 24 horas a toda la península. ',
        6
      )}</div>`
    ),
    keep: ['AGE1']
  },
  {
    name: 'G8 paywall overlay FR',
    html: doc(
      `<div style="position:fixed;bottom:0">PAY1 Abonnez-vous pour lire la suite. Le Monde utilise des cookies pour mesurer l'audience. <button>Fermer</button></div><div>${filler(
        "Texte de l'article sur la réforme des retraites et le vote au Sénat. ",
        6
      )}</div>`
    ),
    keep: ['PAY1']
  },
  {
    name: 'G9 chat widget DE',
    html: doc(
      `<div style="position:fixed;right:0;bottom:0">CHAT1 Hallo! Wie können wir helfen? Unser Chat nutzt Cookies, um das Gespräch zu speichern. <button>Schließen</button></div><div>${filler(
        'Produktseite für Fahrräder mit Lieferung in ganz Deutschland. ',
        6
      )}</div>`
    ),
    keep: ['CHAT1']
  },
  {
    name: 'G10 shadow host is the app (open), static cookie line inside fixed shell; light DOM has footer text',
    opts: { flattenShadowDOM: true },
    html: doc(
      `<shop-app></shop-app><div style="display:none">${'Footer links: shipping, returns, contact, careers, press, stores. '.repeat(
        10
      )}</div><script>document.querySelector('shop-app').attachShadow({mode:'open'}).innerHTML='<div style="position:fixed;inset:0;overflow:auto"><div>SHOP'+'APP1 Hand-thrown ceramics from a two-person studio in Kyoto. Mugs, bowls and vases, glazed in small batches.</div><div>We use cookies to keep your basket. <button>OK</button></div></div>'</script>`
    ),
    keep: ['SHOPAPP1']
  }
]
