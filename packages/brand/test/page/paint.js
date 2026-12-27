'use strict'

const { default: test } = require('ava')

const { pageScript } = require('../../src/page/script')
const { afterLayout, openDocument, screenshotOf } = require('./_page')

const FILL = '#533AFD'
const OVERLAY = '#E11D48'
const BLANK = '#FFFFFF'
const BELOW = 'z-index:-1;position:absolute;inset:0'

const STACKING_TRIGGERS = {
  'position relative with a z-index': 'position:relative;z-index:0',
  'position fixed': 'position:fixed',
  'position sticky': 'position:sticky;top:0',
  opacity: 'opacity:0.999',
  transform: 'transform:translateZ(0)',
  translate: 'translate:0px',
  rotate: 'rotate:0deg',
  scale: 'scale:1',
  filter: 'filter:brightness(1)',
  'backdrop-filter': 'backdrop-filter:blur(0px)',
  perspective: 'perspective:100px',
  'clip-path': 'clip-path:inset(0)',
  'mask-image': 'mask-image:linear-gradient(#000,#000)',
  'mask-box-image': '-webkit-mask-box-image:linear-gradient(#000,#000)',
  'mix-blend-mode': 'mix-blend-mode:multiply',
  isolation: 'isolation:isolate',
  'contain layout': 'contain:layout',
  'contain paint': 'contain:paint',
  'contain strict': 'contain:strict',
  'contain content': 'contain:content',
  ...Object.fromEntries(
    [
      'opacity',
      'transform',
      'translate',
      'rotate',
      'scale',
      'filter',
      'backdrop-filter',
      'perspective',
      'clip-path',
      'mask',
      'mask-image',
      'isolation',
      'mix-blend-mode',
      'contain',
      'view-transition-name',
      'position',
      'offset-path',
      'transform-style',
      '-webkit-box-reflect'
    ].map(property => [`will-change ${property}`, `will-change:${property}`])
  ),
  'will-change listing several properties': 'will-change:left, opacity',
  'view-transition-name': 'view-transition-name:probe',
  'content-visibility auto': 'content-visibility:auto',
  'offset-path': 'offset-path:path("M0 0")',
  'transform-style preserve-3d': 'transform-style:preserve-3d',
  'box-reflect': '-webkit-box-reflect:below'
}

const NOT_STACKING = {
  nothing: '',
  'position relative without a z-index': 'position:relative',
  'a z-index on a static box': 'z-index:1',
  'overflow hidden': 'overflow:hidden',
  'contain size': 'contain:size',
  'will-change scroll-position': 'will-change:scroll-position',
  'will-change z-index': 'will-change:z-index',
  'will-change content-visibility': 'will-change:content-visibility',
  'container-type size': 'container-type:size',
  'container-type inline-size': 'container-type:inline-size',
  'will-change contents': 'will-change:contents'
}

const OVERLAYS = [
  ...Object.entries(STACKING_TRIGGERS).map(([name, target]) => ({
    name: `a pseudo-element below a box that is a stacking context by ${name}`,
    target,
    pseudo: BELOW
  })),
  ...Object.entries(NOT_STACKING).map(([name, target]) => ({
    name: `a pseudo-element below a box with ${name}`,
    target,
    pseudo: BELOW
  })),
  {
    name: 'a pseudo-element below a flex item with a z-index',
    wrap: 'display:flex',
    target: 'z-index:1',
    pseudo: BELOW
  },
  {
    name: 'a pseudo-element below a flex item, through a display contents box, with a z-index',
    wrap: 'display:flex',
    inner: true,
    target: 'z-index:1',
    pseudo: BELOW
  },
  {
    name: 'a pseudo-element below a grid item with a z-index',
    wrap: 'display:grid',
    target: 'z-index:1',
    pseudo: BELOW
  },
  { name: 'a pseudo-element at z-index 0', pseudo: 'position:absolute;inset:0;z-index:0' },
  { name: 'a pseudo-element without a z-index', pseudo: 'position:absolute;inset:0' },
  {
    name: 'a static pseudo-element with a negative z-index',
    target: 'display:block',
    pseudo: 'display:block;height:100%;z-index:-1'
  },
  {
    name: 'a pseudo-element that is a flex item with a negative z-index',
    target: 'display:flex',
    pseudo: 'width:100%;height:100%;z-index:-1'
  },
  {
    name: 'a pseudo-element moved off by left',
    pseudo: 'position:absolute;top:0;left:-100%;width:100%;height:100%'
  },
  {
    name: 'a pseudo-element moved off by a translate percentage',
    pseudo: 'position:absolute;inset:0;translate:-101% 0'
  },
  {
    name: 'a pseudo-element moved off by a translate calc',
    pseudo: 'position:absolute;inset:0;translate:calc(-100% - 2px) 0'
  },
  {
    name: 'a pseudo-element moved down by a translate percentage',
    pseudo: 'position:absolute;inset:0;translate:0 101%'
  },
  {
    name: 'a pseudo-element nudged by translate',
    pseudo: 'position:absolute;inset:0;translate:2px 0'
  },
  {
    name: 'a pseudo-element lifted by a 3D transform',
    pseudo: 'position:absolute;inset:0;transform:translate3d(0,0,1px)'
  },
  {
    name: 'a pseudo-element moved off by a 3D transform',
    pseudo: 'position:absolute;inset:0;transform:translate3d(-101%,0,1px)'
  },
  {
    name: 'a pseudo-element shrunk away by a 3D scale',
    pseudo:
      'position:absolute;inset:0;transform:scale3d(0.1,0.1,1) translateZ(1px);transform-origin:0 0'
  },
  {
    name: 'a pseudo-element moved off by a transform percentage',
    pseudo: 'position:absolute;inset:0;transform:translateX(-101%)'
  }
]

const overlayDocument = cases =>
  `<style>
    .grid { display:flex; flex-wrap:wrap; gap:20px; padding:20px }
    .w { position:relative; overflow:hidden; width:120px; height:40px }
    .t { width:120px; height:40px; background:${FILL} }
    .t::before { content:''; background:${OVERLAY} }
    ${cases
      .map(
        ({ wrap = '', target = '', pseudo = '' }, index) =>
          `.w${index} { ${wrap} } .t${index} { ${target} } .t${index}::before { ${pseudo} }`
      )
      .join('\n')}
  </style><div class="grid">${cases
    .map(({ inner }, index) => {
      const target = `<div class="t t${index}"></div>`
      return `<div class="w w${index}">${
        inner ? `<div style="display:contents">${target}</div>` : target
      }</div>`
    })
    .join('')}</div>`

test('a covering pseudo-element is the fill exactly when it paints over the background', async t => {
  const { page, run } = await openDocument(t, overlayDocument(OVERLAYS))
  await afterLayout(page)
  const read = await run((_, { createPaint }) => {
    const { controlFill } = createPaint()
    return [...document.querySelectorAll('.t')].map(element => {
      const rect = element.getBoundingClientRect()
      return {
        fill: controlFill(element, window.getComputedStyle(element), rect),
        center: [rect.left + rect.width / 2, rect.top + rect.height / 2],
        inView: rect.bottom <= window.innerHeight && rect.right <= window.innerWidth
      }
    })
  })
  const paintedAt = await screenshotOf(page)
  const mismatches = OVERLAYS.flatMap(({ name }, index) => {
    const { fill, center, inView } = read[index]
    const painted = paintedAt(...center, [FILL, OVERLAY])
    return inView && fill === painted ? [] : [{ name, fill, painted, inView }]
  })
  t.deepEqual(mismatches, [])
})

const PAINT_REMOVERS = {
  nothing: '',
  'filter opacity(0)': 'filter:opacity(0)',
  'filter opacity(0.05)': 'filter:opacity(0.05)',
  'filter brightness(1)': 'filter:brightness(1)',
  'a fully transparent mask': 'mask-image:linear-gradient(transparent,transparent)',
  'a mask transparent only at the edge':
    'mask-image:linear-gradient(90deg,transparent 0 10%,#000 10%)',
  'an image mask beside a transparent gradient':
    "mask-image:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1' height='1'%3E%3Crect width='1' height='1'/%3E%3C/svg%3E\"),linear-gradient(transparent,transparent)",
  'a clip-path inset to nothing': 'clip-path:inset(0 100% 0 0)',
  'a clip-path inset to nothing by calc': 'clip-path:inset(0 calc(50% + 60px) 0 0)',
  'a clip-path inset by calc that keeps the box': 'clip-path:inset(0 calc(50% - 60px) 0 0)',
  'a zero-radius circle': 'clip-path:circle(0px)'
}

