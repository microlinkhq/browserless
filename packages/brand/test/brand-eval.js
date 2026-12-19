'use strict'

const { getBrowserContext } = require('@browserless/test/create')({ timeout: 120000 })
const { readFileSync } = require('fs')
const { default: test } = require('ava')
const path = require('path')

const createBrand = require('..')
const { assertComplete, extractComplete, servePage, EXTRACT_TIMEOUT, LOREM } = require('./_fixture')

const openPage = async t => {
  const browserless = await getBrowserContext(t)
  const page = await browserless.page()
  t.teardown(() => page.isClosed() || page.close())
  return page
}

const readHtml = async (t, html) => {
  const page = await openPage(t)
  await page.setContent(html)
  await page.evaluate(() => document.fonts.ready)
  const result = await createBrand.extract(page, {
    groups: { colors: false, components: false },
    timeout: EXTRACT_TIMEOUT
  })
  assertComplete(t, result)
  return { ...result.typography, page }
}

const read = (t, site) =>
  readHtml(
    t,
    readFileSync(
      path.join(__dirname, 'fixtures', 'brand-eval', `${site.split('.')[0]}.html`),
      'utf8'
    )
  )

const loadedFaces = page =>
  page.evaluate(() =>
    [...document.fonts].filter(face => face.status === 'loaded').map(face => face.family)
  )

const headingPage = (heading, styles = '') =>
  `<!doctype html><meta charset="utf-8"><style>${styles}</style>${heading}<p style="font:16px/24px Body">${LOREM.repeat(
    4
  )}</p>`

const gradient = 'background:linear-gradient(90deg,#f00,#00f)'
const clipped = '-webkit-background-clip:text;background-clip:text'
const opaquePixel =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP4z8DwHwAFAAH/VscvDQAAAABJRU5ErkJggg=='
const unfilled = '-webkit-text-fill-color:transparent'

for (const [site, font, size] of [
  ['airbnb.com', 'Cereal', 22],
  ['apple.com', 'Display', 56],
  ['figma.com', 'figmaSans', 44],
  ['ycombinator.com', 'Source Serif 4', 80],
  ['sentry.io', 'WonkyChonk', 300],
  ['theverge.com', 'manuka', 90],
  ['zalando.de', 'ZalandoSans', 38],
  ['rakuten.co.jp', 'Meiryo', 20],
  ['naver.com', 'Weather', 40],
  ['resend.com', 'domaine', 96],
  ['line.me', 'LINESeed', 140],
  ['typeform.com', 'Tobias', 64]
]) {
  test(`${site} reports the heading the page shows`, async t => {
    const { scale } = await read(t, site)
    t.deepEqual([scale.h1?.font, scale.h1?.size], [font, size])
  })
}

test('zapier.com reports the family as the stylesheet spells it, with the face that renders it', async t => {
  const { scale, fonts, page } = await read(t, 'zapier')
  t.deepEqual(await loadedFaces(page), ['DegularDisplay'])
  t.is(scale.h1.font, 'Degular Display')
  t.is(scale.body.font, 'Degular Display')
  t.deepEqual(
    fonts.map(({ family, fallbacks }) => [family, fallbacks]),
    [['Degular Display', ['sans-serif']]]
  )
})

test('github.com takes body from the prose, not from a wall of tiny links', async t => {
  const { scale, page } = await read(t, 'github')
  t.deepEqual(await loadedFaces(page), ['Mona Sans'])
  t.deepEqual([scale.body.font, scale.body.size], ['Mona Sans', 18])
})

test('gradient text painted by an ancestor is read past a child that clips nothing', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      `<div style="font:64px Display;${gradient};${clipped};${unfilled}"><span style="${clipped}">Nested gradient headline</span></div>`
    )
  )
  t.is(scale.h1?.size, 64)
})

test('clipped text over a fully transparent gradient is not a heading', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      `<h1 style="font:64px Display;background:linear-gradient(transparent,rgba(0,0,0,0));${clipped};${unfilled}">Nothing is painted here</h1>`
    )
  )
  t.is(scale.h1, null)
})

test('clipped text is judged by the gradient its animation ends on', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      `<h1 style="font:64px Display;${clipped};${unfilled};animation:paint 600s forwards">Fading gradient heading</h1>`,
      '@keyframes paint{from{background-image:none}to{background-image:linear-gradient(#f00,#00f)}}'
    )
  )
  t.is(scale.h1?.size, 64)
})

