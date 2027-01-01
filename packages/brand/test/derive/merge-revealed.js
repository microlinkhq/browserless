'use strict'

const { default: test } = require('ava')

const EMPTY_RAW = require('../../src/derive/empty-raw')
const { MAX_TALLY_ENTRIES } = require('../../src/limits')
const { mergeRevealed } = require('../../src/derive/merge-revealed')

const BODY = { family: 'Inter', size: 16, weight: 400, lineHeight: 24, letterSpacing: 0 }
const CONTROL = {
  background: '#2563EB',
  color: '#FFFFFF',
  radius: 8,
  padding: [12, 24, 12, 24],
  size: 16,
  weight: 600,
  border: null
}

test('without revealed content the page reads as collected', t => {
  const raw = { texts: [['#111111', 10]] }
  t.is(mergeRevealed(raw, null), raw)
})

test('tallies from revealed sections add to the page, by key, most used first', t => {
  const merged = mergeRevealed(
    { texts: [['#111111', 10]], textStyles: [[BODY, 100]] },
    {
      texts: [
        ['#DB2777', 40],
        ['#111111', 5]
      ],
      textStyles: [
        [{ ...BODY }, 50],
        [{ ...BODY, size: 18 }, 20]
      ]
    }
  )
  t.deepEqual(merged.texts, [
    ['#DB2777', 40],
    ['#111111', 15]
  ])
  t.deepEqual(merged.textStyles, [
    [BODY, 150],
    [{ ...BODY, size: 18 }, 20]
  ])
})

test('controls from revealed sections are counted with the page ones and never become state candidates', t => {
  const merged = mergeRevealed(
    { controls: [{ ...CONTROL, count: 1, top: 900, candidate: 0 }] },
    {
      controls: [
        { ...CONTROL, count: 2, top: 2000, candidate: null },
        { ...CONTROL, background: '#DB2777', count: 4, top: 3000, candidate: null }
      ]
    }
  )
  t.deepEqual(merged.controls, [
    { ...CONTROL, background: '#DB2777', count: 4, top: 3000, candidate: null },
    { ...CONTROL, count: 3, top: 900, candidate: 0 }
  ])
})

test('controls set aside never push a control of the page past the cap', t => {
  const demo = Array.from({ length: MAX_TALLY_ENTRIES }, (_, index) => ({
    ...CONTROL,
    size: index,
    aside: true,
    count: 2,
    top: 0
  }))
  const own = { ...CONTROL, aside: false, count: 1, top: 900 }
  const merged = mergeRevealed({ controls: demo }, { controls: [own] })
  t.is(merged.controls.length, MAX_TALLY_ENTRIES)
  t.deepEqual(merged.controls[0], own)
})

test('what the page shows first wins, revealed sections fill what it lacks', t => {
  const merged = mergeRevealed(
    { headings: { H1: { ...BODY, size: 48 } }, link: null, nav: { height: 64 } },
    {
      headings: { H1: { ...BODY, size: 32 }, H2: { ...BODY, size: 24 } },
      link: { color: '#DB2777' },
      nav: { height: 80 }
    }
  )
  t.deepEqual(merged.headings, { H1: { ...BODY, size: 48 }, H2: { ...BODY, size: 24 } })
  t.deepEqual(merged.link, { color: '#DB2777' })
  t.deepEqual(merged.nav, { height: 64 })
})

test('tallies with the same weight come out in the same order whichever side they come from', t => {
  const page = { texts: [['#222222', 10]] }
  const revealed = { texts: [['#111111', 10]] }
  t.deepEqual(mergeRevealed(page, revealed).texts, [
    ['#111111', 10],
    ['#222222', 10]
  ])
  t.deepEqual(mergeRevealed(revealed, page).texts, [
    ['#111111', 10],
    ['#222222', 10]
  ])
})

test('tally keys with the same weight keep plain string order', t => {
  const page = { texts: [['a b', 1]] }
  const revealed = { texts: [['a', 1]] }
  t.deepEqual(mergeRevealed(page, revealed).texts, [
    ['a', 1],
    ['a b', 1]
  ])
})

test('the larger headline of the page and its revealed content is kept', t => {
  const merged = mergeRevealed(
    { headline: { size: 20 }, headings: {} },
    { headline: { size: 64 }, headings: {} }
  )
  t.is(merged.headline.size, 64)
})

test('a heading whose larger text is revealed later takes the revealed style', t => {
  const merged = mergeRevealed(
    { headings: { H1: { size: 16 }, H2: { size: 40 } } },
    { headings: { H1: { size: 64 }, H2: { size: 24 }, H3: { size: 20 } } }
  )
  t.deepEqual(merged.headings, { H1: { size: 64 }, H2: { size: 40 }, H3: { size: 20 } })
})

test('a heading both passes share at the same size keeps the page style', t => {
  const merged = mergeRevealed(
    { headings: { H1: { size: 40, family: 'Page' } } },
    { headings: { H1: { size: 40, family: 'Revealed' } } }
  )
  t.is(merged.headings.H1.family, 'Page')
})

test('a headline only the revealed pass found is kept', t => {
  const merged = mergeRevealed(
    { headline: null, headings: {} },
    { headline: { size: 48, family: 'Shown' }, headings: {} }
  )
  t.is(merged.headline.family, 'Shown')
})

test('a headline the revealed pass lacks stays', t => {
  const merged = mergeRevealed(
    { headline: { size: 32, family: 'Page' }, headings: {} },
    { headline: null, headings: {} }
  )
  t.is(merged.headline.family, 'Page')
})

test('missing headlines stay missing', t => {
  const merged = mergeRevealed({ headline: null, headings: {} }, { headline: null, headings: {} })
  t.is(merged.headline, null)
})

test('an empty collection has no headline', t => {
  t.is(EMPTY_RAW.headline, null)
})

test('linked characters from a revealed section add to the page', t => {
  const pageLink = { ...BODY, size: 14 }
  const revealedLink = { ...BODY, size: 18 }
  const merged = mergeRevealed(
    { textStyles: [[pageLink, 20, 10]], headings: {} },
    {
      textStyles: [
        [pageLink, 8, 5],
        [revealedLink, 7, 7]
      ],
      headings: {}
    }
  )
  t.deepEqual(merged.textStyles, [
    [pageLink, 28, 15],
    [revealedLink, 7, 7]
  ])
})

test('paragraph colors of revealed text are added to the page ones', t => {
  const merged = mergeRevealed(
    { paragraphTexts: [['#111111', 50]] },
    {
      paragraphTexts: [
        ['#64748D', 60],
        ['#111111', 20]
      ]
    }
  )
  t.deepEqual(merged.paragraphTexts, [
    ['#111111', 70],
    ['#64748D', 60]
  ])
})

test('the exposed paragraphs of a revealed section add to those of the page', t => {
  const merged = mergeRevealed(
    { exposedParagraphTexts: [['#111111', 50]], exposedParagraphStyles: [[BODY, 100]] },
    { exposedParagraphTexts: [['#111111', 20]], exposedParagraphStyles: [[BODY, 50]] }
  )

  t.deepEqual(merged.exposedParagraphTexts, [['#111111', 70]])
  t.deepEqual(merged.exposedParagraphStyles, [[BODY, 150]])
})

test('the paragraphs of a revealed section add to those of the page', t => {
  const page = { paragraphStyles: [[BODY, 100]] }
  const revealed = { paragraphStyles: [[BODY, 50]] }

  t.deepEqual(mergeRevealed(page, revealed).paragraphStyles, [[BODY, 150]])
})