test('a box is clipped away exactly when nothing of it is painted', async t => {
  const names = Object.keys(PAINT_REMOVERS)
  const { page, run } = await openDocument(
    t,
    `<style>
      .grid { display:flex; flex-wrap:wrap; gap:20px; padding:20px }
      .r { width:120px; height:40px; background:${OVERLAY} }
      ${names.map((name, index) => `.r${index} { ${PAINT_REMOVERS[name]} }`).join('\n')}
    </style><div class="grid">${names
      .map((_, index) => `<div class="r r${index}"></div>`)
      .join('')}</div>`
  )
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 100)))
  const read = await run((_, { createPaint }) => {
    const { isClippedAway } = createPaint()
    return [...document.querySelectorAll('.r')].map(element => {
      const rect = element.getBoundingClientRect()
      return {
        clipped: isClippedAway(element, window.getComputedStyle(element)),
        center: [rect.left + rect.width / 2, rect.top + rect.height / 2]
      }
    })
  })
  const paintedAt = await screenshotOf(page)
  const mismatches = names.flatMap((name, index) => {
    const { clipped, center } = read[index]
    const blank = paintedAt(...center, [OVERLAY, BLANK]) === BLANK
    return clipped === blank ? [] : [{ name, clipped, blank }]
  })
  t.deepEqual(mismatches, [])
})

test('a color still animating is read at its end, and so is everything that follows it', async t => {
  const { run } = await openDocument(
    t,
    `<p id="follows" style="color:#FF0000;border:2px solid;outline:2px solid;box-shadow:0 0 0 2px;background-color:currentcolor;animation:shift 100s linear">text</p>
    <p id="own" style="color:#FF0000;-webkit-text-fill-color:#00FF00;border:2px solid #00FF00;animation:shift 100s linear">text</p>
    <p id="clear" style="color:rgba(0, 0, 0, 0)">text</p>
    <p id="coincides" style="color:#FF0000;-webkit-text-fill-color:#FF0000;border:2px solid #FF0000;animation:shift 100s linear">text</p>
    <p id="reversed" style="color:#FF0000;border:2px solid;animation:shift 100s linear reverse">text</p>
    <p id="alternating" style="color:#FF0000;border:2px solid;animation:shift 100s linear infinite alternate-reverse">text</p>
    <p id="paused" style="color:#FF0000;border:2px solid;animation:shift 100s linear paused">text</p>
    <p id="glow" style="color:#FF0000;box-shadow:0 0 0 2px;animation:shift 100s linear, glow 100s linear">text</p>`,
    '<style>@keyframes shift { to { color: #0000FF } } @keyframes glow { to { box-shadow: 0 0 0 4px #00FF00 } }</style>'
  )
  const read = await run((_, { createPaint }) => {
    const { settledStyle, textPaint, toHex, shadow } = createPaint()
    const of = id => {
      const style = settledStyle(document.getElementById(id))
      return {
        text: textPaint(style),
        background: toHex(style.backgroundColor),
        border: toHex(style.borderTopColor),
        outline: toHex(style.outlineColor),
        shadow: shadow(style.boxShadow)
      }
    }
    return {
      follows: of('follows'),
      own: of('own'),
      clear: of('clear').text,
      coincides: of('coincides'),
      paused: of('paused'),
      reversed: of('reversed'),
      alternating: of('alternating'),
      stillAnimating: window.getComputedStyle(document.getElementById('follows')).color,
      glow: of('glow').shadow
    }
  })
  t.deepEqual(read.follows, {
    text: '#0000FF',
    background: '#0000FF',
    border: '#0000FF',
    outline: '#0000FF',
    shadow: '#0000FF 0px 0px 0px 2px'
  })
  t.is(read.own.text, '#00FF00')
  t.is(read.own.border, '#00FF00')
  t.is(read.clear, null)
  t.is(read.glow, '#00FF00 0px 0px 0px 4px')
  t.like(read.coincides, { text: '#FF0000', border: '#FF0000' })
  t.like(read.paused, { text: '#0000FF', border: '#0000FF' })
  t.like(read.reversed, { text: '#0000FF', border: '#0000FF' })
  t.like(read.alternating, { text: '#0000FF', border: '#0000FF' })
  t.not(read.stillAnimating, 'rgb(0, 0, 255)')
})

test('a color animating on an ancestor is read at its end on the text that inherits it', async t => {
  const { run } = await openDocument(
    t,
    `<section style="color:#FF0000;animation:shift 100s linear"><p id="child" style="border:2px solid">text</p><p id="own" style="color:#00FF00">text</p></section>
    <div id="host" style="color:#FF0000;animation:shift 100s linear"></div>
    <section style="color:#FF0000;animation:shift 100s linear"><a id="pseudo" class="mark">text</a></section>`,
    '<style>@keyframes shift { to { color: #0000FF } } .mark::before { content: "x"; border: 2px solid }</style>'
  )
  const read = await run((_, { createPaint }) => {
    const host = document.getElementById('host')
    host.attachShadow({ mode: 'open' }).innerHTML = '<p>text</p>'
    const { settledStyle, textPaint, toHex } = createPaint()
    const of = (element, pseudo) => {
      const style = settledStyle(element, pseudo)
      return {
        text: textPaint(style),
        color: toHex(style.color),
        border: toHex(style.borderTopColor)
      }
    }
    return {
      child: of(document.getElementById('child')),
      own: of(document.getElementById('own')).text,
      shadow: of(host.shadowRoot.querySelector('p')).text,
      pseudo: of(document.getElementById('pseudo'), '::before'),
      stillAnimating: window.getComputedStyle(document.getElementById('child')).color
    }
  })
  t.deepEqual(read.child, { text: '#0000FF', color: '#0000FF', border: '#0000FF' })
  t.is(read.own, '#00FF00')
  t.is(read.shadow, '#0000FF')
  t.deepEqual(read.pseudo, { text: '#0000FF', color: '#0000FF', border: '#0000FF' })
  t.not(read.stillAnimating, 'rgb(0, 0, 255)')
})

test('reading a style holds only the color animations it inherits from', async t => {
  const { run } = await openDocument(
    t,
    `<p id="other" style="animation:shift 100s linear">text</p>
    <p id="marked" class="both">text</p>
    <p id="twin" class="both">text</p>
    <p id="plain">text</p>`,
    `<style>
      @keyframes shift { to { color: #0000FF } }
      .both::before, .both::after { content: 'x'; animation: shift 100s linear }
    </style>`
  )
  const holds = await run((_, { createPaint }) => {
    const animate = window.Element.prototype.animate
    const holds = []
    window.Element.prototype.animate = function (keyframes, options) {
      holds.push(`${this.id}${options.pseudoElement ?? ''}`)
      return animate.call(this, keyframes, options)
    }
    const { settledStyle } = createPaint()
    const holdsOf = (id, pseudo) => {
      holds.length = 0
      settledStyle(document.getElementById(id), pseudo)
      return [...new Set(holds)]
    }
    return {
      plain: holdsOf('plain'),
      marked: holdsOf('marked'),
      before: holdsOf('marked', '::before'),
      left: document.getAnimations().length
    }
  })
  t.deepEqual(holds, { plain: [], marked: [], before: ['marked::before'], left: 5 })
})

