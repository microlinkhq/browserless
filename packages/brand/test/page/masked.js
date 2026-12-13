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

test('a masked box waits alone only when it is translated by itself, fits its clip and is all its clip holds', async t => {
  const layers = await layersOf(
    t,
    `<div style="width:600px;overflow:hidden;height:100px"><div style="width:600px;height:100px;transform:translateY(110%);background:#2563EB"></div></div>
    <div style="width:600px;overflow:hidden"><div style="display:flex;width:1800px;transform:translateX(-600px)">
      <div style="flex:0 0 600px;height:100px;background:#16A34A"></div><div style="flex:0 0 600px;height:100px;background:#FFFFFF"></div><div style="flex:0 0 600px;height:100px;background:#DC2626"></div></div></div>
    <div style="width:600px;overflow:hidden"><div style="display:flex;background:#9333EA;transform:translateX(-95%)">
      <div style="flex:0 0 600px;height:100px"></div><div style="flex:0 0 600px;height:100px"></div></div></div>
    <div style="width:600px;overflow:hidden;display:grid"><div style="grid-area:1/1;height:200px;background:#CBD5E1"></div>
      <div style="grid-area:1/1;align-self:end;height:80px;background:#0F172A;transform:translateY(100%)"></div></div>
    <div style="width:600px;overflow:hidden;max-height:0"><div style="width:600px;height:100px;background:#FEF3C7"></div></div>`
  )
  const traitsOf = hex => {
    const { movesAlone, soleInClip } = layers.find(layer => layer.hex === hex)
    return [movesAlone, soleInClip]
  }
  t.deepEqual(traitsOf('#2563EB'), [true, true])
  t.deepEqual(traitsOf('#16A34A'), [false, false])
  t.deepEqual(traitsOf('#9333EA'), [false, false])
  t.deepEqual(traitsOf('#0F172A'), [true, false])
  t.deepEqual(traitsOf('#FEF3C7'), [false, false])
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
  t.true(layerOf('#7C3AED').wiped)
  t.false(layerOf('#0EA5E9').wiped)
  t.is(layers.filter(layer => layer.masked && layer.root).length, 2)
})

test('a line whose glyphs overflow its tight line box, or an image scaled up in its mask, still moves alone', async t => {
  const layers = await layersOf(
    t,
    `<div style="overflow:hidden;font:700 72px/1 Georgia"><div style="transform:translateY(100%);background:#0F766E;color:#FFFFFF">Display gyp</div></div>
    <div style="overflow:hidden;width:600px;height:300px"><div style="width:600px;height:300px;background:#EA580C;transform:translateY(100%) scale(1.3)"></div></div>`
  )
  const traitsOf = hex => {
    const { movesAlone, soleInClip } = layers.find(layer => layer.hex === hex)
    return [movesAlone, soleInClip]
  }
  t.deepEqual(traitsOf('#0F766E'), [true, true])
  t.deepEqual(traitsOf('#EA580C'), [true, true])
})

test('a box translated far out of its clip is parked, one waiting right against it is not', async t => {
  const layers = await layersOf(
    t,
    '<div style="overflow:hidden;display:flex;gap:20px"><div style="flex:1;height:200px;background:#7C3AED;transform:translateX(-120vw)"></div><div style="flex:1;height:200px;background:#2563EB;transform:translateY(100%)"></div></div>'
  )
  const parkedOf = hex => layers.find(layer => layer.hex === hex).parked
  t.true(parkedOf('#7C3AED'))
  t.false(parkedOf('#2563EB'))
})

test('an item waiting beside a strip whose items already show moved is not parked, as a ticker item is not', async t => {
  const layers = await layersOf(
    t,
    `<div style="overflow:hidden;width:600px"><div style="display:flex">${[
      '#F59E0B',
      '#F59E0B',
      '#DC2626'
    ]
      .map(
        (fill, index) =>
          `<div style="flex:0 0 260px;height:40px;background:${fill};transform:translateX(${
            index === 2 ? 200 : -20
          }px)"></div>`
      )
      .join('')}</div></div>`
  )
  t.false(layers.find(layer => layer.hex === '#DC2626').parked)
})

test('an item each wrapped in its own box beside items that already show moved is not parked, as a ticker card in a list item is not', async t => {
  const layers = await layersOf(
    t,
    `<div style="overflow:hidden;width:600px"><ul style="display:flex;margin:0;padding:0;list-style:none">${[
      '#F59E0B',
      '#F59E0B',
      '#DC2626'
    ]
      .map(
        (fill, index) =>
          `<li style="flex:0 0 260px"><div style="height:40px;background:${fill};transform:translateX(${
            index === 2 ? 200 : -20
          }px)"></div></li>`
      )
      .join('')}</ul></div>`
  )
  t.false(layers.find(layer => layer.hex === '#DC2626').parked)
})
