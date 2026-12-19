'use strict'

const { getBrowserContext } = require('@browserless/test/create')({ timeout: 120000 })
const { default: test } = require('ava')

const readyClipImages = require('../src/page/ready-clip-images')
const createBrand = require('..')
const { runServer } = require('@browserless/test')
const { pageScript } = require('../src/page/script')
const { extractComplete, servePage, EXTRACT_TIMEOUT, LOREM } = require('./_fixture')
const { createReader, headingPage } = require('./_headings')

const { openPage, readHtml } = createReader(getBrowserContext)

const gradient = 'background:linear-gradient(90deg,#f00,#00f)'
const clipped = '-webkit-background-clip:text;background-clip:text'
const opaquePixel =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP4z8DwHwAFAAH/VscvDQAAAABJRU5ErkJggg=='
const unfilled = '-webkit-text-fill-color:transparent'

const h1Of = async (t, markup, styles) => (await readHtml(t, headingPage(markup, styles))).scale.h1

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
      '<h1 style="font:48px Display;height:60px"><span style="display:inline-block;content-visibility:hidden"><span style="position:absolute;width:200px;height:40px">Acme Corporation</span></span></h1>'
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

test('a content visibility hidden box keeps the background it paints', async t => {
  const page = await openPage(t)
  await page.setContent(
    headingPage(
      '<div style="content-visibility:hidden;background:#f00;width:1200px;height:700px">x</div>'
    )
  )
  const { colors } = await createBrand.extract(page, { timeout: EXTRACT_TIMEOUT })
  t.is(colors.background, '#FF0000')
})

test('transparent text revealed by a visibility animation is not a heading', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      `<div style="font:64px Display;${unfilled};animation:show 600s 600s both">Invisible words</div>`,
      '@keyframes show{from{visibility:hidden}to{visibility:visible}}'
    )
  )
  t.is(scale.h1, null)
})

test('reading a heading leaves no style attribute on a hidden ancestor', async t => {
  const { scale, page } = await readHtml(
    t,
    headingPage(
      '<div id="wrapper" class="away"><h1 style="font:48px Display;visibility:visible">Shown inside hidden</h1></div>',
      '.away{visibility:hidden}'
    )
  )
  t.is(scale.h1?.size, 48)
  t.false(await page.evaluate(() => document.getElementById('wrapper').hasAttribute('style')))
})

const openShadow = (t, host, inner) =>
  headingPage(`<${host}><span><template shadowrootmode="open">${inner}</template></span></${host}>`)

test('text in a shadow root inside code is not the headline', async t => {
  const { scale } = await readHtml(
    t,
    openShadow(t, 'pre', '<b style="font:64px Display">Printed source</b>')
  )
  t.is(scale.h1, null)
})

test('text in a shadow root inside a link counts as linked', async t => {
  const { scale } = await readHtml(
    t,
    `<!doctype html><meta charset="utf-8"><p style="font:18px Prose">${'word '.repeat(
      60
    )}</p><a href="/x"><span><template shadowrootmode="open"><b style="font:400 10px Links">${'link '.repeat(
      300
    )}</b></template></span></a>`
  )
  t.is(scale.body?.size, 18)
})

const preloadClipImages = async (t, maxElements, marked) => {
  const page = await openPage(t)
  await page.setContent(
    `<p>first</p><h1 style="${clipped};background-image:url(${opaquePixel})">clipped</h1>`
  )
  if (marked) {
    await page.evaluate(() => {
      globalThis.marker = true
    })
  }
  await page.evaluate(
    pageScript(readyClipImages, { candidatesKey: 'key', documentKey: 'marker', maxElements })
  )
  return page.evaluate(() => globalThis['key:clipImages'] ?? null)
}

test('clip images are preloaded for the marked document', async t => {
  t.deepEqual(await preloadClipImages(t, 100, true), { [opaquePixel]: true })
})

test('clip images leave nothing behind once the extraction is over', async t => {
  t.is(await preloadClipImages(t, 100, false), null)
})

