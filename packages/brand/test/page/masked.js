'use strict'

const { default: test } = require('ava')

const collect = require('../../src/page/collect')
const { MAX_TALLY_ENTRIES, MAX_FAMILY_LENGTH, MAX_FONT_FACES } = require('../../src/limits')
const { openDocument } = require('./_page')

const OPTIONS = {
  candidatesKey: 'probe',
  documentKey: 'probe:document',
  maxElements: 5000,
  maxTallyEntries: MAX_TALLY_ENTRIES,
  maxFamilyLength: MAX_FAMILY_LENGTH,
  maxFontFaces: MAX_FONT_FACES,
  maxVariables: 2000,
  maxVariableLength: 200
}

const layersOf = async (t, body) => {
  const { run } = await openDocument(t, body)
  const { layers } = await run(collect, OPTIONS)
  return layers.filter(layer => layer.dormant)
}

test('a masked box and a faded box of the same tag and width are of different kinds', async t => {
  const layers = await layersOf(
    t,
    `<div style="width:600px;height:200px;opacity:0;background:#E11D48"></div>
    <div style="width:600px;overflow:hidden"><div style="width:600px;height:200px;transform:translateX(100%);background:#2563EB"></div></div>`
  )
  const kinds = layers.map(({ hex, kind, masked }) => [
    hex,
    kind.startsWith('masked:'),
    Boolean(masked)
  ])
  t.deepEqual(kinds, [
    ['#E11D48', false, false],
    ['#2563EB', true, true]
  ])
})

test('only the outermost box a clip hides is a masked root, its masked content is not', async t => {
  const layers = await layersOf(
    t,
    `<div style="overflow:hidden;height:100px"><div style="margin-top:200px;height:100px;background:#2563EB">
      <div style="height:50px;background:#16A34A"><p>Inside</p></div></div></div>`
  )
  t.deepEqual(
    layers.map(({ hex, root }) => [hex, Boolean(root)]),
    [
      ['#2563EB', true],
      ['#16A34A', false]
    ]
  )
})

test('a masked kind tells boxes waiting to rise apart from collapsed boxes and slides beside their frame', async t => {
  const layers = await layersOf(
    t,
    `<div style="width:600px;overflow:hidden;height:100px"><div style="width:600px;height:100px;transform:translateY(110%);background:#2563EB"></div></div>
    <div style="width:600px;overflow:hidden;height:300px"><div style="width:600px;height:300px;transform:translateY(110%);background:#1D4ED8"></div></div>
    <div style="width:600px;overflow:hidden;max-height:0"><div style="width:600px;height:100px;background:#FEF3C7"></div></div>
    <div style="width:600px;overflow:hidden"><div style="display:flex;width:1200px"><div style="flex:0 0 600px;height:100px;background:#FFFFFF"></div><div style="flex:0 0 600px;height:100px;background:#DC2626"></div></div></div>`
  )
  const kindOf = hex => layers.find(layer => layer.hex === hex)?.kind
  t.is(kindOf('#2563EB'), kindOf('#1D4ED8'))
  t.not(kindOf('#2563EB'), kindOf('#FEF3C7'))
  t.not(kindOf('#2563EB'), kindOf('#DC2626'))
  t.not(kindOf('#FEF3C7'), kindOf('#DC2626'))
})

test('a box whose own clip path shows nothing is masked with its content, not faded', async t => {
  const layers = await layersOf(
    t,
    `<div style="clip-path:inset(0 100% 0 0)"><div style="height:200px;background:#0EA5E9">Band</div></div>
    <div style="clip-path:inset(0 0 100% 0);height:200px;background:#7C3AED">Panel</div>`
  )
  const layerOf = hex => layers.find(layer => layer.hex === hex)
  t.true(layerOf('#0EA5E9')?.masked, JSON.stringify(layers))
  t.true(layerOf('#7C3AED')?.masked, JSON.stringify(layers))
  t.true(layerOf('#7C3AED').root)
  t.is(layers.filter(layer => layer.masked && layer.root).length, 2)
})

const PANEL =
  '<div style="clip-path:inset(0 100% 0 0)"><div style="height:200px;background:#7C3AED">Panel</div></div>'

for (const clip of ['inset(0 100% 0 0)', 'inset(50%)', 'circle(0)']) {
  test(`a box with no box collects nothing even when its own clip path, ${clip}, shows nothing`, async t => {
    const collectIn = async body => {
      const { run } = await openDocument(t, body)
      return run(collect, OPTIONS)
    }
    t.deepEqual(
      await collectIn(
        `<div style="display:none;clip-path:${clip}"><div style="height:200px;background:#0EA5E9">Band</div></div>${PANEL}`
      ),
      await collectIn(PANEL)
    )
  })
}

test('a masked box keeps where it peeks out of its clip, and one that shows nothing keeps nothing', async t => {
  const layers = await layersOf(
    t,
    `<div style="position:relative;overflow:hidden;width:400px;height:200px">
      <div style="position:absolute;top:0;left:360px;width:400px;height:200px;background:#0EA5E9"></div>
      <div style="position:absolute;top:0;left:400px;width:400px;height:200px;background:#7C3AED"></div>
    </div>`
  )
  const layerOf = hex => layers.find(layer => layer.hex === hex)
  t.deepEqual(layerOf('#0EA5E9').peek, { left: 360, top: 0, right: 400, bottom: 200 })
  t.is(layerOf('#7C3AED').peek, undefined)
})

test('a transparent box inside a collapsed box is not a masked candidate', async t => {
  const layers = await layersOf(
    t,
    `<div style="overflow:hidden;height:0">
      <div style="height:200px;opacity:0;background:#0EA5E9"></div>
      <div style="height:200px;background:#7C3AED"></div>
    </div>`
  )
  t.deepEqual(
    layers.map(({ hex, masked }) => [hex, Boolean(masked)]),
    [['#7C3AED', true]]
  )
})

test('masked boxes beside a page scroller at different heights are of one kind', async t => {
  const layers = await layersOf(
    t,
    `<div style="overflow-x:hidden;overflow-y:auto;width:400px;height:90vh">
      <div style="position:relative;height:3000px">
        <div style="position:absolute;top:0;left:400px;width:300px;height:200px;background:#0EA5E9"></div>
        <div style="position:absolute;top:1000px;left:400px;width:300px;height:200px;background:#7C3AED"></div>
      </div>
    </div>`
  )
  const kinds = layers.filter(layer => layer.masked).map(layer => layer.kind)
  t.is(kinds.length, 2, JSON.stringify(layers))
  t.is(kinds[0], kinds[1])
})

test('boxes with no box hidden by their own clip path leave the masked roots to boxes that show', async t => {
  const hidden = '<div style="display:none;clip-path:inset(50%)"></div>'.repeat(1000)
  const layers = await layersOf(
    t,
    `${hidden}<div style="overflow:hidden;height:100px"><div style="transform:translateY(110%);height:100px"><p>Rises in</p></div></div>`
  )
  t.deepEqual(
    layers.map(({ hex, masked, root }) => [hex, masked, root]),
    [[null, true, true]]
  )
})