test('screen reader text clipped on one axis is not a heading', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<h1 style="font:48px Display;height:60px"><span style="position:absolute;overflow-x:clip;white-space:nowrap;width:1px;height:1px">Acme Corporation</span></h1>'
    )
  )
  t.is(scale.h1, null)
})

test('clipped text is judged by the clip its animation ends on', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      `<h1 style="font:64px Display;background-image:linear-gradient(#f00,#00f);background-color:transparent;${unfilled};animation:paint 600s forwards">Clip arrives at the end</h1>`,
      '@keyframes paint{from{background-clip:border-box;-webkit-background-clip:border-box}to{background-clip:text;-webkit-background-clip:text}}'
    )
  )
  t.is(scale.h1?.size, 64)
})

test('clipped text is judged by the color its animation ends on', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      `<h1 style="font:64px Display;${clipped};${unfilled};animation:paint 600s forwards">Fading gradient heading</h1>`,
      '@keyframes paint{from{background-color:transparent}to{background-color:#f00}}'
    )
  )
  t.is(scale.h1?.size, 64)
})

const revealPage = body => `<!doctype html><body style="margin:0;font:16px/24px Helvetica">
  <style>.in { opacity: 0; transition: opacity 400ms } .in.on { opacity: 1 }</style>
  <p>${LOREM}</p><div style="height:100vh"></div>${body}<div style="height:100vh"></div>
  <script>
    const observer = new IntersectionObserver(entries => entries.forEach(entry => entry.isIntersecting && entry.target.classList.add('on')))
    document.querySelectorAll('.in').forEach(node => observer.observe(node))
  </script></body>`

const extractHeadings = async (t, body) => {
  const page = await openPage(t)
  await page.goto(await servePage(t, revealPage(body)))
  const { typography } = await extractComplete(t, page)
  return typography.scale
}

test('the larger text a heading reveals on scroll is the size of that heading', async t => {
  const { h2 } = await extractHeadings(
    t,
    `<h2 style="font-size:16px">Small label <span class="in" style="display:block;font-size:64px">Revealed headline</span></h2><p>${LOREM.repeat(
      4
    )}</p>`
  )
  t.is(h2?.size, 64)
})

test('a larger heading revealed later does not replace the first one of its level', async t => {
  const { h2 } = await extractHeadings(
    t,
    `<h2 style="font-size:32px">First section</h2><section class="in"><h2 style="font-size:64px">Later section</h2><p>${LOREM.repeat(
      4
    )}</p></section>`
  )
  t.is(h2?.size, 32)
})

test('a heading whose text wipes in is read at the frame it ends on', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<h1 style="font:56px Display"><span style="display:inline-block;animation:wipe 600s forwards">Wiped in headline</span></h1>',
      '@keyframes wipe{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0 0 0 0)}}'
    )
  )
  t.is(scale.h1?.size, 56)
})

for (const [name, styles] of [
  ['a legacy clip', 'clip:rect(0,0,0,0);width:1px;height:1px'],
  ['a one pixel box', 'width:1px;height:1px']
]) {
  test(`screen reader text hidden with ${name} is not a heading beside undisplayed text`, async t => {
    const { scale } = await readHtml(
      t,
      headingPage(
        `<h1 style="font:48px Display"><span style="position:absolute;overflow:hidden;white-space:nowrap;${styles}">Acme Corporation</span><span style="display:none">Acme</span><span style="visibility:hidden">Acme</span><svg width="100" height="40"></svg></h1>`
      )
    )
    t.is(scale.h1, null)
  })
}

test('clipped text over transparent stops in another color space is not a heading', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      `<h1 style="font:64px Display;background:linear-gradient(oklch(0.5 0.2 20 / 0),oklch(0.6 0.2 200 / 0));${clipped};${unfilled}">Nothing is painted here</h1>`
    )
  )
  t.is(scale.h1, null)
})

test('a heading with no box of its own is read from its own text', async t => {
  const { scale, fonts } = await readHtml(
    t,
    headingPage('<h1 style="display:contents;font:56px Display">Painted with no box</h1>')
  )
  t.is(scale.h1?.size, 56)
  t.true(fonts.some(({ family }) => family === 'Display'))
})

test('text indented off the page is not the headline because a child of it shows', async t => {
  const { scale } = await readHtml(
    t,
    `<!doctype html><meta charset="utf-8"><div style="font:64px Display;text-indent:-10000px">Replaced by an image<p style="font:16px/24px Body;text-indent:0">${LOREM.repeat(
      4
    )}</p></div>`
  )
  t.is(scale.h1, null)
})