test('clip image preload stops at the element limit', async t => {
  t.deepEqual(await preloadClipImages(t, 1, true), {})
})

const arrows = '→→→→'
const SLOW_IMAGE_MS = 15000

for (const [name, markup] of [
  [
    'a zero sized box that overflows',
    '<div style="width:0;height:0;font:64px Display">Spilled words</div>'
  ],
  [
    'under filters that add up to nothing',
    '<div style="filter:opacity(0.2)"><div style="filter:opacity(0.2)"><h1 style="display:contents;font:56px Display">Acme Corporation</h1></div></div>'
  ],
  [
    'mostly beyond a clipping box',
    `<div style="width:500px;overflow:hidden"><h1 style="font:64px/64px Display;white-space:nowrap;width:max-content"><span>${'Long marquee words '.repeat(
      3
    )}</span></h1></div>`
  ],
  [
    'blank beside see-through words',
    '<h1 style="font:48px Display"><span style="-webkit-text-fill-color:transparent">Acme</span> <img width="20" height="20"> <img width="20" height="20"></h1>'
  ],
  [
    'blank beside pictures',
    '<h1 style="font:48px Display"> <img width="20" height="20"> <img width="20" height="20"> <span style="display:none">Hidden</span></h1>'
  ],
  [
    'clipped to an empty url',
    `<h1 style="font:64px Display;background-image:url('');${clipped};${unfilled}">Nothing paints</h1>`
  ]
]) {
  test(`text ${name} is not the heading`, async t => {
    const { scale } = await readHtml(t, headingPage(markup))
    t.is(scale.h1, null)
  })
}

test('a transparent wrapper with no box hides nothing', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<div style="display:contents;opacity:0"><h1 style="display:contents;font:56px Display">Still painted</h1></div>'
    )
  )
  t.is(scale.h1?.size, 56)
})

test('punctuation with no box counts for its family', async t => {
  const { fonts } = await readHtml(
    t,
    headingPage(`<div style="display:contents;font:64px Arrows">${`${arrows} `.repeat(10)}</div>`)
  )
  t.true(fonts.some(({ family }) => family === 'Arrows'))
})

test('a heading with no letters that an animation shows is read', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      `<h1 style="font:48px Display;animation:show 600s 600s both">${arrows}</h1>`,
      '@keyframes show{from{visibility:hidden}to{visibility:visible}}'
    )
  )
  t.is(scale.h1?.size, 48)
})

test('the first heading with no letters keeps its level', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      `<h2 style="font:32px Display">${arrows}</h2><h2 style="font:64px Display">${arrows}</h2>`
    )
  )
  t.is(scale.h2?.size, 32)
})

test('a large ornament does not set the size of its heading', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<h2 style="font:24px Display">Words here <span style="font-size:64px">→</span></h2>'
    )
  )
  t.is(scale.h2?.size, 24)
})

const leaves = '@keyframes leave{from{content-visibility:visible}to{content-visibility:hidden}}'
const hiddenFace = `<p style="font:40px HiddenFace">${LOREM.repeat(8)}</p>`

for (const [name, markup] of [
  ['its child', `<div style="animation:leave 600s forwards">${hiddenFace}</div>`],
  [
    'its shadow tree',
    `<div style="animation:leave 600s forwards"><template shadowrootmode="open">${hiddenFace}</template></div>`
  ],
  [
    'the text slotted into it',
    `<div><template shadowrootmode="open"><style>${leaves}</style><div style="animation:leave 600s forwards"><slot></slot></div></template>${hiddenFace}</div>`
  ]
]) {
  test(`a box whose content visibility ends hidden gives the body nothing from ${name}`, async t => {
    const { scale } = await readHtml(t, headingPage(markup, leaves))
    t.is(scale.body?.font, 'Body')
  })
}

