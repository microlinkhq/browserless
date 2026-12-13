'use strict'

const { default: test } = require('ava')

const { analyzeStylesheets } = require('../../src/derive/stylesheets')
const { MAX_STYLESHEET_FACES } = require('../../src/limits')
const deriveTypography = require('../../src/derive/typography')
const deriveLayout = require('../../src/derive/layout')
const { raw, style } = require('./_fixture')
const { assertLinear, growthOf } = require('../_linear')

const UNIT_LENGTH = 1900
const SHEET_LENGTH = 128 * 1024

const TOKENS = [
  ' ',
  '"',
  "'",
  '(',
  ')',
  ',',
  ';',
  '{',
  '}',
  '\\',
  '/*',
  '*/',
  '_',
  '9',
  '.',
  'url(',
  'format(',
  'cubic-bezier(',
  'steps(',
  'width',
  '<',
  'min-width:',
  '@media ',
  'transition:',
  '__',
  'Fallback',
  '@import ',
  'layer(',
  'supports(',
  'print'
]

const WRAPPERS = [
  unit => `a{transition:${unit}}`,
  unit => `a{transition:"${unit}"}`,
  unit => `@font-face{font-family:a;src:${unit}}`,
  unit => `@font-face{font-family:a;src:"${unit}"}`,
  unit => `@font-face{font-family:${unit};src:url(a.woff2)}`,
  unit => `@media ${unit}{a{color:red}}`,
  unit => `@import url(a.css) ${unit};@media print{${unit}}`
]

const toUnit = (prefix, repeated) =>
  prefix + repeated.repeat(Math.ceil(UNIT_LENGTH / repeated.length)).slice(0, UNIT_LENGTH)

const toSheet = (block, scale) =>
  block.repeat(Math.max(1, Math.floor((SHEET_LENGTH * scale) / block.length)))

const deriveAll = (text, family) => {
  const { fontFaces } = analyzeStylesheets([{ text, url: 'https://example.com/' }])
  deriveTypography(raw({ families: [[family, 10]], textStyles: [[style({ family }), 10]] }), {
    fontFaces
  })
  deriveLayout(
    raw({
      shadows: [
        [family, 1],
        [`#000000 ${family}`, 1]
      ]
    })
  )
}

test('no page-controlled string makes derive super-linear', t => {
  const slow = []
  for (const prefix of TOKENS) {
    for (const repeated of TOKENS) {
      const unit = toUnit(prefix, repeated)
      for (const wrap of WRAPPERS) {
        const { linear, detail } = growthOf(scale => {
          const sheet = toSheet(wrap(unit), scale)
          return () => deriveAll(sheet, unit)
        })
        if (!linear) {
          slow.push(
            `${JSON.stringify(prefix)} + ${JSON.stringify(repeated)} in ${wrap('X')}: ${detail}`
          )
        }
      }
    }
  }
  t.deepEqual(slow, [])
})

test('a 2 MB sheet of font faces with hundreds of sources each is cut at the face cap', t => {
  const face = `@font-face{font-family:a;src:${Array.from({ length: 280 }, () => 'url(a)').join(
    ','
  )}}`
  const sheetOf = scale => face.repeat(Math.floor((2 * 1024 * 1024 * scale) / face.length))
  assertLinear(t, scale => {
    const text = sheetOf(scale)
    return () => analyzeStylesheets([{ text, url: 'https://example.com/' }])
  })
  const { fontFaces } = analyzeStylesheets([{ text: sheetOf(1), url: 'https://example.com/' }])
  t.is(fontFaces.length, MAX_STYLESHEET_FACES)
})