const boxlessHeading = (heading, styles) =>
  headingPage(`<h1 style="display:contents;font:56px Display">${heading}</h1>`, styles)

test('a heading with no box inside a fade-in that has not started is read', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<div style="animation:fade 600s 600s both"><h1 style="display:contents;font:56px Display">Fading in headline</h1></div>',
      '@keyframes fade{from{opacity:0}to{opacity:1}}'
    )
  )
  t.is(scale.h1?.size, 56)
})

test('a heading with no box inside a faded out container is not read', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<div style="opacity:0"><h1 style="display:contents;font:56px Display">Never shown</h1></div>'
    )
  )
  t.is(scale.h1, null)
})

test('a heading with no box under faint ancestors is not read', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<div style="opacity:0.2"><div style="opacity:0.2"><h1 style="display:contents;font:48px Display">Acme Corporation</h1></div></div>'
    )
  )
  t.is(scale.h1, null)
})

test('hidden text of a heading with no box is not read because a child of it shows', async t => {
  const { scale } = await readHtml(
    t,
    boxlessHeading(
      'Hidden headline<span style="visibility:visible;font-size:20px">Shown note</span>',
      'h1{visibility:hidden}'
    )
  )
  t.is(scale.h1?.size, 20)
})

test('a background on an element with no box paints none of its text', async t => {
  const { scale } = await readHtml(
    t,
    boxlessHeading('Nothing is painted here', `h1{${gradient};${clipped};${unfilled}}`)
  )
  t.is(scale.h1, null)
})

test('own text split around a child and indented away is not the headline', async t => {
  const { scale } = await readHtml(
    t,
    `<!doctype html><meta charset="utf-8"><div style="font:64px/64px Display;text-indent:-10000px">Before<p style="font:16px/24px Body;text-indent:0;margin:0">Shown child paragraph</p>After</div><p style="font:16px/24px Body">${LOREM.repeat(
      4
    )}</p>`
  )
  t.is(scale.h1, null)
})

test('own text with only a sliver on screen is not the headline', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      `<div style="font:64px/64px Display;white-space:nowrap;width:max-content;margin-left:-9000px">${'Long marquee words '.repeat(
        20
      )}</div>`
    )
  )
  t.is(scale.h1, null)
})

test('gradient text clipped by one of several background layers is read', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      `<div style="font:64px Display;background:linear-gradient(90deg,#f00,#00f),linear-gradient(#000,#000);-webkit-background-clip:text,border-box;background-clip:text,border-box;${unfilled}">Layered gradient headline</div>`
    )
  )
  t.is(scale.h1?.size, 64)
})

test('only the background layer clipped to the text paints it', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      `<div style="font:64px Display;background-image:linear-gradient(transparent,transparent),linear-gradient(rgb(255,0,0),rgb(0,0,255));-webkit-background-clip:text,border-box;background-clip:text,border-box;${unfilled}">Nothing paints these glyphs</div>`
    )
  )
  t.is(scale.h1, null)
})

test('three letters of large text are the headline', async t => {
  const { scale } = await readHtml(t, headingPage('<div style="font:64px Display">Yes</div>'))
  t.is(scale.h1?.size, 64)
})

test('two letters of large text are not the headline', async t => {
  const { scale } = await readHtml(t, headingPage('<div style="font:64px Display">Yo</div>'))
  t.is(scale.h1, null)
})

test('digits count toward a headline', async t => {
  const { scale } = await readHtml(t, headingPage('<div style="font:64px Display">404</div>'))
  t.is(scale.h1?.size, 64)
})

test('screen reader text hidden with fixed positioning is not a heading', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<h1 style="font:48px Display"><span style="position:fixed;overflow:hidden;white-space:nowrap;width:1px;height:1px">Acme Corporation</span><span style="display:none">Acme</span><span style="visibility:hidden">Acme</span><svg width="100" height="40"></svg></h1>'
    )
  )
  t.is(scale.h1, null)
})

test('screen reader text clipped by overflow is not a heading', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<h1 style="font:48px Display"><span style="position:absolute;overflow:clip;white-space:nowrap;width:1px;height:1px">Acme Corporation</span><span style="display:none">Acme</span><span style="visibility:hidden">Acme</span><svg width="100" height="40"></svg></h1>'
    )
  )
  t.is(scale.h1, null)
})

test('text set in code is not the headline', async t => {
  for (const tag of ['code', 'pre', 'kbd', 'samp']) {
    const { scale } = await readHtml(
      t,
      headingPage(`<${tag} style="font:64px Display">Printed source</${tag}>`)
    )
    t.is(scale.h1, null, tag)
  }
})