test('a static hidden ancestor is not probed', async t => {
  const page = await openPage(t)
  await page.setContent(
    headingPage(
      '<div id="wrapper" style="visibility:hidden"><h1 style="font:48px Display;visibility:visible">Shown inside hidden</h1></div>'
    )
  )
  await page.evaluate(() => {
    globalThis.writes = 0
    new window.MutationObserver(records => (globalThis.writes += records.length)).observe(
      document.getElementById('wrapper'),
      { attributes: true }
    )
  })
  await extractComplete(t, page)
  t.is(await page.evaluate(() => globalThis.writes), 0)
})

const rewound = (id, frames) =>
  `<script>const played = document.getElementById('${id}').animate(${frames}, { duration: 1000, fill: 'both' }); played.playbackRate = -1; played.finish()</script>`

test('a rewound ancestor animation does not give its heading the size it left', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      `<div id="wrapper"><h1 style="font-family:Display">Acme Corporation</h1></div>${rewound(
        'wrapper',
        "[{ fontSize: '10px' }, { fontSize: '48px' }]"
      )}`
    )
  )
  t.is(scale.h1?.size, 20)
})

test('a rewound ancestor animation is not held while the line height is measured', async t => {
  const heading = extra =>
    headingPage(
      `<div id="wrapper" style="transform-origin:0 0"><h1 style="font:16px Display;line-height:normal;animation:grow 600s forwards">Acme Corporation</h1></div>${extra}`,
      '@keyframes grow{from{font-size:16px}to{font-size:48px}}'
    )
  const plain = await readHtml(t, heading(''))
  const moved = await readHtml(
    t,
    heading(rewound('wrapper', "[{ transform: 'scale(1)' }, { transform: 'scale(2)' }]"))
  )
  t.is(moved.scale.h1?.lineHeight, plain.scale.h1?.lineHeight)
})

const clipGlobals = page =>
  page
    .mainFrame()
    .isolatedRealm()
    .evaluate(() => Object.keys(globalThis).filter(key => key.endsWith(':clipImages')))

test('an extraction leaves no clip image results on the page', async t => {
  const { page } = await readHtml(t, headingPage('<h1>Acme Corporation</h1>'))
  t.deepEqual(await clipGlobals(page), [])
})

const transparentPng = async (page, width = 8, height = 8) =>
  page.evaluate(
    (width, height) => {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      canvas.getContext('2d')
      return canvas.toDataURL()
    },
    width,
    height
  )

test('text clipped to an image that is still loading is read', async t => {
  const page = await openPage(t)
  const url = await runServer(t, ({ req, res }) => {
    if (req.url === '/slow.png') return setTimeout(() => res.end(), SLOW_IMAGE_MS)
    res.setHeader('content-type', 'text/html')
    res.end(
      headingPage(
        `<h1 style="font:64px Display;background-image:url(/slow.png);${clipped};${unfilled}">Still loading</h1>`
      )
    )
  })
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  const { typography } = await extractComplete(t, page)
  t.is(typography.scale.h1?.size, 64)
})

test('an image that a reveal adds is loaded before the revealed text is judged', async t => {
  const page = await openPage(t)
  const pixels = Buffer.from((await transparentPng(page)).split(',')[1], 'base64')
  const url = await runServer(t, ({ req, res }) => {
    if (req.url === '/clear.png') {
      res.setHeader('content-type', 'image/png')
      res.setHeader('cache-control', 'no-store')
      return res.end(pixels)
    }
    res.setHeader('content-type', 'text/html')
    res.end(
      revealPage(
        `<style>.in.on h2 { background-image: url(/clear.png); ${clipped}; ${unfilled} }</style><section class="in"><h2 style="font:64px Display">Nothing paints these</h2><p>${LOREM}</p></section>`
      )
    )
  })
  await page.goto(url)
  const { typography } = await extractComplete(t, page)
  t.is(typography.scale.h2, null)
})

const preload = async (t, html) => {
  const page = await openPage(t)
  await page.setContent(html)
  await page.evaluate(() => {
    globalThis.marker = true
  })
  await page.evaluate(
    pageScript(readyClipImages, { candidatesKey: 'key', documentKey: 'marker', maxElements: 100 })
  )
  return page.evaluate(() => globalThis['key:clipImages'])
}