test('a scroll-driven color animation is read at its last keyframe and left where the scroll puts it', async t => {
  const { page, run } = await openDocument(
    t,
    `<div style="height:3000px">
      <p id="driven" style="color:#FF0000;border:2px solid;animation:shift linear both;animation-timeline:scroll()">text</p>
      <p id="flipped" style="color:#FF0000;border:2px solid;animation:shift linear both reverse;animation-timeline:scroll()">text</p>
      <p id="twin" style="color:#FF0000;border:2px solid;animation:shift linear both;animation-timeline:scroll()">text</p>
    </div>`,
    '<style>@keyframes shift { to { color: #0000FF } }</style>'
  )
  await page.evaluate(async () => {
    window.scrollTo(0, 100)
    await new Promise(resolve =>
      window.requestAnimationFrame(() => window.requestAnimationFrame(resolve))
    )
  })
  const read = await run((_, { createPaint }) => {
    const { settledStyle, textPaint, toHex } = createPaint()
    const progress = () =>
      document.getElementById('driven').getAnimations()[0].currentTime.toString()
    const before = progress()
    const of = id => {
      const style = settledStyle(document.getElementById(id))
      return { text: textPaint(style), border: toHex(style.borderTopColor) }
    }
    return { driven: of('driven'), flipped: of('flipped'), restored: progress() === before, before }
  })
  t.deepEqual(read.driven, { text: '#0000FF', border: '#0000FF' })
  t.deepEqual(read.flipped, { text: '#0000FF', border: '#0000FF' })
  t.true(read.restored, read.before)
  const progressAfterScroll = await page.evaluate(async () => {
    window.scrollTo(0, 900)
    await new Promise(resolve =>
      window.requestAnimationFrame(() => window.requestAnimationFrame(resolve))
    )
    const progress = id => document.getElementById(id).getAnimations()[0].currentTime.toString()
    return [progress('driven'), progress('twin')]
  })
  t.is(progressAfterScroll[0], progressAfterScroll[1])
})

test('a color animation whose timeline is not active is read as it shows', async t => {
  const { run } = await openDocument(
    t,
    '<p id="still" style="color:#FF0000;border:2px solid;animation:shift linear both;animation-timeline:scroll()">text</p>',
    '<style>@keyframes shift { to { color: #0000FF } }</style>'
  )
  const read = await run((_, { createPaint }) => {
    const { settledStyle, textPaint, toHex } = createPaint()
    const style = settledStyle(document.getElementById('still'))
    return {
      color: toHex(style.color),
      text: textPaint(style),
      border: toHex(style.borderTopColor)
    }
  })
  t.deepEqual(read, { color: '#FF0000', text: '#FF0000', border: '#FF0000' })
})

test('a scroll-driven color animation with a range and several iterations is read at its last keyframe', async t => {
  const { page, run } = await openDocument(
    t,
    `<div style="height:3000px">
      <p id="ranged" style="color:#FF0000;border:2px solid;animation:shift linear both;animation-timeline:scroll();animation-range:20% 60%;animation-iteration-count:2">text</p>
    </div>`,
    '<style>@keyframes shift { to { color: #0000FF } }</style>'
  )
  await afterLayout(page)
  const read = await run((_, { createPaint }) => {
    const { settledStyle, textPaint, toHex } = createPaint()
    const style = settledStyle(document.getElementById('ranged'))
    return { text: textPaint(style), border: toHex(style.borderTopColor) }
  })
  t.deepEqual(read, { text: '#0000FF', border: '#0000FF' })
})

test('a color animation inside a shadow tree, or on the shadow wrapper of a slot, is read at its end', async t => {
  const { run } = await openDocument(
    t,
    '<div id="inside"></div><div id="nesting"></div><div id="slotting"><p id="slotted" style="border:2px solid">text</p></div>'
  )
  const read = await run((_, { createPaint }) => {
    const keyframes = '<style>@keyframes shift { to { color: #0000FF } }</style>'
    const inside = document.getElementById('inside').attachShadow({ mode: 'open' })
    inside.innerHTML = `${keyframes}<section style="color:#FF0000;animation:shift 100s linear"><p style="border:2px solid">text</p></section>`
    document.getElementById('slotting').attachShadow({
      mode: 'open'
    }).innerHTML = `${keyframes}<section style="color:#FF0000;animation:shift 100s linear"><slot></slot></section>`
    const outer = document.getElementById('nesting').attachShadow({ mode: 'open' })
    outer.innerHTML = '<div></div>'
    const nested = outer.querySelector('div').attachShadow({ mode: 'open' })
    nested.innerHTML = inside.innerHTML
    const { settledStyle, textPaint, toHex } = createPaint()
    const of = element => {
      const style = settledStyle(element)
      return { text: textPaint(style), border: toHex(style.borderTopColor) }
    }
    return {
      inside: of(inside.querySelector('p')),
      nested: of(nested.querySelector('p')),
      slotted: of(document.getElementById('slotted'))
    }
  })
  t.deepEqual(read, {
    inside: { text: '#0000FF', border: '#0000FF' },
    nested: { text: '#0000FF', border: '#0000FF' },
    slotted: { text: '#0000FF', border: '#0000FF' }
  })
})

test('a slotted element is faded by the shadow wrapper it renders inside', async t => {
  const { run } = await openDocument(t, '<div id="host"><p id="slotted">text</p></div>')
  const opacity = await run((_, { createPaint }) => {
    document.getElementById('host').attachShadow({ mode: 'open' }).innerHTML =
      '<section style="opacity:0"><slot></slot></section>'
    return createPaint().opacityChain()(document.getElementById('slotted'))
  })
  t.is(opacity, 0)
})

test('a color animation that starts after an earlier read is still read at its end', async t => {
  const { run } = await openDocument(
    t,
    '<p id="first">text</p><p id="late" style="color:#FF0000;border:2px solid">text</p>',
    '<style>@keyframes shift { to { color: #0000FF } }</style>'
  )
  const read = await run(async (_, { createPaint }) => {
    const { settledStyle, toHex } = createPaint()
    settledStyle(document.getElementById('first'))
    await new Promise(resolve => setTimeout(resolve, 0))
    const late = document.getElementById('late')
    late.style.animation = 'shift 100s linear'
    return toHex(settledStyle(late).borderTopColor)
  })
  t.is(read, '#0000FF')
})

test('a color animation is not held when a transition under it would react, and the page is left untouched', async t => {
  const { page, run } = await openDocument(
    t,
    `<section id="animated" style="color:#FF0000;border:2px solid;animation:shift 100s linear paused"><p id="kid" style="border:2px solid;transition:color 5s linear">text</p></section>
    <section id="pseudoAnimated" style="color:#FF0000;border:2px solid;animation:shift 100s linear paused"><p class="later">text</p></section>
    <section id="delayed" style="color:#FF0000;border:2px solid;animation:shift 100s linear paused"><p style="transition:color 0s 1s">text</p></section>
    <section id="deep" style="color:#FF0000;border:2px solid;animation:shift 100s linear paused"><div><p style="transition:color 5s">text</p></div></section>
    <section id="hosting" style="color:#FF0000;border:2px solid;animation:shift 100s linear paused"><div id="host"></div></section>
    <div id="slotHost"><p style="transition:color 5s">text</p></div>
    <p id="pseudoOwner" class="glowing"><span style="transition:color 5s">text</span></p>
    <p id="self" style="color:#FF0000;border:2px solid;transition:color 5s, border-color 5s;animation:shift 100s linear paused">text</p>`,
    '<style>@keyframes shift { to { color: #0000FF } } .later::after { content: "x"; transition: color 5s } .glowing::before { content: "x"; color: #FF0000; border: 2px solid; animation: shift 100s linear paused }</style>'
  )
  await page.evaluate(() => {
    document.getElementById('host').attachShadow({ mode: 'open' }).innerHTML =
      '<p style="transition:color 5s">text</p>'
    document.getElementById('slotHost').attachShadow({ mode: 'open' }).innerHTML =
      '<style>@keyframes shift { to { color: #0000FF } }</style><section style="color:#FF0000;border:2px solid;animation:shift 100s linear paused"><slot></slot></section>'
  })
  await afterLayout(page)
  const transitionsNow = () =>
    page.evaluate(() =>
      [
        document,
        ...[...document.querySelectorAll('*')].flatMap(element => element.shadowRoot ?? [])
      ]
        .flatMap(scope => scope.getAnimations())
        .filter(animation => animation instanceof window.CSSTransition)
        .map(animation => animation.effect.target.outerHTML)
    )
  const transitionsBefore = await transitionsNow()
  const read = await run((_, { createPaint }) => {
    const slotRoot = document.getElementById('slotHost').shadowRoot
    const { settledStyle, toHex } = createPaint()
    const borderOf = (element, pseudo) => toHex(settledStyle(element, pseudo).borderTopColor)
    const of = id => borderOf(document.getElementById(id))
    const borders = {
      animated: of('animated'),
      kid: of('kid'),
      pseudoAnimated: of('pseudoAnimated'),
      delayed: of('delayed'),
      deep: of('deep'),
      hosting: of('hosting'),
      slotWrapper: borderOf(slotRoot.querySelector('section')),
      pseudoOwner: borderOf(document.getElementById('pseudoOwner'), '::before'),
      self: of('self')
    }
    return { borders, kid: window.getComputedStyle(document.getElementById('kid')).color }
  })
  await afterLayout(page)
  const transitionsAfter = await transitionsNow()
  t.not(read.borders.animated, '#0000FF')
  t.not(read.borders.kid, '#0000FF')
  t.not(read.borders.pseudoAnimated, '#0000FF')
  t.not(read.borders.delayed, '#0000FF')
  t.not(read.borders.deep, '#0000FF')
  t.not(read.borders.hosting, '#0000FF')
  t.not(read.borders.slotWrapper, '#0000FF')
  t.is(read.borders.pseudoOwner, '#0000FF')
  t.is(read.borders.self, '#0000FF')
  t.not(read.kid, 'rgb(0, 0, 255)')
  t.deepEqual(transitionsAfter, transitionsBefore)
})