test('a heading takes the larger text inside it', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<h1 style="font:20px Display">Label <span style="font-size:48px">Shown</span></h1>'
    )
  )
  t.is(scale.h1?.size, 48)
})

test('clipped text over a gradient with one opaque stop is read', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      `<h1 style="font:64px Display;background:linear-gradient(transparent,#f00);${clipped};${unfilled}">One opaque stop</h1>`
    )
  )
  t.is(scale.h1?.size, 64)
})

test('clipped text with no background image is not a heading', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(`<h1 style="font:64px Display;${clipped};${unfilled}">Nothing is painted here</h1>`)
  )
  t.is(scale.h1, null)
})

test('a later image layer repeats a single text clip', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      `<h1 style="font:64px Display;background-image:linear-gradient(transparent,transparent),linear-gradient(#f00,#00f);${clipped};${unfilled}">Second layer paints</h1>`
    )
  )
  t.is(scale.h1?.size, 64)
})

test('text clipped to an image url is read', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      `<h1 style="font:64px Display;background-image:url(${opaquePixel});${clipped};${unfilled}">Painted by the image</h1>`
    )
  )
  t.is(scale.h1?.size, 64)
})

test('text clipped to a missing image is not read', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      `<h1 style="font:64px Display;background-image:url(x.png);${clipped};${unfilled}">Missing image</h1>`
    )
  )
  t.is(scale.h1, null)
})

test('text clipped to an image url the animation ends on is read', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      `<h1 style="font:64px Display;${clipped};${unfilled};animation:paint 600s forwards">Painted at end</h1>`,
      `@keyframes paint{from{background-image:none}to{background-image:url(${opaquePixel})}}`
    )
  )
  t.is(scale.h1?.size, 64)
})

test('text clipped to a missing image the animation ends on is not read', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      `<h1 style="font:64px Display;${clipped};${unfilled};animation:paint 600s forwards">Missing at end</h1>`,
      '@keyframes paint{from{background-image:none}to{background-image:url(x.png)}}'
    )
  )
  t.is(scale.h1, null)
})

test('text clipped to an image url the animation leaves is not read', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      `<h1 style="font:64px Display;${clipped};${unfilled};animation:paint 600s forwards">Gone at end</h1>`,
      `@keyframes paint{from{background-image:url(${opaquePixel})}to{background-image:url(x.png)}}`
    )
  )
  t.is(scale.h1, null)
})

test('text clipped to a missing image when the clip arrives is not read', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      `<h1 style="font:64px Display;background-image:url(x.png);background-color:transparent;${unfilled};animation:paint 600s forwards">Clip arrives</h1>`,
      '@keyframes paint{from{background-clip:border-box;-webkit-background-clip:border-box}to{background-clip:text;-webkit-background-clip:text}}'
    )
  )
  t.is(scale.h1, null)
})

test('text clipped to a transparent image is not read', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      `<h1 id="clip" style="font:64px Display;${clipped};${unfilled}">Transparent image</h1><script>const canvas=document.createElement("canvas");canvas.width=8;canvas.height=8;document.getElementById("clip").style.backgroundImage="url("+canvas.toDataURL()+")"</script>`
    )
  )
  t.is(scale.h1, null)
})

test('a comma inside an image url stays in that layer', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      `<h1 style="font:64px Display;background-image:url(&quot;${opaquePixel}&quot;),image(rgb(255,0,0));background-clip:border-box,text;-webkit-background-clip:border-box,text;${unfilled}">Comma inside the url</h1>`
    )
  )
  t.is(scale.h1?.size, 64)
})

test('a heading whose only text paints nothing is not read', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<h1 style="font:48px Display;color:#111"><span style="-webkit-text-fill-color:transparent">Acme Corporation</span></h1>'
    )
  )
  t.is(scale.h1, null)
})

test('a heading whose text is a link is read', async t => {
  const { scale } = await readHtml(
    t,
    headingPage('<h1 style="font:48px Display"><a href="/x">Acme Corporation</a></h1>')
  )
  t.is(scale.h1?.size, 48)
})

test('a later equal-size text does not replace the heading', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<h1 style="font:48px Display">Alpha <span style="font:48px Other">Beta</span></h1>'
    )
  )
  t.is(scale.h1?.font, 'Display')
})

test('a later equal-size headline does not replace the first', async t => {
  const { scale } = await readHtml(
    t,
    headingPage('<div style="font:64px First">Alpha</div><div style="font:64px Second">Beta</div>')
  )
  t.is(scale.h1?.font, 'First')
})

