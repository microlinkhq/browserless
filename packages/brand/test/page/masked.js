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
