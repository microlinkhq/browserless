'use strict'

const { getBrowserContext } = require('@browserless/test/create')({ timeout: 120000 })
const { readFileSync } = require('fs')
const { default: test } = require('ava')
const path = require('path')

const { createReader } = require('./_headings')

const { readHtml } = createReader(getBrowserContext)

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