test('a color animation over more elements than the transition scan covers is read as it shows', async t => {
  const { run } = await openDocument(
    t,
    `<section id="deep" style="color:#FF0000;border:2px solid;animation:shift 100s linear paused">${'<span>'.repeat(
      20000
    )}text${'</span>'.repeat(20000)}</section>
    <section id="wide" style="color:#FF0000;border:2px solid;animation:shift 100s linear paused">${'<i></i>'.repeat(
      5001
    )}</section>
    <section id="within" style="color:#FF0000;border:2px solid;animation:shift 100s linear paused">${'<i></i>'.repeat(
      5000
    )}</section>`,
    '<style>@keyframes shift { to { color: #0000FF } }</style>'
  )
  const read = await run((_, { createPaint }) => {
    const { settledStyle, toHex } = createPaint()
    const borderOf = id => toHex(settledStyle(document.getElementById(id)).borderTopColor)
    return { deep: borderOf('deep'), wide: borderOf('wide'), within: borderOf('within') }
  })
  t.deepEqual(read, { deep: '#FF0000', wide: '#FF0000', within: '#0000FF' })
})

test('shadow trees nested thousands deep are searched for color animations without exhausting the stack', async t => {
  const { run } = await openDocument(t, '<div id="top"></div>')
  const read = await run((_, { createPaint }) => {
    let host = document.getElementById('top')
    for (let depth = 0; depth < 6000; depth++) {
      const root = host.attachShadow({ mode: 'open' })
      root.innerHTML = '<div></div>'
      host = root.firstChild
    }
    host.attachShadow({ mode: 'open' }).innerHTML =
      '<style>@keyframes shift { to { color: #0000FF } }</style><p style="color:#FF0000;border:2px solid;animation:shift 100s linear paused">text</p>'
    const { settledStyle, toHex } = createPaint()
    const paragraph = host.shadowRoot.querySelector('p')
    return toHex(settledStyle(paragraph).borderTopColor)
  })
  t.is(read, '#0000FF')
})

test('slotted text takes its color from the slot it renders in', async t => {
  const { run } = await openDocument(
    t,
    '<span id="own" style="color:#111111">Click me</span><a id="nested" style="color:#111111"><span id="label">Read more</span></a>'
  )
  const read = await run((_, { createPaint }) => {
    const wrap = '<b style="color:#533AFD"><slot></slot></b>'
    document.getElementById('own').attachShadow({ mode: 'open' }).innerHTML = wrap
    document.getElementById('label').attachShadow({ mode: 'open' }).innerHTML = wrap
    const { labelColor, textPaint, textStyleOf } = createPaint()
    const of = id => {
      const element = document.getElementById(id)
      return labelColor(element, window.getComputedStyle(element))
    }
    const own = document.getElementById('own')
    return {
      own: of('own'),
      nested: of('nested'),
      textStyle: textPaint(textStyleOf(own, window.getComputedStyle(own)))
    }
  })
  t.deepEqual(read, { own: '#533AFD', nested: '#533AFD', textStyle: '#533AFD' })
})

test('a stepped or very short color animation is read at its last keyframe, and left where it was', async t => {
  const { run } = await openDocument(
    t,
    `<p id="stepped" style="color:#FF0000;border:2px solid;-webkit-text-fill-color:currentcolor;animation:shift 100s steps(1, end) paused">text</p>
    <p id="short" style="color:#FF0000;border:2px solid;animation:shift 1ms linear paused">text</p>
    <p id="stepwise" style="color:#FF0000;border:2px solid;animation:stepwise 100s linear paused">text</p>
    <div id="parent" style="color:#FF0000;animation:shift 100s steps(1, end) paused"><span id="child">text</span></div>`,
    `<style>
      @keyframes shift { to { color: #0000FF } }
      @keyframes stepwise { 50% { color: #00FF00 } 100% { color: #0000FF; animation-timing-function: steps(1, end) } 100% { border-top-color: #00FF00; animation-timing-function: linear } }
    </style>`
  )
  const read = await run((_, { createPaint }) => {
    const { settledStyle, textPaint, toHex } = createPaint()
    const of = id => {
      const style = settledStyle(document.getElementById(id))
      return {
        text: textPaint(style),
        border: toHex(style.borderTopColor)
      }
    }
    const result = {
      stepped: of('stepped'),
      short: of('short'),
      stepwise: of('stepwise'),
      child: of('child').text
    }
    result.shown = toHex(window.getComputedStyle(document.getElementById('stepped')).color)
    result.times = document.getAnimations().map(animation => animation.currentTime)
    return result
  })
  t.deepEqual(read, {
    stepped: { text: '#0000FF', border: '#0000FF' },
    short: { text: '#0000FF', border: '#0000FF' },
    stepwise: { text: '#0000FF', border: '#00FF00' },
    child: '#0000FF',
    shown: '#FF0000',
    times: [0, 0, 0, 0]
  })
})

test('an animation with two last keyframes is read at both', async t => {
  const { run } = await openDocument(
    t,
    '<p id="split" style="color:#FF0000;opacity:1;animation:split 100s linear paused">text</p>',
    `<style>
      @keyframes split {
        100% { opacity: 0.5; animation-timing-function: steps(1, end) }
        100% { color: #0000FF; animation-timing-function: linear }
      }
    </style>`
  )
  const read = await run((_, { createPaint }) => {
    const { settledStyle } = createPaint()
    const style = settledStyle(document.getElementById('split'))
    return {
      frames: document
        .getAnimations()[0]
        .effect.getKeyframes()
        .filter(frame => frame.computedOffset === 1).length,
      opacity: style.opacity,
      color: style.color
    }
  })
  t.deepEqual(read, { frames: 2, opacity: '0.5', color: 'rgb(0, 0, 255)' })
})

test('a color animation that adds to the color under it is read at its last keyframe on top of that color', async t => {
  const { run } = await openDocument(
    t,
    `<p id="effect" style="color:rgb(100, 0, 0);animation:shift 100s linear paused;animation-delay:-50s;animation-composition:add">text</p>
    <p id="keyframe" style="color:rgb(100, 0, 0);animation:own 100s linear paused;animation-delay:-50s">text</p>
    <p id="accumulated" style="color:rgb(100, 0, 0);animation:shift 100s linear paused;animation-delay:-50s;animation-composition:accumulate">text</p>`,
    `<style>
      @keyframes shift { from { color: rgb(0, 50, 0) } to { color: rgb(0, 0, 100) } }
      @keyframes own { from { color: rgb(0, 50, 0) } to { color: rgb(0, 0, 100); animation-composition: add } }
    </style>`
  )
  const read = await run((_, { createPaint }) => {
    const { settledStyle } = createPaint()
    const of = id => settledStyle(document.getElementById(id)).color
    return {
      effect: of('effect'),
      keyframe: of('keyframe'),
      accumulated: of('accumulated'),
      times: document.getAnimations().map(animation => animation.currentTime)
    }
  })
  t.deepEqual(read, {
    effect: 'rgb(100, 0, 100)',
    keyframe: 'rgb(100, 0, 100)',
    accumulated: 'rgb(100, 0, 100)',
    times: [0, 0, 0]
  })
})