test('a box hidden by its own clip path inside a section whose content is hidden is not masked', async t => {
  const layers = await layersOf(
    t,
    '<div style="content-visibility:hidden;height:200px"><div style="clip-path:inset(0 100% 0 0);height:200px;background:#0EA5E9">Band</div></div>'
  )
  t.deepEqual(layers, [])
})

for (const clip of ['inset(0)', 'inset(0 round 4px)', 'circle(100%)']) {
  test(`a box a legacy clip hides is faded, not wiped, when its own clip path, ${clip}, shows it all`, async t => {
    const layers = await layersOf(
      t,
      `<div style="position:relative"><div style="position:absolute;clip:rect(0 0 0 0);clip-path:${clip};width:200px;height:50px;background:#0EA5E9">Skip to content</div></div>`
    )
    t.deepEqual(
      layers.map(({ hex, masked, wiped, peek }) => [hex, Boolean(masked), Boolean(wiped), peek]),
      [['#0EA5E9', false, false, undefined]]
    )
  })
}

test('a box a legacy clip hides is wiped when its own clip path hides it too', async t => {
  const layers = await layersOf(
    t,
    '<div style="position:relative"><div style="position:absolute;clip:rect(0 0 0 0);clip-path:inset(0 100% 0 0);width:200px;height:50px;background:#0EA5E9">Band</div></div>'
  )
  t.deepEqual(
    layers.map(({ hex, masked, wiped }) => [hex, masked, wiped]),
    [['#0EA5E9', true, true]]
  )
})

test('a display: contents box with a clip path that shows nothing is not wiped, since it has no box to clip', async t => {
  const layers = await layersOf(
    t,
    '<div style="display:contents;clip-path:inset(50%)"><div style="height:200px;background:#0EA5E9">Band</div></div>'
  )
  t.deepEqual(layers, [])
})

const readAfterReveal = async (t, body, reveal, revealArgument) => {
  const { page, run } = await openDocument(t, body)
  const { layers } = await run(collect, OPTIONS)
  const rootIndices = layers.flatMap((layer, index) => (layer.root ? [index] : []))
  await page.evaluate(reveal, revealArgument)
  return run(collect, {
    ...OPTIONS,
    scope: 'revealed',
    revealed: rootIndices,
    unmasked: rootIndices.filter(index => layers[index].masked),
    roots: rootIndices
  })
}

const BUTTON =
  'padding:12px 24px;font:16px Helvetica,sans-serif;color:#FFFFFF;background:#E11D48;border:0'

const controlFills = ({ controls }) => controls.map(({ background }) => background)

test('a control that gains a box as its masked section reveals is read, though the box around it showed and was read first', async t => {
  const revealed = await readAfterReveal(
    t,
    `<style>.late { display: none } .panel.in .late { display: block }</style>
    <div style="overflow:hidden;height:100px"><div class="panel" style="transform:translateY(90%);height:100px">
      <div style="font:16px Helvetica,sans-serif;color:#111111">Lead<button class="late" style="${BUTTON}">Buy</button></div>
    </div></div>`,
    () => {
      const panel = document.querySelector('.panel')
      panel.classList.add('in')
      panel.style.transform = 'none'
    }
  )
  t.deepEqual(controlFills(revealed), ['#E11D48'])
  t.deepEqual(revealed.texts, [['#FFFFFF', 3]])
})

test('a control mostly clipped out of view with its label hidden while its masked section waits is read once revealed, its text included', async t => {
  const revealed = await readAfterReveal(
    t,
    `<div style="overflow:hidden;height:100px"><div class="panel" style="transform:translateY(82%);height:100px">
      <button style="display:block;height:60px;${BUTTON}">Buy</button>
    </div></div>`,
    () => {
      document.querySelector('.panel').style.transform = 'none'
    }
  )
  t.deepEqual(controlFills(revealed), ['#E11D48'])
  t.deepEqual(revealed.texts, [['#FFFFFF', 3]])
})

test('a control mostly clipped out of view with its label showing while its masked section waits is read once revealed, and its text counts once', async t => {
  const body = `<div style="overflow:hidden;height:100px"><div class="panel" style="transform:translateY(80%);height:100px">
    <button style="display:block;height:60px;${BUTTON};padding:0 24px 42px">Buy</button>
  </div></div>`
  const { run } = await openDocument(t, body)
  t.deepEqual((await run(collect, OPTIONS)).texts, [['#FFFFFF', 3]])
  const revealed = await readAfterReveal(t, body, () => {
    document.querySelector('.panel').style.transform = 'none'
  })
  t.deepEqual(controlFills(revealed), ['#E11D48'])
  t.deepEqual(revealed.texts, [])
})

test('visually hidden text a clip path hides is a wiped root that paints nothing and adds no text, even when judged revealed', async t => {
  const body =
    '<p>Lead</p><span style="position:absolute;width:1px;height:1px;clip-path:inset(50%);white-space:nowrap;font:16px Helvetica,sans-serif;color:#111111">Skip to content</span>'
  const { run } = await openDocument(t, body)
  const { layers } = await run(collect, OPTIONS)
  t.deepEqual(
    layers.filter(layer => layer.wiped).map(({ root, hex }) => ({ root, hex })),
    [{ root: true, hex: null }]
  )
  const revealed = await readAfterReveal(t, body, () => {})
  t.deepEqual(revealed.texts, [])
  t.deepEqual(revealed.controls, [])
})

test('a control above the page while its masked section waits beside a page scroller is read once both slide in', async t => {
  const revealed = await readAfterReveal(
    t,
    `<div style="overflow-x:hidden;overflow-y:auto;width:400px;height:90vh">
      <div class="panel" style="transform:translateX(100%);height:200px">
        <button class="raised" style="display:block;transform:translate(-400px,-3000px);${BUTTON}">Buy</button>
      </div>
    </div>`,
    () => {
      document.querySelector('.panel').style.transform = 'none'
      document.querySelector('.raised').style.transform = 'none'
    }
  )
  t.deepEqual(controlFills(revealed), ['#E11D48'])
  t.deepEqual(revealed.texts, [['#FFFFFF', 3]])
})

test('a control that gains a box as its masked section reveals is read, though the box around it was positioned out of a collapsed box and read first', async t => {
  const revealed = await readAfterReveal(
    t,
    `<style>.late { display: none } .panel.in .late { display: block }</style>
    <div style="overflow:hidden;height:100px"><div class="panel" style="position:relative;transform:translateY(90%);height:100px">
      <div style="width:0;height:0;overflow:hidden">
        <div style="position:absolute;top:0;left:0;width:600px;font:16px Helvetica,sans-serif;color:#111111">Lead<button class="late" style="${BUTTON}">Buy</button></div>
      </div>
    </div></div>`,
    () => {
      const panel = document.querySelector('.panel')
      panel.classList.add('in')
      panel.style.transform = 'none'
    }
  )
  t.deepEqual(controlFills(revealed), ['#E11D48'])
  t.deepEqual(revealed.texts, [['#FFFFFF', 3]])
})