test('screen reader text one pixel wide is not a heading', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<h1 style="font:48px Display"><span style="position:absolute;overflow:hidden;white-space:nowrap;width:1px;height:20px">Acme Corporation</span></h1>'
    )
  )
  t.is(scale.h1, null)
})

test('unlinked prose of 200 characters is the body when the tiny style is all links', async t => {
  const { scale } = await readHtml(
    t,
    `<!doctype html><meta charset="utf-8"><p style="font:18px Prose">${'word '
      .repeat(40)
      .trim()}s</p><a href="/x" style="font:10px Links">${'link '.repeat(80)}</a>`
  )
  t.is(scale.body?.size, 18)
})

test('an h4 is read as a heading', async t => {
  const { scale } = await readHtml(
    t,
    headingPage('<h4 style="font:28px Display">Section label</h4>')
  )
  t.is(scale.h4?.size, 28)
})

test('an h1 element stays the h1 when larger text is on the page', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<h1 style="font:32px Display">Real heading</h1><div style="font:64px Other">Bigger line of text</div>'
    )
  )
  t.is(scale.h1?.size, 32)
})

for (const [name, hidden] of [
  ['a legacy clip', 'clip:rect(0,0,0,0);width:200px;height:40px'],
  ['a clip path', 'clip-path:inset(100%);width:200px;height:40px'],
  [
    'a transparent mask',
    'mask-image:linear-gradient(transparent,transparent);-webkit-mask-image:linear-gradient(transparent,transparent);width:200px;height:40px'
  ],
  ['a filter', 'filter:opacity(0);width:200px;height:40px']
]) {
  test(`a label hidden by ${name} is not a heading`, async t => {
    const { scale } = await readHtml(
      t,
      headingPage(
        `<h1 style="font:48px Display;height:60px"><span style="position:absolute;${hidden}">Acme Corporation</span></h1>`
      )
    )
    t.is(scale.h1, null)
  })
}

test('a label hidden by content visibility is not a heading', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<h1 style="font:48px Display;height:60px"><span style="position:absolute;content-visibility:hidden;width:200px;height:40px">Acme Corporation</span></h1>'
    )
  )
  t.is(scale.h1, null)
})

test('a label inside content visibility hidden is not a heading', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<h1 style="font:48px Display;height:60px"><span style="content-visibility:hidden"><span style="position:absolute;width:200px;height:40px">Acme Corporation</span></span></h1>'
    )
  )
  t.is(scale.h1, null)
})

for (const [name, frames] of [
  ['clip path', 'from{clip-path:inset(0)}to{clip-path:inset(100%)}'],
  ['filter', 'from{filter:opacity(1)}to{filter:opacity(0)}'],
  ['mask', 'from{mask-image:none}to{mask-image:linear-gradient(transparent,transparent)}'],
  ['content visibility', 'from{content-visibility:visible}to{content-visibility:hidden}']
]) {
  test(`a label whose ${name} animation ends hidden is not a heading`, async t => {
    const { scale } = await readHtml(
      t,
      headingPage(
        '<h1 style="font:48px Display;height:60px"><span style="display:inline-block;animation:hide 600s forwards">Acme Corporation</span></h1>',
        `@keyframes hide{${frames}}`
      )
    )
    t.is(scale.h1, null)
  })
}

test('a label whose legacy clip animation ends hidden is not a heading', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<h1 style="font:48px Display;height:60px"><span style="position:absolute;width:200px;height:40px;animation:hide 600s forwards">Acme Corporation</span></h1>',
      '@keyframes hide{from{clip:auto}to{clip:rect(0,0,0,0)}}'
    )
  )
  t.is(scale.h1, null)
})

test('a heading whose clip path animation ends hidden is not a heading', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<h1 style="font:48px Display;animation:hide 600s forwards">Acme Corporation</h1>',
      '@keyframes hide{from{clip-path:inset(0)}to{clip-path:inset(100%)}}'
    )
  )
  t.is(scale.h1, null)
})

test('a heading whose opacity animation ends hidden is not a heading', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<h1 style="font:48px Display;animation:hide 600s forwards">Acme Corporation</h1>',
      '@keyframes hide{from{opacity:1}to{opacity:0}}'
    )
  )
  t.is(scale.h1, null)
})