test('a held color animation keeps the animations above it on top', async t => {
  const { page, run } = await openDocument(
    t,
    `<div style="color:rgb(0, 0, 0);animation:low 100s linear paused, high 1ms linear forwards"><p id="filled">text</p></div>
    <div style="color:rgb(0, 0, 0);animation:low 100s linear paused, high 1ms linear"><p id="unfilled">text</p></div>
    <div style="color:rgb(0, 0, 0);animation:low 100s linear paused">
      <div style="animation:lift 100s linear paused;animation-composition:add"><p id="nested">text</p></div>
    </div>
    <p id="adding" style="color:rgb(0, 0, 0);animation:low 100s linear paused, plus 100s linear paused;animation-composition:replace, add">text</p>
    <p id="added" style="color:rgb(0, 0, 0);animation:low 100s linear paused, plus 1ms linear forwards;animation-composition:replace, add">text</p>
    <p id="accumulated" style="color:rgb(0, 0, 0);animation:low 100s linear paused, plus 100s linear paused;animation-composition:replace, accumulate">text</p>`,
    `<style>
      @keyframes low { from { color: rgb(0, 50, 0) } to { color: rgb(100, 0, 0) } }
      @keyframes high { to { color: rgb(0, 0, 200) } }
      @keyframes plus { from { color: rgb(0, 0, 0) } to { color: rgb(0, 0, 100) } }
      @keyframes lift { from { color: rgb(0, 20, 0) } to { color: rgb(0, 0, 100) } }
    </style>`
  )
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter(({ effect }) => effect.getComputedTiming().duration === 1)
        .map(animation => animation.finished)
    )
  )
  const read = await run((_, { createPaint }) => {
    const { settledStyle } = createPaint()
    const of = id => settledStyle(document.getElementById(id)).color
    return {
      filled: of('filled'),
      unfilled: of('unfilled'),
      nested: of('nested'),
      adding: of('adding'),
      added: of('added'),
      accumulated: of('accumulated'),
      times: document.getAnimations().map(animation => animation.currentTime)
    }
  })
  t.deepEqual(read, {
    filled: 'rgb(0, 0, 200)',
    unfilled: 'rgb(100, 0, 0)',
    nested: 'rgb(100, 0, 100)',
    adding: 'rgb(100, 0, 100)',
    added: 'rgb(100, 0, 100)',
    accumulated: 'rgb(100, 0, 100)',
    times: [0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0]
  })
})

test('a hold on an element leaves the additive animation of its pseudo-element where it adds', async t => {
  const { run } = await openDocument(
    t,
    '<p id="host" style="color:rgb(0, 0, 0);animation:low 100s linear paused">text</p>',
    `<style>
      #host::before { content: 'x'; animation: lift 100s linear paused; animation-composition: add }
      @keyframes low { from { color: rgb(0, 50, 0) } to { color: rgb(100, 0, 0) } }
      @keyframes lift { from { color: rgb(0, 20, 0) } to { color: rgb(0, 0, 100) } }
    </style>`
  )
  const read = await run((_, { createPaint }) => {
    const { settledStyle } = createPaint()
    return settledStyle(document.getElementById('host'), '::before').color
  })
  t.is(read, 'rgb(100, 0, 100)')
})

test('a finished color animation with nothing held under it is read as it shows, without a hold', async t => {
  const { page, run } = await openDocument(
    t,
    `<div style="color:#FF0000;animation:shift 1ms linear forwards"><p id="inside">text</p></div>
    <div style="color:#FF0000;animation:shift 1ms linear forwards, low 100s linear paused"><p id="under">text</p></div>`,
    `<style>
      @keyframes shift { to { color: #0000FF } }
      @keyframes low { from { color: #000000 } to { color: #00FF00 } }
    </style>`
  )
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter(({ effect }) => effect.getComputedTiming().duration === 1)
        .map(({ finished }) => finished)
    )
  )
  const read = await run((_, { createPaint }) => {
    const { settledStyle } = createPaint()
    let holds = 0
    const animate = window.Element.prototype.animate
    window.Element.prototype.animate = function (...args) {
      holds++
      return animate.apply(this, args)
    }
    const read = id => {
      holds = 0
      return { color: settledStyle(document.getElementById(id)).color, holds }
    }
    const result = { inside: read('inside'), under: read('under') }
    window.Element.prototype.animate = animate
    return result
  })
  t.deepEqual(read, {
    inside: { color: 'rgb(0, 0, 255)', holds: 0 },
    under: { color: 'rgb(0, 255, 0)', holds: 1 }
  })
})

test('a finished animation is read as its fill shows it, whichever way and however far it ran', async t => {
  const { page, run } = await openDocument(
    t,
    `<p id="reversed" style="color:#000000;animation:flip 1ms linear reverse forwards">text</p>
    <p id="alternated" style="color:#000000;animation:flip 1ms linear 2 alternate forwards">text</p>
    <p id="forward" style="color:#000000;animation:flip 1ms linear 3 alternate forwards">text</p>
    <p id="flipped" style="color:#000000;animation:flip 1ms linear 2 alternate-reverse forwards">text</p>
    <p id="halfway" style="color:#000000;animation:flip 1ms linear 2.5 alternate forwards">text</p>
    <p id="started" style="color:#000000">text</p>
    <p id="partial" style="color:#000000;animation:low 100s linear paused">text</p>
    <div style="color:#000000;animation:low 100s linear paused, flip 1ms linear reverse forwards"><p id="above">text</p></div>
    <div style="color:#000000;animation:low 100s linear paused, flip 1ms linear 2.5 alternate forwards"><p id="aboveHalfway">text</p></div>`,
    `<style>
      @keyframes flip { from { color: #00FF00 } to { color: #0000FF } }
      @keyframes low { from { color: #000000 } to { color: #FF0000 } }
    </style>`
  )
  await page.evaluate(() => {
    document.getElementById('started').animate([{ color: '#00FF00' }, { color: '#0000FF' }], {
      duration: 1,
      iterations: 2,
      iterationStart: 1,
      direction: 'alternate',
      fill: 'forwards'
    })
    document
      .getElementById('partial')
      .animate([{ color: '#00FF00' }, {}], { duration: 1, direction: 'reverse', fill: 'forwards' })
    return Promise.all(
      document
        .getAnimations()
        .filter(({ effect }) => effect.getComputedTiming().duration === 1)
        .map(({ finished }) => finished)
    )
  })
  const read = await run((_, { createPaint }) => {
    const { settledStyle, toHex } = createPaint()
    const ids = [
      'reversed',
      'alternated',
      'forward',
      'flipped',
      'halfway',
      'started',
      'partial',
      'above',
      'aboveHalfway'
    ]
    return Object.fromEntries(
      ids.map(id => [id, toHex(settledStyle(document.getElementById(id)).color)])
    )
  })
  t.deepEqual(read, {
    reversed: '#00FF00',
    alternated: '#00FF00',
    forward: '#0000FF',
    flipped: '#0000FF',
    halfway: '#008080',
    started: '#0000FF',
    partial: '#00FF00',
    above: '#00FF00',
    aboveHalfway: '#008080'
  })
})

