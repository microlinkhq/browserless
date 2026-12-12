'use strict'

const { default: test } = require('ava')

const { analyzeStylesheets } = require('../../src/derive/stylesheets')
const { MAX_STYLESHEET_FACES } = require('../../src/limits')
const deriveTypography = require('../../src/derive/typography')
const deriveLayout = require('../../src/derive/layout')
const { raw, style } = require('./_fixture')

const UNIT_LENGTH = 1900
const SHEET_LENGTH = 128 * 1024
const MAX_CASE_MS = 150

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
  'Fallback'
]

const WRAPPERS = [
  unit => `a{transition:${unit}}`,
  unit => `a{transition:"${unit}"}`,
  unit => `@font-face{font-family:a;src:${unit}}`,
  unit => `@font-face{font-family:a;src:"${unit}"}`,
  unit => `@font-face{font-family:${unit};src:url(a.woff2)}`,
  unit => `@media ${unit}{a{color:red}}`
]

const toUnit = (prefix, repeated) =>
  prefix + repeated.repeat(Math.ceil(UNIT_LENGTH / repeated.length)).slice(0, UNIT_LENGTH)

const toSheet = block => block.repeat(Math.max(1, Math.floor(SHEET_LENGTH / block.length)))

const timed = fn => {
  const started = Date.now()
  fn()
  return Date.now() - started
}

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
        const sheet = toSheet(wrap(unit))
        const elapsed = Math.min(
          timed(() => deriveAll(sheet, unit)),
          timed(() => deriveAll(sheet, unit))
        )
        if (elapsed > MAX_CASE_MS) {
          slow.push(
            `${JSON.stringify(prefix)} + ${JSON.stringify(repeated)} in ${wrap('X')}: ${elapsed}ms`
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
  const sheet = face.repeat(Math.floor((2 * 1024 * 1024) / face.length))
  const elapsed = Math.min(
    ...[0, 1].map(() =>
      timed(() => analyzeStylesheets([{ text: sheet, url: 'https://example.com/' }]))
    )
  )
  const { fontFaces } = analyzeStylesheets([{ text: sheet, url: 'https://example.com/' }])
  t.is(fontFaces.length, MAX_STYLESHEET_FACES)
  t.true(elapsed < 60, `took ${elapsed}ms`)
})