test('a heading whose visibility animation ends collapsed is not a heading', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<h1 style="font:48px Display;animation:hide 600s forwards">Acme Corporation</h1>',
      '@keyframes hide{from{visibility:visible}to{visibility:collapse}}'
    )
  )
  t.is(scale.h1, null)
})

test('a heading whose opacity animation ends shown is read', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<h1 style="font:48px Display;animation:show 600s forwards">Acme Corporation</h1>',
      '@keyframes show{from{opacity:0}to{opacity:1}}'
    )
  )
  t.is(scale.h1?.size, 48)
})

test('a heading whose visibility animation ends hidden is not a heading', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<h1 style="font:48px Display;animation:hide 600s forwards">Acme Corporation</h1>',
      '@keyframes hide{from{visibility:visible}to{visibility:hidden}}'
    )
  )
  t.is(scale.h1, null)
})

test('a heading whose wrapper visibility animation ends hidden is not a heading', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<h1 style="font:48px Display"><span style="animation:hide 600s forwards"><span>Acme Corporation</span></span></h1>',
      '@keyframes hide{from{visibility:visible}to{visibility:hidden}}'
    )
  )
  t.is(scale.h1, null)
})

test('a heading whose content visibility animation ends shown is read', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<h1 style="font:48px Display;animation:show 600s forwards">Acme Corporation</h1>',
      '@keyframes show{from{content-visibility:hidden}to{content-visibility:visible}}'
    )
  )
  t.is(scale.h1?.size, 48)
})

test('a heading whose visibility animation ends shown is read', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<h1 style="font:48px Display;animation:show 600s forwards">Acme Corporation</h1>',
      '@keyframes show{from{visibility:hidden}to{visibility:visible}}'
    )
  )
  t.is(scale.h1?.size, 48)
})

for (const [name, hidden] of [
  ['sticky overflow hidden', 'display:inline-block;position:sticky;overflow:hidden'],
  ['relative overflow clip', 'display:inline-block;position:relative;overflow:clip'],
  ['overflow scroll', 'display:inline-block;overflow:scroll'],
  ['overflow auto', 'display:inline-block;overflow:auto']
]) {
  test(`a label hidden by ${name} is not a heading`, async t => {
    const { scale } = await readHtml(
      t,
      headingPage(
        `<h1 style="font:48px Display;height:60px"><span style="${hidden};white-space:nowrap;width:1px;height:1px">Acme Corporation</span></h1>`
      )
    )
    t.is(scale.h1, null)
  })
}

for (const overflow of ['scroll', 'auto']) {
  test(`a label one pixel tall with overflow ${overflow} is not a heading`, async t => {
    const { scale } = await readHtml(
      t,
      headingPage(
        `<h1 style="font:48px Display;height:60px"><span style="display:inline-block;overflow-y:${overflow};width:200px;height:1px">Acme Corporation</span></h1>`
      )
    )
    t.is(scale.h1, null)
  })
}

test('a label two pixels wide is still the heading', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<h1 style="font:48px Display;height:60px"><span style="display:inline-block;overflow:hidden;white-space:nowrap;width:2px;height:60px">Acme Corporation</span></h1>'
    )
  )
  t.is(scale.h1?.size, 48)
})

test('a heading whose clip path animation ends shown is read', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<h1 style="font:48px Display;animation:show 600s forwards">Acme Corporation</h1>',
      '@keyframes show{from{clip-path:inset(100%)}to{clip-path:inset(0)}}'
    )
  )
  t.is(scale.h1?.size, 48)
})

test('a heading whose shown text sits in an absolute box is still the h1', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<h1 style="font:48px Display;height:60px"><span style="position:absolute;overflow:hidden;white-space:nowrap;width:8px;height:60px">Visible label that extends past the clip</span></h1>'
    )
  )
  t.is(scale.h1?.size, 48)
})

test('clipped text takes the color of the bottom background layer', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      `<h1 style="font:64px Display;background-image:linear-gradient(transparent,transparent),linear-gradient(transparent,transparent);background-clip:border-box,text;-webkit-background-clip:border-box,text;background-color:#f00;${unfilled}">Bottom color paints</h1>`
    )
  )
  t.is(scale.h1?.size, 64)
})

test('clipped text ignores a color the bottom layer does not clip to the text', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      `<h1 style="font:64px Display;background-image:linear-gradient(transparent,transparent),linear-gradient(transparent,transparent);background-clip:text,border-box;-webkit-background-clip:text,border-box;background-color:#f00;${unfilled}">Top color does not paint</h1>`
    )
  )
  t.is(scale.h1, null)
})