const svg = size =>
  `data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' ${size}><rect width='9' height='9'/></svg>`

test('clip images inside a shadow root are preloaded', async t => {
  const results = await preload(
    t,
    `<div><template shadowrootmode="open"><h1 style="${clipped};background-image:url(${opaquePixel})">a</h1></template></div>`
  )
  t.deepEqual(results, { [opaquePixel]: true })
})

test('an animated element that does not clip to text preloads nothing', async t => {
  const results = await preload(
    t,
    `<style>@keyframes f{to{opacity:0.5}}</style><div style="animation:f 600s;background-image:url(${opaquePixel})">a</div>`
  )
  t.deepEqual(results, {})
})

test('an image with no size paints nothing', async t => {
  const empty = svg("width='0' height='0'")
  const results = await preload(
    t,
    `<h1 style="${clipped};background-image:url(&quot;${empty}&quot;)">a</h1>`
  )
  t.deepEqual(Object.values(results), [false])
})

test('an image too large to scan counts as paint', async t => {
  const page = await openPage(t)
  const large = await transparentPng(page, 1001, 1000)
  const results = await preload(t, `<h1 style="${clipped};background-image:url(${large})">a</h1>`)
  t.deepEqual(Object.values(results), [true])
})

test('a cross origin image that cannot be scanned counts as paint', async t => {
  const page = await openPage(t)
  const pixels = Buffer.from((await transparentPng(page)).split(',')[1], 'base64')
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'image/png')
    res.end(pixels)
  })
  const results = await preload(t, `<h1 style="${clipped};background-image:url(${url})">a</h1>`)
  t.deepEqual(Object.values(results), [true])
})

const slotted = (host, frames, text) =>
  `<${host}><template shadowrootmode="open"><style>@keyframes leave{${frames}}</style><div style="animation:leave 600s forwards"><slot></slot></div></template>${text}</${host}>`

const leaving = 'from{content-visibility:visible}to{content-visibility:hidden}'

test('text slotted straight from its host is not the body once its wrapper hides it', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(slotted('div style="font:40px HiddenFace"', leaving, LOREM.repeat(8)))
  )
  t.is(scale.body?.font, 'Body')
})

for (const [name, frames] of [
  ['content visibility', leaving],
  ['opacity', 'from{opacity:1}to{opacity:0}']
]) {
  test(`a heading slotted under a wrapper whose ${name} ends hidden is not read`, async t => {
    const { scale } = await readHtml(
      t,
      headingPage(slotted('h1 style="font:48px Display"', frames, 'Slotted headline'))
    )
    t.is(scale.h1, null)
  })
}

const show = '@keyframes show{from{visibility:hidden}to{visibility:visible}}'

test('a heading beyond the page is not read while it waits to show', async t => {
  t.is(
    await h1Of(
      t,
      '<h1 style="position:absolute;left:-9999px;font:48px Display;animation:show 600s 600s both">Far away</h1>',
      show
    ),
    null
  )
})

test('a fill animation ending on the current color is painted', async t => {
  const h1 = await h1Of(
    t,
    `<h1 style="font:48px Display;color:#111;${unfilled};animation:ink 600s forwards">Acme Corporation</h1>`,
    '@keyframes ink{to{-webkit-text-fill-color:currentcolor}}'
  )
  t.is(h1?.size, 48)
})

test('a font animation that does not fill is read at its last keyframe', async t => {
  const h1 = await h1Of(
    t,
    '<h1 style="font:16px Display;animation:grow 600s">Acme Corporation</h1>',
    '@keyframes grow{to{font-size:48px}}'
  )
  t.is(h1?.size, 48)
})

test('an endless font animation does not fail the extraction', async t => {
  const h1 = await h1Of(
    t,
    '<h1 style="font:16px Display;animation:grow 600s infinite alternate">Acme Corporation</h1>',
    '@keyframes grow{to{font-size:48px}}'
  )
  t.is(h1?.size, 48)
})