test('a control that gains a box inside the shadow tree of a host that showed and was read first is read once its masked section reveals', async t => {
  const { page, run } = await openDocument(
    t,
    `<div style="overflow:hidden;height:100px"><div class="panel" style="transform:translateY(90%);height:100px">
      <div id="host" style="font:16px Helvetica,sans-serif;color:#111111"></div>
    </div></div>`
  )
  await page.evaluate(button => {
    document.getElementById('host').attachShadow({
      mode: 'open'
    }).innerHTML = `<span>Lead</span><button style="display:none;${button}">Buy</button>`
  }, BUTTON)
  const { layers } = await run(collect, OPTIONS)
  const rootIndices = layers.flatMap((layer, index) => (layer.root ? [index] : []))
  await page.evaluate(() => {
    document.getElementById('host').shadowRoot.querySelector('button').style.display =
      'inline-block'
    document.querySelector('.panel').style.transform = 'none'
  })
  const revealed = await run(collect, {
    ...OPTIONS,
    scope: 'revealed',
    revealed: rootIndices,
    unmasked: rootIndices.filter(index => layers[index].masked),
    roots: rootIndices
  })
  t.deepEqual(controlFills(revealed), ['#E11D48'])
  t.deepEqual(revealed.texts, [['#FFFFFF', 3]])
})

test('a faded control positioned out of a collapsed box inside its masked section is read once when both reveal', async t => {
  const revealed = await readAfterReveal(
    t,
    `<div style="overflow:hidden;height:100px"><div class="panel" style="position:relative;transform:translateY(90%);height:100px">
      <div style="width:0;height:0;overflow:hidden">
        <button class="late" style="position:absolute;top:0;left:0;opacity:0;${BUTTON}">Buy</button>
      </div>
    </div></div>`,
    () => {
      document.querySelector('.panel').style.transform = 'none'
      document.querySelector('.late').style.opacity = '1'
    }
  )
  t.deepEqual(
    revealed.controls.map(({ background, count }) => [background, count]),
    [['#E11D48', 1]]
  )
  t.deepEqual(revealed.texts, [['#FFFFFF', 3]])
})

for (const [name, clipper] of Object.entries({
  'a box whose own clip path shows nothing': 'clip-path:inset(0 100% 0 0)',
  'a collapsed box': 'overflow:hidden;height:0'
})) {
  test(`a painted box nested under a transparent box inside ${name} is masked`, async t => {
    const layers = await layersOf(
      t,
      `<div style="${clipper}"><div><div style="height:200px;background:#0EA5E9">Band</div></div></div>`
    )
    t.true(
      layers.some(layer => layer.hex === '#0EA5E9' && layer.masked),
      JSON.stringify(layers)
    )
  })
}

test('a collapsed box offers at most 50 of the boxes under it as masked candidates, nested or not', async t => {
  const box = '<div style="height:20px;background:#0EA5E9"></div>'
  const layers = await layersOf(
    t,
    `<div style="overflow:hidden;height:0">${box.repeat(30)}<div>${box.repeat(30)}</div></div>`
  )
  t.is(layers.filter(layer => layer.hex === '#0EA5E9').length, 49)
})

test('what a section with hidden content holds inside a collapsed box is not a masked candidate', async t => {
  const layers = await layersOf(
    t,
    `<div style="overflow:hidden;height:0">
      <div style="height:200px;background:#7C3AED"></div>
      <div style="content-visibility:hidden;height:200px"><div style="height:100px;background:#16A34A"></div></div>
    </div>`
  )
  t.deepEqual(
    layers.filter(layer => layer.hex).map(({ hex, masked }) => [hex, masked]),
    [['#7C3AED', true]]
  )
})

test('the content of a box whose own clip path shows nothing is wiped with it, the content of a collapsed box is not', async t => {
  const layers = await layersOf(
    t,
    `<div style="clip-path:inset(0 100% 0 0)"><div><div style="height:200px;background:#0EA5E9"></div></div></div>
    <div style="overflow:hidden;height:0"><div style="height:200px;background:#7C3AED"></div></div>`
  )
  t.deepEqual(
    layers.map(({ hex, masked, wiped }) => [hex, masked, Boolean(wiped)]),
    [
      [null, true, true],
      ['#0EA5E9', true, true],
      ['#7C3AED', true, false]
    ]
  )
})

const WIPE_SECTION = `<div class="wipe" style="clip-path:inset(0 100% 0 0);height:200px;background:#0EA5E9">
  <h2 style="font:700 48px Georgia,serif;margin:0">Wiped in</h2>
  <button style="${BUTTON}">Buy</button>
</div>`

const OPENING = [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0)' }]

test('a box an animation wipes in later is read where it ends, and left as the page has it', async t => {
  const { page, run } = await openDocument(t, WIPE_SECTION)
  const { layers } = await run(collect, OPTIONS)
  const roots = layers.flatMap((layer, index) => (layer.root ? [index] : []))
  await page.evaluate(OPENING => {
    document
      .querySelector('.wipe')
      .animate(OPENING, { duration: 1000, delay: 3000, fill: 'forwards' })
  }, OPENING)
  const revealed = await run(collect, {
    ...OPTIONS,
    scope: 'revealed',
    revealed: roots,
    unmasked: roots,
    roots
  })
  t.is(revealed.headings.H2?.size, 48)
  t.deepEqual(controlFills(revealed), ['#E11D48'])
  t.deepEqual(
    await page.evaluate(() => {
      const wipe = document.querySelector('.wipe')
      const [animation] = wipe.getAnimations()
      return [
        window.getComputedStyle(wipe).clipPath,
        animation.playState,
        animation.currentTime < 1000
      ]
    }),
    ['inset(0px 100% 0px 0px)', 'running', true]
  )
})

test('a box an animation wipes in later, with no fill to hold it open, is read just before the animation ends', async t => {
  const { page, run } = await openDocument(t, WIPE_SECTION)
  const { layers } = await run(collect, OPTIONS)
  const roots = layers.flatMap((layer, index) => (layer.root ? [index] : []))
  await page.evaluate(OPENING => {
    document.querySelector('.wipe').animate(OPENING, { duration: 1000, delay: 3000 })
  }, OPENING)
  const revealed = await run(collect, {
    ...OPTIONS,
    scope: 'revealed',
    revealed: roots,
    unmasked: roots,
    roots
  })
  t.is(revealed.headings.H2?.size, 48)
})

const readWipeWith = async (t, animate) => {
  const { page, run } = await openDocument(t, WIPE_SECTION)
  const { layers } = await run(collect, OPTIONS)
  const roots = layers.flatMap((layer, index) => (layer.root ? [index] : []))
  await page.evaluate(animate)
  const revealed = await run(collect, {
    ...OPTIONS,
    scope: 'revealed',
    revealed: roots,
    unmasked: roots,
    roots
  })
  return { page, revealed }
}

test('a box wiped open beside a looping animation is read, the loop left running', async t => {
  const { revealed } = await readWipeWith(t, () => {
    const wipe = document.querySelector('.wipe')
    wipe.style.clipPath = 'inset(0)'
    wipe.querySelector('button').animate([{ opacity: 1 }, { opacity: 0.9 }], {
      duration: 1000,
      iterations: Infinity
    })
  })
  t.is(revealed.headings.H2?.size, 48)
})