test('a finished scroll-driven animation above a held one is held on its own timeline', async t => {
  const { page, run } = await openDocument(
    t,
    `<div style="color:#000000;animation:low 100s linear paused, flip linear both;animation-timeline:auto, scroll()"><p id="scrolled">text</p></div>
    <div style="color:#000000;animation:low 100s linear paused, flip linear both;animation-timeline:auto, scroll();animation-range:normal, 0% 50%"><p id="ranged">text</p></div>
    <div style="height:5000px"></div>`,
    `<style>
      @keyframes flip { from { color: #00FF00 } to { color: #0000FF } }
      @keyframes low { from { color: #000000 } to { color: #FF0000 } }
    </style>`
  )
  await page.evaluate(async () => {
    const scrollable = document.documentElement.scrollHeight - window.innerHeight
    window.scrollTo(0, scrollable * 0.75)
    await new Promise(resolve =>
      window.requestAnimationFrame(() => window.requestAnimationFrame(resolve))
    )
  })
  const read = await run((_, { createPaint, toHex }) => {
    const { settledStyle } = createPaint()
    const states = document.getAnimations().map(({ playState }) => playState)
    const of = id => settledStyle(document.getElementById(id)).color
    const live = id => window.getComputedStyle(document.getElementById(id)).color
    return {
      states,
      scrolled: of('scrolled') === live('scrolled'),
      ranged: of('ranged'),
      left: document.getAnimations().length
    }
  })
  t.deepEqual(read, {
    states: ['paused', 'running', 'paused', 'finished'],
    scrolled: false,
    ranged: 'rgb(0, 0, 255)',
    left: 4
  })
})

test('a read that throws midway cancels the holds it made and puts back what it moved', async t => {
  const { run } = await openDocument(
    t,
    '<div style="color:#000000;animation:low 100s linear paused"><p id="inside" style="animation:lift 100s linear paused;animation-delay:-50s;animation-composition:add">text</p></div>',
    `<style>
      @keyframes low { from { color: #000000 } to { color: #FF0000 } }
      @keyframes lift { from { color: rgb(0, 20, 0) } to { color: rgb(0, 0, 100) } }
    </style>`
  )
  const read = await run((_, { createPaint }) => {
    const { settledStyle } = createPaint()
    const times = () => document.getAnimations().map(({ currentTime }) => currentTime)
    const before = times()
    const getComputedStyle = window.getComputedStyle
    window.getComputedStyle = (...args) =>
      new Proxy(getComputedStyle(...args), {
        get: (style, property) => {
          if (property === 'boxShadow') throw new Error('read failed')
          return style[property]
        }
      })
    let message = null
    try {
      settledStyle(document.getElementById('inside'))
    } catch (error) {
      message = error.message
    }
    window.getComputedStyle = getComputedStyle
    return {
      message,
      same: JSON.stringify(times()) === JSON.stringify(before),
      left: document.getAnimations().length
    }
  })
  t.deepEqual(read, { message: 'read failed', same: true, left: 2 })
})

test('a hold that fails while it is set up is cancelled with the others', async t => {
  const { page, run } = await openDocument(
    t,
    `<div style="color:#000000;animation:low 100s linear paused, flip 1ms linear forwards"><p id="above">text</p></div>
    <p id="running" style="color:#000000;animation:low 100s linear paused">text</p>`,
    `<style>
      @keyframes flip { from { color: #00FF00 } to { color: #0000FF } }
      @keyframes low { from { color: #000000 } to { color: #FF0000 } }
    </style>`
  )
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter(({ effect }) => effect.getComputedTiming().duration === 1)
        .map(({ finished }) => finished)
    )
  )
  const read = await run((_, { createPaint }) => {
    const { settledStyle } = createPaint()
    const before = document.getAnimations().length
    const descriptor = Object.getOwnPropertyDescriptor(window.Animation.prototype, 'currentTime')
    Object.defineProperty(window.Animation.prototype, 'currentTime', {
      configurable: true,
      get () {
        return descriptor.get.call(this)
      },
      set (value) {
        if (!(this instanceof window.CSSAnimation)) throw new Error('setup failed')
        descriptor.set.call(this, value)
      }
    })
    let message = null
    try {
      settledStyle(document.getElementById('above'))
    } catch (error) {
      message = error.message
    }
    Object.defineProperty(window.Animation.prototype, 'currentTime', descriptor)
    const pause = window.Animation.prototype.pause
    window.Animation.prototype.pause = function () {
      if (!(this instanceof window.CSSAnimation)) throw new Error('pause failed')
      return pause.call(this)
    }
    let paused = null
    try {
      settledStyle(document.getElementById('running'))
    } catch (error) {
      paused = error.message
    }
    window.Animation.prototype.pause = pause
    return { message, paused, before, left: document.getAnimations().length }
  })
  t.deepEqual(read, { message: 'setup failed', paused: 'pause failed', before: 3, left: 3 })
})

test('a color animation that already finished is read without being replayed', async t => {
  const { page, run } = await openDocument(
    t,
    `<p id="done" style="color:#FF0000;border:2px solid;animation:shift 1ms linear forwards">text</p>
    <p id="added" style="color:#FF0000;border:2px solid;animation:shift 1ms linear forwards;animation-composition:add">text</p>`,
    '<style>@keyframes shift { to { color: #0000FF } }</style>'
  )
  await page.evaluate(async () => {
    const elements = ['done', 'added'].map(id => document.getElementById(id))
    const animations = elements.flatMap(element => element.getAnimations())
    await Promise.all(animations.map(animation => animation.finished))
    await new Promise(resolve =>
      window.requestAnimationFrame(() => window.requestAnimationFrame(resolve))
    )
    window.finishes = 0
    for (const animation of animations) {
      animation.addEventListener('finish', () => window.finishes++)
    }
    for (const element of elements) {
      element.addEventListener('animationend', () => window.finishes++)
    }
  })
  const read = await run((_, { createPaint }) => {
    const { settledStyle, textPaint, toHex } = createPaint()
    const style = settledStyle(document.getElementById('done'))
    settledStyle(document.getElementById('added'))
    return { text: textPaint(style), border: toHex(style.borderTopColor) }
  })
  await page.evaluate(
    () =>
      new Promise(resolve =>
        window.requestAnimationFrame(() => window.requestAnimationFrame(resolve))
      )
  )
  t.deepEqual(read, { text: '#0000FF', border: '#0000FF' })
  t.is(await page.evaluate(() => window.finishes), 0)
})

test("a pseudo-element's settled style ignores the animations of its element and of other pseudo-elements", async t => {
  const { run } = await openDocument(
    t,
    `<style>
      @keyframes fade { to { opacity: 0 } }
      @keyframes tint { to { background-color: #0000FF } }
      #box { width:100px; height:40px; animation: fade 100s linear }
      #box::before { content:''; display:block; height:10px; background:#FF0000; animation: tint 100s linear }
      #box::after { content:''; display:block; height:10px; animation: fade 100s linear }
      #child::before { content:''; display:block; height:10px; animation: fade 100s linear }
    </style><div id="box"><div id="child"></div></div>`
  )
  const read = await run((_, { createPaint }) => {
    const { settledStyle } = createPaint()
    const style = settledStyle(document.getElementById('box'), '::before')
    return { opacity: style.opacity, background: style.backgroundColor }
  })
  t.deepEqual(read, { opacity: '1', background: 'rgb(0, 0, 255)' })
})

const keepsLiveStyle = async (t, body, animate) => {
  const { page } = await openDocument(t, body)
  await page.evaluate(animate)
  return page.evaluate(
    pageScript((options, { createPaint }) => {
      const style = createPaint().settledStyle(document.getElementById('target'))
      try {
        window.CSSStyleDeclaration.prototype.getPropertyValue.call(style, 'color')
        return true
      } catch {
        return false
      }
    }, {})
  )
}

const growFont = id =>
  `document.getElementById('${id}').animate([{ fontSize: '16px' }, { fontSize: '48px' }], 600000)`

test('an element under a font animation is judged at its end', async t => {
  t.false(
    await keepsLiveStyle(t, '<div id="moving"><p id="target">a</p></div>', growFont('moving'))
  )
})

test('an element outside the animated ancestor keeps its live style', async t => {
  t.true(await keepsLiveStyle(t, '<div id="moving"></div><p id="target">a</p>', growFont('moving')))
})

test('a font animation on an ancestor pseudo element leaves the live style', async t => {
  t.true(
    await keepsLiveStyle(
      t,
      '<style>#wrapper::before { content: "a" }</style><div id="wrapper"><p id="target">a</p></div>',
      "document.getElementById('wrapper').animate([{ fontSize: '16px' }, { fontSize: '48px' }], { duration: 600000, pseudoElement: '::before' })"
    )
  )
})

