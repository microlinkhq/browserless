'use strict'

const { default: test } = require('ava')

const collect = require('../../src/page/collect')
const { MAX_TALLY_ENTRIES, MAX_FAMILY_LENGTH, MAX_FONT_FACES } = require('../../src/limits')
const { openDocument, screenshotOf } = require('./_page')

const PROBE = '#E11D48'
const BLANK = '#FFFFFF'
const probe = 'id="probe" style="width:60px;height:60px;background:#E11D48"'

const CLIPS = {
  'a body that clips while the root shows its overflow': {
    head: '<style>body { overflow:hidden; height:100px }</style>',
    body: `<div style="height:300px"></div><div ${probe}></div>`
  },
  'a body that clips inside a root that clips': {
    head: '<style>html { overflow:hidden } body { overflow:hidden; height:100px }</style>',
    body: `<div style="height:300px"></div><div ${probe}></div>`
  },
  'a body that clips inside a root that clips only sideways': {
    head: '<style>html { overflow-x:hidden } body { overflow:hidden; height:100px }</style>',
    body: `<div style="height:300px"></div><div ${probe}></div>`
  },
  'a body that clips inside a root that clips only vertically': {
    head: '<style>html { overflow-y:hidden } body { overflow:hidden; height:100px }</style>',
    body: `<div style="height:300px"></div><div ${probe}></div>`
  },
  'a box that clips only sideways, with the content beside it': {
    body: `<div style="width:100px;overflow-x:clip"><div style="margin-left:150px;width:60px"><div ${probe}></div></div></div>`
  },
  'a box that clips only vertically, with the content beside it': {
    body: `<div style="width:100px;height:100px;overflow-y:clip"><div style="margin-left:150px;width:60px"><div ${probe}></div></div></div>`
  },
  'a circle placed by calc away from the content': {
    body: `<div style="width:200px;height:200px;clip-path:circle(30px at calc(100% - 30px) 30px)"><div ${probe}></div></div>`
  },
  'a circle placed by calc over the content': {
    body: `<div style="width:200px;height:200px;clip-path:circle(40px at calc(10% + 10px) 30px)"><div ${probe}></div></div>`
  },
  'an inset by calc that cuts the content away': {
    body: `<div style="width:200px;height:200px;clip-path:inset(0 0 0 calc(50% + 10px))"><div ${probe}></div></div>`
  },
  'a polygon placed by calc away from the content': {
    body: `<div style="width:200px;height:200px;clip-path:polygon(calc(50% + 10px) 0, 100% 0, 100% 100%, calc(50% + 10px) 100%)"><div ${probe}></div></div>`
  },
  'a circle at the corner of the content': {
    body: `<div style="width:200px;height:200px;clip-path:circle(30px at 0 0)"><div ${probe}></div></div>`
  }
}

test('content is clipped out exactly when it is not painted', async t => {
  const mismatches = []
  for (const [name, { head = '', body }] of Object.entries(CLIPS)) {
    const { page, run } = await openDocument(t, body, head)
    const { clipped, center } = await run(
      (options, { createPaint, createClip }) => {
        const element = document.getElementById('probe')
        const rect = element.getBoundingClientRect()
        const { isClippedOut } = createClip(options, createPaint())
        return {
          clipped: isClippedOut(element, window.getComputedStyle(element), rect),
          center: [rect.left + rect.width / 2, rect.top + rect.height / 2]
        }
      },
      { documentKey: 'probe' }
    )
    const blank = (await screenshotOf(page))(...center, [PROBE, BLANK]) === BLANK
    if (clipped !== blank) mismatches.push({ name, clipped, blank })
  }
  t.deepEqual(mismatches, [])
})