test('a box wiped open beside an animation that follows the scroll is read', async t => {
  const { revealed } = await readWipeWith(t, () => {
    const wipe = document.querySelector('.wipe')
    wipe.style.clipPath = 'inset(0)'
    wipe
      .querySelector('button')
      .animate([{ opacity: 1 }, { opacity: 0.9 }], { timeline: new window.ScrollTimeline() })
  })
  t.is(revealed.headings.H2?.size, 48)
})

test('a box wiped open whose finished animations hold it open is read, and they never finish again', async t => {
  const { page, revealed } = await readWipeWith(t, async () => {
    const wipe = document.querySelector('.wipe')
    const animation = wipe.animate([{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0)' }], {
      duration: 10,
      fill: 'forwards'
    })
    await animation.finished
    window.finishes = 0
    animation.addEventListener('finish', () => window.finishes++)
  })
  t.is(revealed.headings.H2?.size, 48)
  await page.evaluate(
    () =>
      new Promise(resolve =>
        window.requestAnimationFrame(() => window.requestAnimationFrame(resolve))
      )
  )
  t.is(await page.evaluate(() => window.finishes), 0)
})

test('a box whose wipe a reversed animation is opening is read as it shows, not where the animation started', async t => {
  const { revealed } = await readWipeWith(t, async () => {
    const wipe = document.querySelector('.wipe')
    wipe.style.clipPath = 'inset(0)'
    const animation = wipe.animate([{ clipPath: 'inset(0)' }, { clipPath: 'inset(0 100% 0 0)' }], {
      duration: 1000,
      fill: 'both'
    })
    animation.currentTime = 300
    animation.reverse()
    await animation.ready
  })
  t.is(revealed.headings.H2?.size, 48)
})

test('a panel a track carries in while the box around it fades out by its end is still read, with the animations around it left as they show', async t => {
  const { page, run } = await openDocument(
    t,
    `<div class="section">
      <div class="frame" style="width:400px;overflow:hidden">
        <div class="track" style="display:flex;width:800px">
          <div style="flex:0 0 400px;height:200px;background:#FFFFFF"></div>
          <div style="flex:0 0 400px;height:200px;background:#0EA5E9">
            <h2 style="font-weight:700;font-family:Georgia,serif;font-size:32px;margin:0">Carried in</h2>
          </div>
        </div>
      </div>
    </div>`
  )
  const { layers } = await run(collect, OPTIONS)
  const roots = layers.flatMap((layer, index) => (layer.root ? [index] : []))
  await page.evaluate(() => {
    const timing = { duration: 1000, delay: 3000, fill: 'forwards' }
    document.querySelector('.section').animate([{ opacity: 1 }, { opacity: 0 }], timing)
    document
      .querySelector('.track')
      .animate([{ transform: 'none' }, { transform: 'translateX(-400px)' }], timing)
  })
  const revealed = await run(collect, {
    ...OPTIONS,
    scope: 'revealed',
    revealed: roots,
    unmasked: roots,
    roots
  })
  t.is(revealed.headings.H2?.size, 32)
  t.deepEqual(
    await page.evaluate(() => {
      const [animation] = document.querySelector('.section').getAnimations()
      return [animation.playState, animation.currentTime < 1000]
    }),
    ['running', true]
  )
})

test('a panel a track carries into view is read with the animations around it at their end, the font size it inherits included, and they are left as the page has them', async t => {
  const { page, run } = await openDocument(
    t,
    `<div class="frame" style="width:400px;overflow:hidden;font-size:16px">
      <div class="track" style="display:flex;width:800px">
        <div style="flex:0 0 400px;height:200px;background:#FFFFFF"></div>
        <div style="flex:0 0 400px;height:200px;background:#0EA5E9">
          <h2 style="font-weight:700;font-family:Georgia,serif;font-size:inherit;margin:0">Carried in</h2>
        </div>
      </div>
    </div>`
  )
  const { layers } = await run(collect, OPTIONS)
  const roots = layers.flatMap((layer, index) => (layer.root ? [index] : []))
  await page.evaluate(() => {
    const timing = { duration: 1000, delay: 3000, fill: 'forwards', easing: 'step-start' }
    document.querySelector('.frame').animate([{ fontSize: '16px' }, { fontSize: '48px' }], timing)
    document
      .querySelector('.track')
      .animate([{ transform: 'none' }, { transform: 'translateX(-400px)' }], timing)
  })
  const revealed = await run(collect, {
    ...OPTIONS,
    scope: 'revealed',
    revealed: roots,
    unmasked: roots,
    roots
  })
  t.is(revealed.headings.H2?.size, 48)
  t.deepEqual(
    await page.evaluate(() =>
      ['.frame', '.track'].map(selector => {
        const [animation] = document.querySelector(selector).getAnimations()
        return [animation.playState, animation.currentTime < 1000]
      })
    ),
    [
      ['running', true],
      ['running', true]
    ]
  )
  t.is(
    await page.evaluate(() => window.getComputedStyle(document.querySelector('h2')).fontSize),
    '16px'
  )
})

const readCarriedPanelWith = async (t, fadeOutSelector) => {
  const { page, run } = await openDocument(
    t,
    `<div class="section">
      <div class="frame" style="width:400px;overflow:hidden;font-size:16px">
        <div class="track" style="display:flex;width:800px">
          <div style="flex:0 0 400px;height:200px;background:#FFFFFF"></div>
          <div class="panel" style="flex:0 0 400px;height:200px;background:#0EA5E9">
            <h2 style="font-weight:700;font-family:Georgia,serif;font-size:inherit;margin:0">Carried in</h2>
          </div>
        </div>
      </div>
    </div>`
  )
  const { layers } = await run(collect, OPTIONS)
  const roots = layers.flatMap((layer, index) => (layer.root ? [index] : []))
  await page.evaluate(fadeOutSelector => {
    const timing = { duration: 1000, delay: 3000, fill: 'forwards', easing: 'step-start' }
    document.querySelector(fadeOutSelector).animate([{ opacity: 1 }, { opacity: 0 }], timing)
    document.querySelector('.frame').animate([{ fontSize: '16px' }, { fontSize: '48px' }], timing)
    document
      .querySelector('.track')
      .animate([{ transform: 'none' }, { transform: 'translateX(-400px)' }], timing)
  }, fadeOutSelector)
  const revealed = await run(collect, {
    ...OPTIONS,
    scope: 'revealed',
    revealed: roots,
    unmasked: roots,
    roots
  })
  const leftAsThePageHasThem = await page.evaluate(() =>
    [...document.querySelectorAll('.section, .frame, .track, .panel')]
      .flatMap(element => element.getAnimations())
      .every(animation => animation.playState === 'running' && animation.currentTime < 1000)
  )
  return { revealed, leftAsThePageHasThem }
}

test('a panel a track carries in while the box around it fades out by its end is read at the font size it inherits by its end, only the fade left as it shows', async t => {
  const { revealed, leftAsThePageHasThem } = await readCarriedPanelWith(t, '.section')
  t.is(revealed.headings.H2?.size, 48)
  t.true(leftAsThePageHasThem)
})

