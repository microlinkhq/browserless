'use strict'

const { default: test } = require('ava')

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