test('a visibility transition under way to hidden hides the heading', async t => {
  t.is(
    await h1Of(
      t,
      '<div id="w" style="transition:visibility 600s"><h1 style="font:48px Display">Leaving</h1></div><script>document.body.offsetHeight;document.getElementById("w").style.visibility="hidden"</script>'
    ),
    null
  )
})

for (const [name, url] of [
  ['single quoted', `url('${opaquePixel}')`],
  ['unquoted', `url(${opaquePixel})`]
]) {
  test(`a ${name} image url from a scripted animation paints`, async t => {
    const h1 = await h1Of(
      t,
      `<h1 id="h" style="font:64px Display;${clipped};${unfilled}">Painted at end</h1><script>document.getElementById('h').animate([{ backgroundImage: "${url}" }, { backgroundImage: "${url}" }], { duration: 600000, fill: 'forwards' })</script>`
    )
    t.is(h1?.size, 64)
  })
}

test('text slotted under a boxless wrapper is not hidden by its content visibility', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<div><template shadowrootmode="open"><div style="display:contents;content-visibility:hidden"><slot></slot></div></template><h1 style="font:48px Display">Still painted</h1></div>'
    )
  )
  t.is(scale.h1?.size, 48)
})

test('a heading keeps its wordless text when its own words are hidden in a slot', async t => {
  const h1 = await h1Of(
    t,
    '<h1 style="font:48px Display"><template shadowrootmode="open"><style>@keyframes leave{from{content-visibility:visible}to{content-visibility:hidden}}</style><span>→→→</span><div style="animation:leave 600s forwards"><slot></slot></div></template>Gone words</h1>'
  )
  t.is(h1?.size, 48)
})

for (const [name, animation] of [
  ['a stepped font animation that keeps its end', 'grow 600s steps(1) forwards'],
  ['a stepped font animation that fills both ways', 'grow 600s steps(1) both'],
  ['an endless font animation that fills forwards', 'grow 600s infinite alternate forwards']
]) {
  test(`${name} is read at its end`, async t => {
    const h1 = await h1Of(
      t,
      `<h1 style="font:16px Display;animation:${animation}">Acme Corporation</h1>`,
      '@keyframes grow{to{font-size:48px}}'
    )
    t.is(h1?.size, 48)
  })
}

test('a transition read at its end is left where it was', async t => {
  const { page } = await readHtml(
    t,
    headingPage(
      '<div id="w" style="transition:visibility 600s"><h1 style="font:48px Display">Leaving</h1></div><script>document.body.offsetHeight;document.getElementById("w").style.visibility="hidden"</script>'
    )
  )
  t.true(
    await page.evaluate(() => {
      const [transition] = document.getAnimations()
      return transition.playState === 'running' && transition.currentTime < 60000
    })
  )
})

const hiddenContentBoxes = {
  'a span': words => `<span style="content-visibility:hidden">${words}</span>`,
  'a ruby': words => `<ruby style="content-visibility:hidden">${words}</ruby>`,
  'a table': words => `<table style="content-visibility:hidden"><tr><td>${words}</td></tr></table>`,
  'an inline table': words =>
    `<div style="display:inline-table;content-visibility:hidden">${words}</div>`,
  'a table row': words =>
    `<table><tr style="content-visibility:hidden"><td>${words}</td></tr></table>`,
  'a table row group': words =>
    `<table><tbody style="content-visibility:hidden"><tr><td>${words}</td></tr></tbody></table>`,
  'a table header group': words =>
    `<table><thead style="content-visibility:hidden"><tr><td>${words}</td></tr></thead></table>`,
  'a table footer group': words =>
    `<table><tfoot style="content-visibility:hidden"><tr><td>${words}</td></tr></tfoot></table>`,
  'a ruby text': words => `<ruby><rt style="content-visibility:hidden">${words}</rt></ruby>`
}