test('a panel a track carries in while the box around it fades in by its end is read at the font size it inherits by its end, whatever order the boxes around it come in', async t => {
  const { page, run } = await openDocument(
    t,
    `<div class="section">
      <div class="frame" style="width:400px;overflow:hidden;font-size:16px">
        <div class="track" style="display:flex;width:800px">
          <div style="flex:0 0 400px;height:200px;background:#FFFFFF"></div>
          <div class="panel" style="flex:0 0 400px;height:200px;background:#0EA5E9">
            <h2 style="font-weight:700;font-family:Georgia,serif;font-size:inherit;margin:0">Carried in</h2>
          </div>
        </div>
      </div>
    </div>`
  )
  const { layers } = await run(collect, OPTIONS)
  const roots = layers.flatMap((layer, index) => (layer.root ? [index] : []))
  await page.evaluate(() => {
    const timing = { duration: 1000, delay: 3000, fill: 'both', easing: 'step-start' }
    document.querySelector('.section').animate([{ opacity: 0 }, { opacity: 1 }], timing)
    document.querySelector('.frame').animate([{ fontSize: '16px' }, { fontSize: '48px' }], timing)
    document
      .querySelector('.track')
      .animate([{ transform: 'none' }, { transform: 'translateX(-400px)' }], timing)
  })
  const revealed = await run(collect, {
    ...OPTIONS,
    scope: 'revealed',
    revealed: roots,
    unmasked: roots,
    roots
  })
  t.is(revealed.headings.H2?.size, 48)
})

test('a panel a track carries in that fades out itself by its end is read as shown, at the font size it inherits by its end', async t => {
  const { revealed, leftAsThePageHasThem } = await readCarriedPanelWith(t, '.panel')
  t.is(revealed.headings.H2?.size, 48)
  t.true(leftAsThePageHasThem)
})

const CLOSING = [{ clipPath: 'inset(0)' }, { clipPath: 'inset(0 100% 0 0)' }]
const GROWING = [{ fontSize: '16px' }, { fontSize: '48px' }]
const LATER_STEP = { duration: 1000, delay: 3000, fill: 'forwards', easing: 'step-start' }

for (const [wiping, growing] of [
  ['inner', 'outer'],
  ['outer', 'inner']
]) {
  test(`a faded section revealed under a box whose wipe closes by its end is read with that wipe left as it shows, the font size it inherits from the ${growing} box at its end`, async t => {
    const revealed = await readAfterReveal(
      t,
      `<div class="outer" style="font-size:16px">
        <div class="inner">
          <div class="faded" style="opacity:0;height:200px;background:#0EA5E9">
            <h2 style="font-weight:700;font-family:Georgia,serif;font-size:inherit;margin:0">Faded in</h2>
          </div>
        </div>
      </div>`,
      ({ wiping, growing, CLOSING, GROWING, LATER_STEP }) => {
        document.querySelector('.faded').style.opacity = '1'
        document.querySelector(`.${wiping}`).animate(CLOSING, LATER_STEP)
        document.querySelector(`.${growing}`).animate(GROWING, LATER_STEP)
      },
      { wiping, growing, CLOSING, GROWING, LATER_STEP }
    )
    t.is(revealed.headings.H2?.size, 48)
  })
}

test('a faded section revealed mostly clipped by a box that grows its font size is read at that font size by its end, the clip it already had not counting against it', async t => {
  const revealed = await readAfterReveal(
    t,
    `<div class="wrapper" style="height:120px;overflow:hidden;font-size:16px">
      <div class="faded" style="opacity:0;height:400px;background:#0EA5E9">
        <h2 style="font-weight:700;font-family:Georgia,serif;font-size:inherit;margin:0">Faded in</h2>
      </div>
    </div>`,
    ({ GROWING, LATER_STEP }) => {
      document.querySelector('.faded').style.opacity = '1'
      document.querySelector('.wrapper').animate(GROWING, LATER_STEP)
    },
    { GROWING, LATER_STEP }
  )
  t.is(revealed.headings.H2?.size, 48)
})

test('a faded section revealed under a box that half fades as it grows its font size is read at that font size by its end, since it still shows', async t => {
  const revealed = await readAfterReveal(
    t,
    `<div class="wrapper" style="font-size:16px">
      <div class="faded" style="opacity:0;height:200px;background:#0EA5E9">
        <h2 style="font-weight:700;font-family:Georgia,serif;font-size:inherit;margin:0">Faded in</h2>
      </div>
    </div>`,
    LATER_STEP => {
      document.querySelector('.faded').style.opacity = '1'
      document.querySelector('.wrapper').animate(
        [
          { opacity: 1, fontSize: '16px' },
          { opacity: 0.5, fontSize: '48px' }
        ],
        LATER_STEP
      )
    },
    LATER_STEP
  )
  t.is(revealed.headings.H2?.size, 48)
})