const FROM = '#0067DE'
const TO = '#8B3DFF'
const SHEEN = 'linear-gradient(#FFFFFF26, #FFFFFF00)'
const RAMP = `linear-gradient(${FROM}, ${TO})`
const ICON =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'%3E%3Cpath fill='rgb(1,2,3)' stroke='rgb(4,5,6)'/%3E%3C/svg%3E\")"

const REPORTED_FILLS = {
  'an opaque gradient': [`background:${RAMP}`, null],
  'a gradient with one see-through stop': [`background:linear-gradient(${FROM},transparent)`, null],
  'an opaque gradient over a color': [`background:${RAMP} ${FILL}`, null],
  'an opaque gradient of one color over a color': [
    `background:linear-gradient(${OVERLAY},${OVERLAY}) ${FILL}`,
    OVERLAY
  ],
  'a color under a translucent gradient': [`background:${SHEEN} ${FILL}`, FILL],
  'a color under a gradient with one see-through stop': [
    `background:linear-gradient(${FROM},transparent) ${FILL}`,
    FILL
  ],
  'a color under a translucent gradient of one color': [
    `background:linear-gradient(#0000001A,#0000001A) ${FILL}`,
    FILL
  ],
  'a color under a fully transparent gradient': [
    `background:linear-gradient(transparent,transparent) ${FILL}`,
    FILL
  ],
  'a translucent gradient over an opaque gradient over a color': [
    `background:${SHEEN},${RAMP} ${FILL}`,
    null
  ],
  'a padding box fill over a gradient border': [
    `border:2px solid transparent;background:linear-gradient(${OVERLAY},${OVERLAY}) padding-box,${RAMP} border-box`,
    OVERLAY
  ],
  'an opaque gradient of modern colors over a color': [
    `background:linear-gradient(oklch(0.6 0.2 250),color-mix(in srgb,currentcolor,${OVERLAY})) ${FILL}`,
    null
  ],
  'a color under an icon with its own colors': [`background:${ICON} ${FILL}`, FILL],
  'an opaque gradient under a sized icon': [
    `background:${ICON} no-repeat 0 0/16px 16px,${RAMP} ${FILL}`,
    null
  ],
  'a color under a gradient that does not cover it': [
    `background:${RAMP} no-repeat 0 0/100% 2px ${FILL}`,
    FILL
  ],
  'a gradient of one color under a fully transparent one': [
    `background:linear-gradient(transparent,transparent),linear-gradient(${OVERLAY},${OVERLAY}) ${FILL}`,
    OVERLAY
  ],
  'a color under a translucent gradient larger than the box': [
    `background:linear-gradient(90deg,transparent 50%,${OVERLAY} 50%) 0 0/200% 100% ${FILL}`,
    FILL
  ],
  'a color under a gradient narrower than the box': [
    `background:${RAMP} no-repeat 0 0/199px 50px ${FILL}`,
    FILL
  ],
  'a color under a gradient shorter than the box': [
    `background:${RAMP} no-repeat 0 0/200px 49px ${FILL}`,
    FILL
  ],
  'a gradient under another one clipped to the text': [
    `background:${RAMP} text,linear-gradient(${OVERLAY},${OVERLAY})`,
    OVERLAY
  ],
  'an opaque gradient under an icon with a parenthesis in its address': [
    `background:url("data:image/svg+xml,(\\"") no-repeat 0 0/16px 16px,${RAMP} ${FILL}`,
    null
  ],
  'an opaque gradient under a sheen that share one size and one clip': [
    `background-image:${SHEEN},${RAMP};background-size:auto;background-clip:border-box;background-color:${FILL}`,
    null
  ],
  'an opaque gradient under one that does not cover it': [
    `background:${SHEEN} no-repeat 0 0/100% 2px,${RAMP} ${FILL}`,
    null
  ],
  'an opaque gradient with nested math in its stops': [
    `background:linear-gradient(${FROM} calc(10% + min(5px, max(1px, (2px + 1%)))),${TO}) ${FILL}`,
    null
  ]
}

for (const size of [
  'auto',
  'cover',
  'contain',
  '100%',
  '100% 100%',
  '100% auto',
  '200px 50px',
  '200px',
  'auto 50px',
  '200% auto',
  '300% 300%',
  'calc(100% + 10px) 100%'
]) {
  REPORTED_FILLS[`an opaque gradient sized ${size} over a color`] = [
    `background:${RAMP} 0 0/${size} ${FILL}`,
    null
  ]
}

for (const size of ['auto', 'cover', 'contain', '100% auto', '100% 100%', 'auto 100%']) {
  REPORTED_FILLS[`a translucent gradient sized ${size}`] = [`background:${SHEEN} 0 0/${size}`, null]
}

const SIZED = `linear-gradient(${FROM},${TO}) 0 0/200px 50px ${FILL}`

const OWN_BOXES = {
  'with a border': `border:2px solid #000;background:${SIZED}`,
  'with a border inside its size': `box-sizing:border-box;width:204px;height:54px;border:2px solid #000;background:${SIZED}`,
  'with padding inside its size': `box-sizing:border-box;padding:8px;background:${SIZED}`,
  'with padding around its size': `width:180px;height:40px;padding:5px 10px;background:${SIZED}`,
  'scaled up': `transform:scale(1.5);background:${SIZED}`,
  rotated: `transform:rotate(30deg);background:${SIZED}`,
  'drawn inline': `display:inline;width:auto;height:auto;padding:8px;background:${RAMP} 0 0/200% 100% ${FILL}`
}

for (const [name, css] of Object.entries(OWN_BOXES)) {
  REPORTED_FILLS[`a gradient sized as the box of a control ${name}`] = [css, null]
}

Object.assign(REPORTED_FILLS, {
  'a color under a gradient sized without the padding': [
    `width:180px;height:40px;padding:5px 10px;background:${RAMP} no-repeat 0 0/180px 40px ${FILL}`,
    FILL
  ],
  'a color under a gradient half as wide as an inline control': [
    `display:inline;width:auto;height:auto;padding:8px;background:${RAMP} no-repeat 0 0/50% 100% ${FILL}`,
    FILL
  ],
  'a color under a gradient narrower than an inline control': [
    `display:inline;width:auto;height:auto;padding:8px 200px;background:${RAMP} no-repeat 0 0/200px 100% ${FILL}`,
    FILL
  ],
  'a color under a gradient line of an inline control': [
    `display:inline;width:auto;height:auto;padding:8px;background:${RAMP} no-repeat 0 100%/200px 2px ${FILL}`,
    FILL
  ]
})