test('a heading with no box is read from the ancestor that paints it', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      `<div style="${gradient};${clipped};${unfilled}"><h1 style="display:contents;font:64px Display">Painted by the parent</h1></div>`
    )
  )
  t.is(scale.h1?.size, 64)
})

test('a heading whose slotted text is visibility hidden is not read', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<h1 style="font:48px Display"><template shadowrootmode="open"><slot style="visibility:hidden"></slot></template>Slotted headline</h1>'
    )
  )
  t.is(scale.h1, null)
})

for (const overflow of ['hidden', 'clip', 'auto', 'scroll']) {
  test(`a label one pixel wide with overflow-x ${overflow} is not a heading`, async t => {
    const { scale } = await readHtml(
      t,
      headingPage(
        `<h1 style="font:48px Display;height:60px"><span style="display:inline-block;overflow-x:${overflow};overflow-y:visible;white-space:nowrap;width:1px;height:60px">Acme Corporation</span></h1>`
      )
    )
    t.is(scale.h1, null)
  })
}

test('text inside content visibility hidden is not the body', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      `<div style="content-visibility:hidden;font:40px HiddenFace;width:400px;height:80px">${LOREM.repeat(
        8
      )}</div>`
    )
  )
  t.is(scale.body?.size, 16)
  t.is(scale.body?.font, 'Body')
})

for (const [name, frames] of [
  ['opacity', 'from{opacity:1}to{opacity:0}'],
  ['visibility', 'from{visibility:visible}to{visibility:hidden}'],
  ['collapsed visibility', 'from{visibility:visible}to{visibility:collapse}']
]) {
  test(`a heading whose child ${name} animation ends hidden is not a heading`, async t => {
    const { scale } = await readHtml(
      t,
      headingPage(
        '<h1 style="font:48px Display"><span style="display:inline-block;animation:hide 600s forwards">Acme Corporation</span></h1>',
        `@keyframes hide{${frames}}`
      )
    )
    t.is(scale.h1, null)
  })
}

for (const overflow of ['hidden', 'clip']) {
  test(`a label one pixel tall with overflow-y ${overflow} is not a heading`, async t => {
    const { scale } = await readHtml(
      t,
      headingPage(
        `<h1 style="font:48px Display;height:60px"><span style="display:inline-block;overflow-x:visible;overflow-y:${overflow};width:200px;height:1px">Acme Corporation</span></h1>`
      )
    )
    t.is(scale.h1, null)
  })
}

test('a heading label after 500 unshown text nodes is not read', async t => {
  const hidden = '<span style="visibility:hidden">x</span>'.repeat(500)
  const { scale } = await readHtml(
    t,
    headingPage(
      `<h1 style="font:48px Display;height:60px">${hidden}<span style="display:inline-block;overflow:hidden;white-space:nowrap;width:2px;height:60px">Acme Corporation</span></h1>`
    )
  )
  t.is(scale.h1, null)
})

test('a heading whose font size animation ends larger is read at that size', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<h1 style="font:16px Display;animation:grow 600s forwards">Acme Corporation</h1>',
      '@keyframes grow{from{font-size:16px}to{font-size:48px}}'
    )
  )
  t.is(scale.h1?.size, 48)
})

test('a heading whose font family animation ends on the shown face is read as that face', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<h1 style="font:48px StartFace;animation:face 600s forwards">Acme Corporation</h1>',
      '@keyframes face{from{font-family:StartFace}to{font-family:Display}}'
    )
  )
  t.is(scale.h1?.font, 'Display')
})

test('a heading whose font weight animation ends bold is read as bold', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<h1 style="font:48px Display;font-weight:400;animation:weight 600s forwards">Acme Corporation</h1>',
      '@keyframes weight{from{font-weight:400}to{font-weight:700}}'
    )
  )
  t.is(scale.h1?.weight, 700)
})

test('a heading whose line height animation ends taller is read at that line height', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<h1 style="font:48px/48px Display;animation:lead 600s forwards">Acme Corporation</h1>',
      '@keyframes lead{from{line-height:48px}to{line-height:72px}}'
    )
  )
  t.is(scale.h1?.lineHeight, 72)
})

test('a heading whose letter spacing animation ends wider is read at that spacing', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<h1 style="font:48px Display;letter-spacing:0;animation:track 600s forwards">Acme Corporation</h1>',
      '@keyframes track{from{letter-spacing:0}to{letter-spacing:4px}}'
    )
  )
  t.is(scale.h1?.letterSpacing, 4)
})