const LINES = shown =>
  `<h2 id="heading" style="font-size:40px;margin:0">${[0, 1, 2, 3]
    .map(
      index =>
        `<span style="display:block;overflow:hidden"><span style="display:block;transform:translateY(${
          index < shown ? 0 : 110
        }%)">Line ${index}</span></span>`
    )
    .join('')}</h2>`

test('a heading keeps its text when only masks inside it hide its lines, not when a clip around it does', async t => {
  const painted = []
  for (const body of [
    LINES(0),
    LINES(4),
    `<div style="overflow:hidden;height:0">${LINES(4)}</div>`,
    `<div style="overflow:hidden;height:200px"><div style="transform:translateY(110%)">${LINES(
      4
    )}</div></div>`
  ]) {
    const { run } = await openDocument(t, body)
    painted.push(
      await run(
        (options, { createPaint, createClip }) =>
          createClip(options, createPaint()).hasPaintedText(document.getElementById('heading')),
        { documentKey: 'probe' }
      )
    )
  }
  t.deepEqual(painted, [true, true, false, false])
})

test('only what is laid out and clipped inside an element clips through it', async t => {
  const { run } = await openDocument(
    t,
    `<div id="frame" style="position:relative"><div id="root" style="overflow:hidden">
      <p id="inner">Inside</p>
      <div id="escaped" style="position:absolute;top:0">Escaped to the frame</div>
      <div id="fixed" style="position:fixed;top:0">Fixed</div>
    </div></div>`
  )
  const through = await run(
    (options, { createPaint, createClip }) => {
      const { clipsThrough } = createClip(options, createPaint())
      const root = document.getElementById('root')
      return ['inner', 'escaped', 'fixed'].map(id =>
        clipsThrough(document.getElementById(id), root)
      )
    },
    { documentKey: 'probe' }
  )
  t.deepEqual(through, [true, false, false])
})

const UNMASKED_TEXT = 'margin:0;white-space:nowrap;font:16px monospace'

test('an unmasked element is clipped by nothing around it, and by its own clip', async t => {
  const { run } = await openDocument(
    t,
    `<div style="width:100px;overflow:hidden"><div id="root" style="width:300px;margin-left:200px;overflow:hidden">
      <p id="text" style="${UNMASKED_TEXT}">${'Moved out of view '.repeat(3)}</p></div></div>
    <p id="control" style="${UNMASKED_TEXT}">${'Moved out of view '.repeat(3)}</p>`
  )
  const { clipped, unmasked, control, textWidth } = await run(
    (options, { createPaint, createClip }) => {
      const root = document.getElementById('root')
      const text = document.getElementById('text')
      const range = document.createRange()
      range.selectNodeContents(text)
      const paint = createPaint()
      const unmaskedClip = createClip({ ...options, unmasked: new Set([root]) }, paint)
      return {
        clipped: createClip(options, paint).paintedTextLength(text),
        unmasked: unmaskedClip.paintedTextLength(text),
        control: unmaskedClip.paintedTextLength(document.getElementById('control')),
        textWidth: range.getBoundingClientRect().width
      }
    },
    { documentKey: 'probe' }
  )
  t.true(textWidth > 300)
  t.is(clipped, 0)
  t.true(unmasked > 0)
  t.true(unmasked < control, JSON.stringify({ unmasked, control }))
})

const paintedText = async (t, body) => {
  const { run } = await openDocument(t, body)
  return run(
    (options, { createPaint, createClip }) =>
      createClip(options, createPaint()).hasPaintedText(document.getElementById('heading')),
    { documentKey: 'probe' }
  )
}

const HIDDEN = 'position:relative;top:-5000px'

test('a heading whose only text on the canvas is blank has no painted text', async t => {
  t.false(
    await paintedText(
      t,
      `<h2 id="heading" style="white-space:pre;margin:0">${' '.repeat(
        60
      )}<span style="${HIDDEN}">Hi</span></h2>`
    )
  )
})

const JUDGED_TEXT_NODES = 50

test('a heading is judged by its first 50 text nodes', async t => {
  const shown = '<span>a</span>'.repeat(JUDGED_TEXT_NODES)
  const hidden = `<span style="${HIDDEN}">${'x'.repeat(400)}</span>`.repeat(10)
  t.true(await paintedText(t, `<h2 id="heading" style="margin:0">${shown}${hidden}</h2>`))
})

test('a heading is judged by its text, however many blank text nodes come before it', async t => {
  const { run } = await openDocument(t, '<h2 id="heading" style="margin:0"></h2>')
  const painted = await run(
    ({ blankNodes, documentKey }, { createPaint, createClip }) => {
      const heading = document.getElementById('heading')
      for (let index = 0; index < blankNodes; index++) {
        heading.appendChild(document.createTextNode(' '))
      }
      heading.appendChild(document.createTextNode('Title'))
      return createClip({ documentKey }, createPaint()).hasPaintedText(heading)
    },
    { blankNodes: JUDGED_TEXT_NODES + 10, documentKey: 'probe' }
  )
  t.true(painted)
})

const SCANNED_TEXT_NODES = 500

const titleAfterHiddenNodes = count =>
  `<h2 id="heading" style="margin:0;font:32px Georgia,serif;color:#111111">${'<span style="display:none">x</span>'.repeat(
    count
  )}Title</h2>`

test('a heading is judged by the text nodes that render, however many hidden ones come before them', async t => {
  t.true(await paintedText(t, titleAfterHiddenNodes(JUDGED_TEXT_NODES + 10)))
})

test('a heading is judged within its first 500 text nodes, whether they render or not', async t => {
  t.false(await paintedText(t, titleAfterHiddenNodes(SCANNED_TEXT_NODES)))
  t.true(await paintedText(t, titleAfterHiddenNodes(SCANNED_TEXT_NODES - 1)))
})

test('the style of a heading whose title follows many hidden text nodes is read', async t => {
  const { run } = await openDocument(t, titleAfterHiddenNodes(JUDGED_TEXT_NODES + 10))
  const { headings } = await run(collect, {
    candidatesKey: 'probe',
    documentKey: 'probe:document',
    maxElements: 5000,
    maxTallyEntries: MAX_TALLY_ENTRIES,
    maxFamilyLength: MAX_FAMILY_LENGTH,
    maxFontFaces: MAX_FONT_FACES,
    maxVariables: 2000,
    maxVariableLength: 200
  })
  t.is(headings.H2?.size, 32, JSON.stringify(headings))
})