const PLACED_GRADIENTS = {
  'tiled from its content box': ['repeat 0 0/200% 100% content-box border-box', null],
  'tiled in rounded steps': ['round 0 0/70px 20px', null],
  'tiled both ways by name': ['repeat round 0 0/70px 20px', null],
  'tiled at full size from a shifted start': ['repeat 300px 0/100% 100%', null],
  'tiled from a shifted start': ['repeat 300px 10px/200px 50px', null],
  'tiled and wider than an inline control': [
    'repeat 0 0/900px 900px',
    null,
    'display:inline;width:auto;height:auto;padding:8px;'
  ],
  'drawn once at its own size': ['no-repeat 0 0/auto', null],
  'drawn once to cover': ['no-repeat 0 0/cover', null],
  'drawn once to fit': ['no-repeat 0 0/contain', null],
  'drawn once at the center': ['no-repeat 50% 50%/100% 100%', null],
  'drawn once at a negative share of no room': ['no-repeat -10% -10%/100% 100%', null],
  'drawn once at the corner': ['no-repeat 0px 0px/100% 100%', null],
  'drawn once outside the box': ['no-repeat 300px 0/100% 100%', FILL],
  'drawn once above the box': ['no-repeat 0 -50px/100% 100%', FILL],
  'drawn once outside the box in px': ['no-repeat 300px 0/200px 50px', FILL],
  'tiled across and full height': ['repeat-x 0 0/200% 100%', null],
  'tiled across with an automatic height': ['repeat-x 0 0/20px', null],
  'tiled across at a computed width': ['repeat-x 0 0/max(20px, 10%) 100%', null],
  'tiled across from a computed offset': ['repeat-x max(20px, 10%) 0%/20px 100%', null],
  'tiled across at a computed width and part of the height': [
    'repeat-x 0 0/max(20px, 10%) 50%',
    FILL
  ],
  'tiled down and full width': ['repeat-y 0 0/100% 20px', null],
  'tiled across by name and full height': ['repeat no-repeat 300px 0/20px 100%', null],
  'tiled across and moved down': ['repeat-x 0 20px/200% 100%', FILL],
  'tiled down and moved aside': ['repeat-y 20px 0/100% 200%', FILL],
  'spaced at full size': ['space 0 0/100% 100%', null],
  'drawn once inside the padding': [
    'no-repeat 0 0/100% 100% content-box border-box',
    FILL,
    'padding:10px;'
  ],
  'drawn once inside padding on the sides': [
    'no-repeat 0 0/100% 100% content-box border-box',
    FILL,
    'padding:0 10px;'
  ],
  'drawn once inside padding on the end': [
    'no-repeat 0 0/100% 100% content-box border-box',
    FILL,
    'padding:0 0 10px;'
  ],
  'drawn once from a content box with no padding': [
    'no-repeat 0 0/100% 100% content-box border-box',
    null,
    'padding:0;'
  ],
  'tiled down from a content box padded above': [
    'repeat-y 0 0/100% 20px content-box border-box',
    null,
    'padding:10px 0;'
  ],
  'drawn once from the border': [
    'no-repeat 0 0/100% 100% border-box',
    null,
    'border:2px solid #000;'
  ],
  'tiled in one row': ['repeat-x 0 0/20px 2px', FILL],
  'tiled in one column': ['repeat-y 0 0/2px 20px', FILL],
  'tiled with gaps': ['space 0 0/70px 20px', FILL],
  'tiled with no width': ['repeat 0 0/0% 100%', FILL],
  'tiled with no height': ['repeat 0 0/100% 0px', FILL]
}

for (const [name, [placement, expected, css = '']] of Object.entries(PLACED_GRADIENTS)) {
  REPORTED_FILLS[`a color with an opaque gradient ${name}`] = [
    `${css}background:${RAMP} ${placement} ${FILL}`,
    expected
  ]
}

const readControlFill = (_, { createPaint }) => {
  const { controlFill, settledStyle, solid } = createPaint()
  const element = document.getElementById('control')
  const fill = controlFill(element, settledStyle(element), element.getBoundingClientRect())
  return { filled: Boolean(fill), background: solid(fill) }
}

const controlHtml = (css, rules = '', label = 'Start') =>
  `<style>#control{display:block;position:relative;width:200px;height:50px}${rules}</style><a id="control" style='${css.replaceAll(
    "'",
    '&#39;'
  )}'>${label}</a>`

for (const [name, [css, expected]] of Object.entries(REPORTED_FILLS)) {
  test(`${name} fills the control with ${expected ?? 'no single color'}`, async t => {
    const { run } = await openDocument(t, controlHtml(css))
    t.deepEqual(await run(readControlFill), { filled: true, background: expected })
  })
}

const UNFILLED = {
  'a translucent gradient larger than the box': `background:linear-gradient(90deg,transparent 50%,${OVERLAY} 50%) 0 0/200% 100%`,
  'a pair of gradients that share a text clip': `background-image:${SHEEN},${RAMP};background-clip:text`,
  'a gradient clipped to the text': `background:${RAMP} text`,
  'a gradient that does not cover it': `background:${RAMP} no-repeat 0 0/100% 2px`,
  'an icon with its own colors': `background:${ICON}`
}

for (const [name, css] of Object.entries(UNFILLED)) {
  test(`${name} does not fill the control`, async t => {
    const { run } = await openDocument(t, controlHtml(css))
    t.deepEqual(await run(readControlFill), { filled: false, background: null })
  })
}

const ARRIVALS = {
  'moves to the top left by name': [
    'background-position:300px 50px',
    'background-position:left top'
  ],
  'moves to the bottom right by name': [
    'background-position:300px 50px',
    'background-position:right bottom'
  ],
  'moves to the right on its own axis by name': [
    'background-position-x:300px',
    'background-position-x:right'
  ],
  'moves to the center by name': ['background-position:300px 50px', 'background-position:center'],
  'leaves the padding uncovered no more': [
    'background-origin:content-box;padding:10px',
    'background-origin:border-box;padding:10px'
  ],
  'moves in from the left': ['background-position:300px 0', 'background-position:0 0'],
  'moves in from below': ['background-position:0 50px', 'background-position:0 0'],
  'grows to the full width': ['background-size:0% 100%', 'background-size:100% 100%']
}

for (const [name, [from, to]] of Object.entries(ARRIVALS)) {
  for (const state of ['running', 'paused']) {
    test(`a ${state} gradient that ${name} fills the control as it ends`, async t => {
      const { run } = await openDocument(
        t,
        controlHtml(
          `background:${RAMP} no-repeat ${FILL};animation:arrive 100s linear ${state}`,
          `@keyframes arrive{from{${from}}to{${to}}}`
        )
      )
      t.deepEqual(await run(readControlFill), { filled: true, background: null })
    })
  }
}

test('a gradient that stops repeating at the end of an animation keeps the color', async t => {
  const { run } = await openDocument(
    t,
    controlHtml(
      `background:${RAMP} 0 0/20px 2px ${FILL};animation:arrive 100s linear`,
      '@keyframes arrive{from{background-repeat:repeat}to{background-repeat:no-repeat}}'
    )
  )
  t.deepEqual(await run(readControlFill), { filled: true, background: FILL })
})

const COVERING_PSEUDO = 'content:"";position:absolute;inset:0'

const LAYERED_FILLS = {
  'an opaque ::before over a color': [
    `background:${FILL}`,
    `#control::before{${COVERING_PSEUDO};background:${OVERLAY}}`,
    OVERLAY
  ],
  'a color under a translucent ::before': [
    `background:${FILL}`,
    `#control::before{${COVERING_PSEUDO};background:#00000014}`,
    FILL
  ],
  'an opaque gradient ::before over a color': [
    `background:${FILL}`,
    `#control::before{${COVERING_PSEUDO};background:${RAMP}}`,
    null
  ],
  'a color under a translucent gradient ::before': [
    `background:${FILL}`,
    `#control::before{${COVERING_PSEUDO};background:${SHEEN}}`,
    FILL
  ],
  'a gradient ::before of a control with no fill': [
    '',
    `#control::before{${COVERING_PSEUDO};background:${RAMP}}`,
    null
  ],
  'an opaque gradient ::before sized as the box': [
    `background:${FILL}`,
    `#control::before{${COVERING_PSEUDO};background:${RAMP} 0 0/200px 50px}`,
    null
  ],
  'a gradient child sized as the box over its own color': [
    '',
    `#control>span{display:block;height:50px;background:${RAMP} 0 0/200px 50px ${FILL}}`,
    null
  ],
  'an opaque gradient ::before sized as its own box': [
    `background:${FILL}`,
    `#control::before{content:"";position:absolute;inset:2px;background:${RAMP} 0 0/196px 46px}`,
    null
  ],
  'a gradient child sized as its own box': [
    '',
    `#control>span{display:block;width:190px;height:46px;background:${RAMP} 0 0/190px 46px ${FILL}}`,
    null
  ],
  'an opaque gradient ::before larger than the box': [
    `background:${FILL}`,
    `#control::before{${COVERING_PSEUDO};background:${RAMP} 0 0/200% 100%}`,
    null
  ],
  'a gradient child larger than the box over its own color': [
    '',
    `#control>span{display:block;height:50px;background:${RAMP} 0 0/200% 100% ${FILL}}`,
    null
  ],
  'a gradient child over its own color': [
    '',
    `#control>span{display:block;height:50px;background:${RAMP} ${FILL}}`,
    null
  ]
}

for (const [name, [css, rules, expected]] of Object.entries(LAYERED_FILLS)) {
  test(`${name} fills the control with ${expected ?? 'no single color'}`, async t => {
    const { run } = await openDocument(t, controlHtml(css, rules, '<span>Start</span>'))
    t.deepEqual(await run(readControlFill), { filled: true, background: expected })
  })
}