test('a heading whose font animation ends in authored units is read in pixels', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<h1 style="font:16px Display;animation:grow 600s forwards">Acme Corporation</h1>',
      '@keyframes grow{from{font-size:16px}to{font-size:3em;font-weight:bold;line-height:1.5;letter-spacing:0.1em}}'
    )
  )
  t.is(scale.h1?.size, 48)
  t.is(scale.h1?.weight, 700)
  t.is(scale.h1?.lineHeight, 72)
  t.is(scale.h1?.letterSpacing, 4.8)
})

test('a heading takes the font size its ancestor animation ends on', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<div style="font-size:16px;animation:grow 600s forwards"><h1 style="font-size:inherit;font-family:Display;font-weight:400">Acme Corporation</h1></div>',
      '@keyframes grow{from{font-size:16px}to{font-size:48px}}'
    )
  )
  t.is(scale.h1?.size, 48)
})

test('a heading takes the font weight its ancestor animation ends on', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<div style="font-weight:400;animation:weight 600s forwards"><h1 style="font-weight:inherit;font-size:48px;font-family:Display">Acme Corporation</h1></div>',
      '@keyframes weight{from{font-weight:400}to{font-weight:700}}'
    )
  )
  t.is(scale.h1?.weight, 700)
})

test('a heading takes the font family its ancestor animation ends on', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<div style="font-family:StartFace;animation:face 600s forwards"><h1 style="font-size:48px">Acme Corporation</h1></div>',
      '@keyframes face{from{font-family:StartFace}to{font-family:Display}}'
    )
  )
  t.is(scale.h1?.font, 'Display')
})

test('a heading takes the line height its ancestor animation ends on', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<div style="line-height:48px;animation:lead 600s forwards"><h1 style="font-size:48px;font-family:Display;font-weight:400">Acme Corporation</h1></div>',
      '@keyframes lead{from{line-height:48px}to{line-height:72px}}'
    )
  )
  t.is(scale.h1?.lineHeight, 72)
})

test('a heading takes the letter spacing its ancestor animation ends on', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<div style="letter-spacing:0;animation:track 600s forwards"><h1 style="font:48px Display">Acme Corporation</h1></div>',
      '@keyframes track{from{letter-spacing:0}to{letter-spacing:4px}}'
    )
  )
  t.is(scale.h1?.letterSpacing, 4)
})

test('a heading whose normal line height follows an ancestor font size', async t => {
  const settled = await readHtml(
    t,
    headingPage(
      '<div style="font-size:48px"><h1 style="font-family:Display;font-weight:400;line-height:normal">Acme Corporation</h1></div>'
    )
  )
  const animated = await readHtml(
    t,
    headingPage(
      '<div style="font-size:16px;animation:grow 600s forwards"><h1 style="font-family:Display;font-weight:400;line-height:normal">Acme Corporation</h1></div>',
      '@keyframes grow{from{font-size:16px}to{font-size:48px}}'
    )
  )
  t.is(animated.scale.h1?.size, settled.scale.h1?.size)
  t.is(animated.scale.h1?.lineHeight, settled.scale.h1?.lineHeight)
})

test('a heading whose normal line height follows an animated font size', async t => {
  const settled = await readHtml(
    t,
    headingPage(
      '<h1 style="font-family:Display;font-size:48px;font-weight:400;line-height:normal">Acme Corporation</h1>'
    )
  )
  const animated = await readHtml(
    t,
    headingPage(
      '<h1 style="font-family:Display;font-size:16px;font-weight:400;line-height:normal;animation:grow 600s forwards">Acme Corporation</h1>',
      '@keyframes grow{from{font-size:16px}to{font-size:48px}}'
    )
  )
  t.is(animated.scale.h1?.size, 48)
  t.is(animated.scale.h1?.lineHeight, settled.scale.h1?.lineHeight)
})

test('a heading whose text fill animation ends opaque is read', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<h1 style="font:48px Display;-webkit-text-fill-color:transparent;animation:ink 600s forwards">Acme Corporation</h1>',
      '@keyframes ink{from{-webkit-text-fill-color:transparent}to{-webkit-text-fill-color:#111}}'
    )
  )
  t.is(scale.h1?.size, 48)
})

test('a heading whose text fill animation ends transparent is not a heading', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<h1 style="font:48px Display;-webkit-text-fill-color:#111;animation:ink 600s forwards">Acme Corporation</h1>',
      '@keyframes ink{from{-webkit-text-fill-color:#111}to{-webkit-text-fill-color:transparent}}'
    )
  )
  t.is(scale.h1, null)
})