test('a faded section revealed under a box that half fades as it grows its font size, inside a wipe that opens by its end, is read at that font size by its end', async t => {
  const revealed = await readAfterReveal(
    t,
    `<div class="wipe">
      <div class="wrapper" style="font-size:16px">
        <div class="faded" style="opacity:0;height:200px;background:#0EA5E9">
          <h2 style="font-weight:700;font-family:Georgia,serif;font-size:inherit;margin:0">Faded in</h2>
        </div>
      </div>
    </div>`,
    () => {
      const timing = { duration: 1000, delay: 3000, fill: 'both', easing: 'step-start' }
      document.querySelector('.faded').style.opacity = '1'
      document
        .querySelector('.wipe')
        .animate([{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0)' }], timing)
      document.querySelector('.wrapper').animate(
        [
          { opacity: 1, fontSize: '16px' },
          { opacity: 0.5, fontSize: '48px' }
        ],
        timing
      )
    }
  )
  t.is(revealed.headings.H2?.size, 48)
})

test('a faded section revealed under a box whose CSS animation fades it out as it grows its font size is read as it shows, not at that end', async t => {
  const revealed = await readAfterReveal(
    t,
    `<style>
      @keyframes leave { from { opacity: 1; font-size: 16px } to { opacity: 0; font-size: 48px } }
      .wrapper.leaving { animation: leave 1s step-start 3s forwards }
    </style>
    <div class="wrapper" style="font-size:16px">
      <div class="faded" style="opacity:0;height:200px;background:#0EA5E9">
        <h2 style="font-weight:700;font-family:Georgia,serif;font-size:inherit;margin:0">Faded in</h2>
      </div>
    </div>`,
    () => {
      document.querySelector('.faded').style.opacity = '1'
      document.querySelector('.wrapper').classList.add('leaving')
    }
  )
  t.is(revealed.headings.H2?.size, 16)
})

for (const [ending, style, from, to, size] of [
  ['fades it out through a filter', '', { filter: 'opacity(1)' }, { filter: 'opacity(0)' }, 16],
  [
    'fades it nearly out through a filter',
    '',
    { filter: 'opacity(1)' },
    { filter: 'opacity(0.07)' },
    16
  ],
  [
    'masks it out',
    '',
    { maskImage: 'none' },
    { maskImage: 'linear-gradient(transparent, transparent)' },
    16
  ],
  [
    'clips it away with a legacy clip',
    'position:absolute;width:400px',
    { clip: 'rect(0px, 400px, 200px, 0px)' },
    { clip: 'rect(0px, 0px, 0px, 0px)' },
    16
  ],
  [
    'closes its legacy clip from the side',
    'position:absolute;width:400px',
    { clip: 'rect(0px, 400px, 200px, 0px)' },
    { clip: 'rect(0px, 0px, 200px, 0px)' },
    16
  ],
  [
    'closes its legacy clip from below',
    'position:absolute;width:400px',
    { clip: 'rect(0px, 400px, 200px, 0px)' },
    { clip: 'rect(0px, 400px, 0px, 0px)' },
    16
  ],
  [
    'opens its legacy clip to its own edges',
    'position:absolute;width:400px',
    { clip: 'rect(0px, 400px, 200px, 0px)' },
    { clip: 'rect(0px, auto, auto, 0px)' },
    48
  ],
  [
    'narrows its legacy clip, still open',
    'position:absolute;width:400px',
    { clip: 'rect(0px, 400px, 200px, 0px)' },
    { clip: 'rect(0px, 200px, 200px, 0px)' },
    48
  ],
  ['shrinks it to nothing', '', { transform: 'scale(1)' }, { transform: 'scale(0)' }, 16],
  [
    'shrinks it past reading, still showing all of it',
    '',
    { transform: 'scale(1)' },
    { transform: 'scale(0.005)' },
    16
  ],
  ['fades out with no box of its own', 'display:contents', { opacity: 1 }, { opacity: 0 }, 48]
]) {
  test(`a faded section revealed under a box that ${ending} as it grows its font size is read at ${size}px`, async t => {
    const revealed = await readAfterReveal(
      t,
      `<div class="wrapper" style="font-size:16px;${style}">
        <div class="faded" style="opacity:0;height:200px;background:#0EA5E9">
          <h2 style="font-weight:700;font-family:Georgia,serif;font-size:inherit;margin:0">Faded in</h2>
        </div>
      </div>`,
      ({ from, to, LATER_STEP }) => {
        document.querySelector('.faded').style.opacity = '1'
        document.querySelector('.wrapper').animate(
          [
            { ...from, fontSize: '16px' },
            { ...to, fontSize: '48px' }
          ],
          LATER_STEP
        )
      },
      { from, to, LATER_STEP }
    )
    t.is(revealed.headings.H2?.size, size)
  })
}

test('a faded section holding only a control with no text inside, revealed under a box that shrinks it past reading, is read as it shows', async t => {
  const revealed = await readAfterReveal(
    t,
    `<div class="wrapper">
      <div class="faded" style="opacity:0;height:200px">
        <button aria-label="Buy" style="${BUTTON};width:120px;height:40px"></button>
      </div>
    </div>`,
    ({ LATER_STEP }) => {
      document.querySelector('.faded').style.opacity = '1'
      document
        .querySelector('.wrapper')
        .animate([{ transform: 'scale(1)' }, { transform: 'scale(0.005)' }], LATER_STEP)
    },
    { LATER_STEP }
  )
  t.deepEqual(controlFills(revealed), ['#E11D48'])
})

test('a faded section whose own animation ends with no height, its text overflowing it, revealed under a box that shrinks to nothing as it grows its font size is read as it shows', async t => {
  const revealed = await readAfterReveal(
    t,
    `<div class="wrapper" style="font-size:16px">
      <div class="faded" style="opacity:0;height:200px;background:#0EA5E9">
        <h2 style="font-weight:700;font-family:Georgia,serif;font-size:inherit;margin:0">Faded in</h2>
      </div>
    </div>`,
    ({ LATER_STEP }) => {
      const faded = document.querySelector('.faded')
      faded.style.opacity = '1'
      faded.animate([{ height: '200px' }, { height: '0px' }], LATER_STEP)
      document.querySelector('.wrapper').animate(
        [
          { transform: 'scale(1)', fontSize: '16px' },
          { transform: 'scale(0)', fontSize: '48px' }
        ],
        LATER_STEP
      )
    },
    { LATER_STEP }
  )
  t.is(revealed.headings.H2?.size, 16)
})

for (const [where, inside, host] of [
  ['a box inside it hosts', '<div class="host"></div>', '.host'],
  ['it hosts itself', '', '.faded']
]) {
  test(`a faded section whose own animation ends with no height, its text in an open shadow tree ${where}, revealed under a box that shrinks to nothing as it grows its font size is read as it shows`, async t => {
    const revealed = await readAfterReveal(
      t,
      `<div class="wrapper" style="font-size:16px">
        <div class="faded" style="opacity:0;height:200px;background:#0EA5E9">${inside}</div>
      </div>
      <script>
        document.querySelector('${host}').attachShadow({ mode: 'open' }).innerHTML =
          '<h2 style="font-weight:700;font-family:Georgia,serif;font-size:inherit;margin:0">Faded in</h2>'
      </script>`,
      ({ LATER_STEP }) => {
        const faded = document.querySelector('.faded')
        faded.style.opacity = '1'
        faded.animate([{ height: '200px' }, { height: '0px' }], LATER_STEP)
        document.querySelector('.wrapper').animate(
          [
            { transform: 'scale(1)', fontSize: '16px' },
            { transform: 'scale(0)', fontSize: '48px' }
          ],
          LATER_STEP
        )
      },
      { LATER_STEP }
    )
    t.is(revealed.headings.H2?.size, 16)
  })
}

const LARGE_TEXT = 'position:absolute;top:0;left:0;font:100px Arial'

for (const [hiding, hiddenText, shadow = ''] of [
  ['visibility: hidden', `<span style="${LARGE_TEXT};visibility:hidden">Hidden</span>`],
  ['a box with no opacity', `<span style="${LARGE_TEXT};opacity:0">Hidden</span>`],
  [
    'visibility: hidden on a box with no box of its own',
    `<span style="${LARGE_TEXT}"><span style="display:contents;visibility:hidden">Hidden</span></span>`
  ],
  [
    'a box with no opacity around the slot showing it',
    `<div class="host" style="${LARGE_TEXT}"><span style="display:contents">Hidden</span></div>`,
    '<div style="opacity:0"><slot></slot></div>'
  ],
  [
    'visibility: hidden around the slot showing it',
    `<div class="host" style="${LARGE_TEXT}">Hidden</div>`,
    '<div style="visibility:hidden"><slot></slot></div>'
  ]
]) {
  test(`a faded section holding a control, revealed under a box that shrinks it past reading, is read as it shows though large text hidden by ${hiding} overflows it`, async t => {
    const revealed = await readAfterReveal(
      t,
      `<div class="wrapper">
        <div class="faded" style="opacity:0;height:20px;position:relative">
          <button aria-label="Buy" style="${BUTTON};width:120px;height:40px"></button>
          ${hiddenText}
        </div>
      </div>
      <script>
        const host = document.querySelector('.host')
        if (host) host.attachShadow({ mode: 'open' }).innerHTML = '${shadow}'
      </script>`,
      ({ LATER_STEP }) => {
        document.querySelector('.faded').style.opacity = '1'
        document
          .querySelector('.wrapper')
          .animate([{ transform: 'scale(1)' }, { transform: 'scale(0.1)' }], LATER_STEP)
      },
      { LATER_STEP }
    )
    t.deepEqual(controlFills(revealed), ['#E11D48'])
  })
}

for (const [shown, shadow] of [
  ['text', 'Note'],
  ['a slot showing its fallback', '<slot>Note</slot>']
]) {
  test(`a faded section whose own animation ends with no height, with ${shown} right inside an open shadow tree, revealed under a box that grows its font size is read at that end`, async t => {
    const revealed = await readAfterReveal(
      t,
      `<div class="wrapper" style="font-size:16px">
        <div class="faded" style="opacity:0;height:200px;background:#0EA5E9">
          <div class="host"></div>
          <h2 style="font-weight:700;font-family:Georgia,serif;font-size:inherit;margin:0">Faded in</h2>
        </div>
      </div>
      <script>
        document.querySelector('.host').attachShadow({ mode: 'open' }).innerHTML = '${shadow}'
      </script>`,
      ({ LATER_STEP }) => {
        const faded = document.querySelector('.faded')
        faded.style.opacity = '1'
        faded.animate([{ height: '200px' }, { height: '0px' }], LATER_STEP)
        document
          .querySelector('.wrapper')
          .animate([{ fontSize: '16px' }, { fontSize: '48px' }], LATER_STEP)
      },
      { LATER_STEP }
    )
    t.is(revealed.headings.H2?.size, 48)
  })
}

for (const [holder, inside, shadow] of [
  [
    'a box with no box of its own',
    '<h2 style="font-weight:700;font-family:Georgia,serif;font-size:inherit;margin:0"><span style="display:contents">Faded in</span></h2>',
    ''
  ],
  [
    'a slot showing its fallback',
    '<div class="host"></div>',
    '<h2 style="font-weight:700;font-family:Georgia,serif;font-size:inherit;margin:0"><slot>Faded in</slot></h2>'
  ]
]) {
  test(`a faded section whose own animation ends with no height, its text inside ${holder}, revealed under a box that shrinks to nothing as it grows its font size is read as it shows`, async t => {
    const revealed = await readAfterReveal(
      t,
      `<div class="wrapper" style="font-size:16px">
        <div class="faded" style="opacity:0;height:200px;background:#0EA5E9">${inside}</div>
      </div>
      <script>
        const host = document.querySelector('.host')
        if (host) host.attachShadow({ mode: 'open' }).innerHTML = ${JSON.stringify(shadow)}
      </script>`,
      ({ LATER_STEP }) => {
        const faded = document.querySelector('.faded')
        faded.style.opacity = '1'
        faded.animate([{ height: '200px' }, { height: '0px' }], LATER_STEP)
        document.querySelector('.wrapper').animate(
          [
            { transform: 'scale(1)', fontSize: '16px' },
            { transform: 'scale(0)', fontSize: '48px' }
          ],
          LATER_STEP
        )
      },
      { LATER_STEP }
    )
    t.is(revealed.headings.H2?.size, 16)
  })
}

test('a faded section whose own animation ends with no height is judged by its box alone once its readable text sits past the text scan limit', async t => {
  const revealed = await readAfterReveal(
    t,
    `<div class="wrapper" style="font-size:16px">
      <div class="faded" style="opacity:0;height:200px;background:#0EA5E9">
        <div style="font-size:1px;line-height:1px">${'<span>x</span>'.repeat(600)}</div>
        <h2 style="font-weight:700;font-family:Georgia,serif;font-size:inherit;margin:0">Faded in</h2>
      </div>
    </div>`,
    ({ LATER_STEP }) => {
      const faded = document.querySelector('.faded')
      faded.style.opacity = '1'
      faded.animate([{ height: '200px' }, { height: '0px' }], LATER_STEP)
      document.querySelector('.wrapper').animate(
        [
          { transform: 'scale(1)', fontSize: '16px' },
          { transform: 'scale(0)', fontSize: '48px' }
        ],
        LATER_STEP
      )
    },
    { LATER_STEP }
  )
  t.is(revealed.headings.H2, undefined)
})

test('a faded section whose own animation ends with no height, its text overflowing it, revealed under a box that grows its font size is read at that end', async t => {
  const revealed = await readAfterReveal(
    t,
    `<div class="wrapper" style="font-size:16px">
      <div class="faded" style="opacity:0;height:200px;background:#0EA5E9">
        <h2 style="font-weight:700;font-family:Georgia,serif;font-size:inherit;margin:0">Faded in</h2>
      </div>
    </div>`,
    ({ LATER_STEP }) => {
      const faded = document.querySelector('.faded')
      faded.style.opacity = '1'
      faded.animate([{ height: '200px' }, { height: '0px' }], LATER_STEP)
      document
        .querySelector('.wrapper')
        .animate([{ fontSize: '16px' }, { fontSize: '48px' }], LATER_STEP)
    },
    { LATER_STEP }
  )
  t.is(revealed.headings.H2?.size, 48)
})

test('a faded section revealed under a box whose legacy clip closes linearly as it grows its font size is read at 16px, the clip nearly closed where the read stops it', async t => {
  const revealed = await readAfterReveal(
    t,
    `<div class="wrapper" style="font-size:16px;position:absolute;width:400px">
      <div class="faded" style="opacity:0;height:200px;background:#0EA5E9">
        <h2 style="font-weight:700;font-family:Georgia,serif;font-size:inherit;margin:0">Faded in</h2>
      </div>
    </div>`,
    () => {
      document.querySelector('.faded').style.opacity = '1'
      document.querySelector('.wrapper').animate(
        [
          { clip: 'rect(0px, 400px, 200px, 0px)', fontSize: '16px' },
          { clip: 'rect(0px, 0px, 0px, 0px)', fontSize: '48px' }
        ],
        { duration: 1000, delay: 3000, fill: 'forwards', easing: 'linear' }
      )
    }
  )
  t.is(revealed.headings.H2?.size, 16)
})

test('a panel a track carries in, read as if nothing around it clipped it, is read with a filtered CSS wipe that closes around it by its end at its end, the font size it inherits included', async t => {
  const { page, run } = await openDocument(
    t,
    `<style>
      @keyframes close { from { clip-path: inset(0); font-size: 16px } to { clip-path: inset(0 100% 0 0); font-size: 48px } }
      .wipe.closing { animation: close 1s step-start 3s forwards }
    </style>
    <div class="wipe" style="font-size:16px;filter:saturate(1.2)">
      <div class="frame" style="width:400px;overflow:hidden">
        <div class="track" style="display:flex;width:800px">
          <div style="flex:0 0 400px;height:200px;background:#FFFFFF"></div>
          <div style="flex:0 0 400px;height:200px;background:#0EA5E9">
            <h2 style="font-weight:700;font-family:Georgia,serif;font-size:inherit;margin:0">Carried in</h2>
          </div>
        </div>
      </div>
    </div>`
  )
  const { layers } = await run(collect, OPTIONS)
  const roots = layers.flatMap((layer, index) => (layer.root ? [index] : []))
  await page.evaluate(LATER_STEP => {
    document.querySelector('.wipe').classList.add('closing')
    document
      .querySelector('.track')
      .animate([{ transform: 'none' }, { transform: 'translateX(-400px)' }], LATER_STEP)
  }, LATER_STEP)
  const revealed = await run(collect, {
    ...OPTIONS,
    scope: 'revealed',
    revealed: roots,
    unmasked: roots,
    roots
  })
  t.is(revealed.headings.H2?.size, 48)
})

test('a panel a track carries in, read as if nothing around it clipped it, is read with a wipe that closes around it by its end at its end, the font size it inherits included', async t => {
  const { page, run } = await openDocument(
    t,
    `<div class="wipe" style="font-size:16px">
      <div class="frame" style="width:400px;overflow:hidden">
        <div class="track" style="display:flex;width:800px">
          <div style="flex:0 0 400px;height:200px;background:#FFFFFF"></div>
          <div style="flex:0 0 400px;height:200px;background:#0EA5E9">
            <h2 style="font-weight:700;font-family:Georgia,serif;font-size:inherit;margin:0">Carried in</h2>
          </div>
        </div>
      </div>
    </div>`
  )
  const { layers } = await run(collect, OPTIONS)
  const roots = layers.flatMap((layer, index) => (layer.root ? [index] : []))
  await page.evaluate(LATER_STEP => {
    document.querySelector('.wipe').animate(
      [
        { clipPath: 'inset(0)', fontSize: '16px' },
        { clipPath: 'inset(0 100% 0 0)', fontSize: '48px' }
      ],
      LATER_STEP
    )
    document
      .querySelector('.track')
      .animate([{ transform: 'none' }, { transform: 'translateX(-400px)' }], LATER_STEP)
  }, LATER_STEP)
  const revealed = await run(collect, {
    ...OPTIONS,
    scope: 'revealed',
    revealed: roots,
    unmasked: roots,
    roots
  })
  t.is(revealed.headings.H2?.size, 48)
})

const sideBySide = around => `<div class="wipe" style="display:flex;width:800px">
    <div class="faded" style="opacity:0;flex:0 0 400px;height:200px;background:#FFFFFF">
      <p style="font:16px Georgia,serif;margin:0">Left side</p>
    </div>
    <div style="flex:0 0 400px;opacity:${around}">
      <div class="faded" style="opacity:0;height:200px;background:#0EA5E9">
        <h2 style="font:700 32px Georgia,serif;margin:0">Right side</h2>
      </div>
    </div>
  </div>`

const revealSideBySideUnder = ending => {
  for (const faded of document.querySelectorAll('.faded')) faded.style.opacity = '1'
  document.querySelector('.wipe').animate([{}, ending], {
    duration: 1000,
    delay: 3000,
    fill: 'forwards',
    easing: 'step-start'
  })
}

test('the second of two faded sections revealed side by side is read without the end of a wipe around both that the first kept and that clips the second away', async t => {
  const revealed = await readAfterReveal(t, sideBySide(1), revealSideBySideUnder, {
    clipPath: 'inset(0 50% 0 0)'
  })
  t.is(revealed.headings.H2?.size, 32)
})

test('the second of two faded sections revealed side by side is read without the end of a fade around both that the first kept and that fades the second out', async t => {
  const revealed = await readAfterReveal(t, sideBySide(0.1), revealSideBySideUnder, {
    opacity: 0.2
  })
  t.is(revealed.headings.H2?.size, 32)
})

test('boxless text read before its section reveals is not counted again', async t => {
  const revealed = await readAfterReveal(
    t,
    `<div style="overflow:hidden;height:100px"><div class="panel" style="transform:translateY(80%);height:100px;background:#0EA5E9">
      <h1 style="display:contents;font:12px/14px Helvetica,sans-serif;color:#111111">Boxless</h1>
    </div></div>`,
    () => {
      document.querySelector('.panel').style.transform = 'none'
    }
  )
  t.deepEqual(revealed.families, [])
})

test('the sliver of a masked text that pokes into view is not counted', async t => {
  const { run } = await openDocument(
    t,
    `<div style="width:200px;overflow:hidden"><div style="white-space:nowrap;width:max-content;font:64px Helvetica,sans-serif;color:#111111">${'Long marquee words '.repeat(
      200
    )}</div></div>`
  )
  const { families } = await run(collect, OPTIONS)
  t.deepEqual(families, [])
})

test('boxless text that has painted nothing yet is still counted once its section reveals', async t => {
  const revealed = await readAfterReveal(
    t,
    `<div style="overflow:hidden;height:100px"><div class="panel" style="transform:translateY(100%);height:100px;background:#0EA5E9">
      <style>@keyframes show{from{visibility:hidden}to{visibility:visible}}</style><h1 style="display:contents;animation:show 600s 600s both;font:12px/14px Helvetica,sans-serif;color:#111111">Boxless</h1>
    </div></div>`,
    () => {
      document.querySelector('.panel').style.transform = 'none'
      document.querySelector('h1').style.animation = 'none'
    }
  )
  t.deepEqual(revealed.families, [['Helvetica, sans-serif', 7]])
})

test('a label clipped away inside a revealed section does not make its heading', async t => {
  const revealed = await readAfterReveal(
    t,
    `<div style="overflow:hidden;height:100px"><div class="panel" style="transform:translateY(100%);height:100px;background:#0EA5E9">
      <h1 style="height:20px;margin:0;font:12px/14px Helvetica,sans-serif"><span style="position:absolute;width:200px;height:40px;clip:rect(0,0,0,0)">Screen reader label</span></h1>
    </div></div>`,
    () => {
      document.querySelector('.panel').style.transform = 'none'
    }
  )
  t.deepEqual(revealed.headings, {})
})

test('a masked box that hides its content gives no border while it peeks into view', async t => {
  const { run } = await openDocument(
    t,
    '<div style="overflow:hidden;height:100px"><div style="transform:translateY(90%);height:100px;background:#0EA5E9;border:2px solid #E11D48;content-visibility:hidden">Band</div></div>'
  )
  const { borders, layers } = await run(collect, OPTIONS)
  t.deepEqual(borders, [])
  t.is(layers.length, 1)
})

test('a masked box that is hidden to the end gives no border', async t => {
  const { run } = await openDocument(
    t,
    '<div style="overflow:hidden;height:100px"><div style="transform:translateY(90%);height:100px;background:#0EA5E9;border:2px solid #E11D48;opacity:0">Band</div></div>'
  )
  const { borders } = await run(collect, OPTIONS)
  t.deepEqual(borders, [])
})

test('a span that stays transparent inside a revealed section does not make its heading', async t => {
  const { page, run } = await openDocument(
    t,
    `<div style="overflow:hidden;height:100px"><div class="panel" style="transform:translateY(100%);height:100px;background:#0EA5E9">
      <h1 style="margin:0;font:12px/14px Helvetica,sans-serif;color:#111111"><span style="opacity:0">Never shown</span></h1>
    </div></div>`
  )
  const { layers } = await run(collect, OPTIONS)
  const panel = layers.findIndex(layer => layer.hex === '#0EA5E9')
  await page.evaluate(() => {
    document.querySelector('.panel').style.transform = 'none'
  })
  const revealed = await run(collect, {
    ...OPTIONS,
    scope: 'revealed',
    revealed: [panel],
    unmasked: [panel],
    roots: [panel]
  })
  t.deepEqual(revealed.headings, {})
})