for (const [name, box] of Object.entries(hiddenContentBoxes)) {
  test(`${name} paints its text despite content visibility`, async t => {
    const h1 = await h1Of(t, `<h1 style="font:48px Display">${box('Still painted')}</h1>`)
    t.truthy(h1)
  })
}

for (const [name, property, start, end] of [
  ['visibility', 'visibility', 'visibility:hidden', 'visibility:visible'],
  ['color', 'color', 'color:red', 'color:blue'],
  ['font size', 'font-size', 'font-size:10px', 'font-size:40px']
]) {
  test(`reading an ancestor ${name} animation starts no transition`, async t => {
    const { page } = await readHtml(
      t,
      headingPage(
        `<div style="animation:k 600s 600s;${start}"><h1 style="font-family:Display;transition:${property} 600s">Acme Corporation</h1></div>`,
        `@keyframes k{from{${start}}to{${end}}}`
      )
    )
    t.is(
      await page.evaluate(
        () =>
          document.getAnimations().filter(item => item.constructor.name === 'CSSTransition').length
      ),
      0
    )
  })
}

test('a heading that transitions its own visibility is read once its ancestor ends shown', async t => {
  const h1 = await h1Of(
    t,
    '<div style="animation:show 600s 600s both"><h1 style="font:48px Display;transition:visibility 600s">Acme Corporation</h1></div>',
    show
  )
  t.is(h1?.size, 48)
})

test('a heading read while it waits to show brings its font family', async t => {
  const html = headingPage(
    '<h1 style="font:48px Display;animation:show 600s 600s both">Acme Corporation</h1>',
    show
  )
  const { fonts, scale } = await readHtml(t, html)
  t.is(scale.h1?.font, 'Display')
  t.true(fonts.some(({ family }) => family === 'Display'))
})

test('reading an ancestor animation starts no transition inside a shadow root', async t => {
  const { page } = await readHtml(
    t,
    headingPage(
      '<div id="host" style="animation:k 600s 600s;color:red"><template shadowrootmode="open"><h1 style="font-family:Display;transition:color 600s">Acme Corporation</h1></template></div>',
      '@keyframes k{from{color:red}to{color:blue}}'
    )
  )
  t.is(
    await page.evaluate(
      () =>
        document
          .getElementById('host')
          .shadowRoot.getAnimations()
          .filter(item => item.constructor.name === 'CSSTransition').length
    ),
    0
  )
})

test('reading an ancestor animation leaves a transition that was already running', async t => {
  const { page } = await readHtml(
    t,
    headingPage(
      '<p id="p" style="transition:opacity 600s">x</p><div style="animation:show 600s 600s both"><h1 style="font-family:Display">Acme Corporation</h1></div><script>document.body.offsetHeight;document.getElementById("p").style.opacity="0.5"</script>',
      show
    )
  )
  t.is(
    await page.evaluate(
      () => document.getAnimations().filter(item => item.transitionProperty === 'opacity').length
    ),
    1
  )
})

test('reading an ancestor color animation keeps the transition a child is running', async t => {
  const { page } = await readHtml(
    t,
    headingPage(
      '<div id="w" style="color:red;animation:k 600s 600s"><p id="p" style="transition:color 600s">x</p><h1 style="font-family:Display">Acme Corporation</h1></div><script>document.body.offsetHeight;document.getElementById("w").style.color="blue"</script>',
      '@keyframes k{from{color:green}to{color:lime}}'
    )
  )
  t.is(
    await page.evaluate(
      () =>
        document
          .getElementById('p')
          .getAnimations()
          .filter(item => item.playState === 'running').length
    ),
    1
  )
})

test('a heading inheriting an additive font animation reports the line height of its size', async t => {
  const { scale } = await readHtml(
    t,
    headingPage(
      '<div style="font-size:20px;animation:k 600s;animation-composition:add"><h1 style="font-family:Display;font-size:2em;line-height:normal">→</h1></div>',
      '@keyframes k{to{font-size:20px}}'
    )
  )
  t.is(scale.h1?.size, 80)
  t.true(scale.h1.lineHeight < 100)
})
