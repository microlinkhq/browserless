'use strict'

const { default: test } = require('ava')

const deriveComponents = require('../../src/derive/components')
const { raw, control } = require('./_fixture')

test('the primary button uses the primary color, the secondary carries it as text', t => {
  const controls = [
    control({ background: '#0D1738', radius: 'full', count: 5, candidate: 0 }),
    control({ background: '#533AFD', count: 2, candidate: 1 }),
    control({ background: '#FFFFFF', color: '#533AFD', border: '1px solid #B9B9F9', candidate: 2 })
  ]
  const { button } = deriveComponents(raw({ controls }), {
    primary: '#533AFD',
    states: { 1: { hover: { background: '#4434D4' } } }
  })
  t.like(button.primary, { background: '#533AFD', hover: { background: '#4434D4' } })
  t.like(button.secondary, { background: '#FFFFFF', color: '#533AFD' })
  t.false('count' in button.primary)
  t.false('candidate' in button.primary)
})

test('a twin of the primary button is never the secondary', t => {
  const controls = [control({ candidate: 0 }), control({ padding: [12, 24, 12, 24], candidate: 1 })]
  const { button } = deriveComponents(raw({ controls }), { primary: '#533AFD' })
  t.is(button.secondary, null)
})

const GRADIENT = { background: null, color: '#FFFFFF', count: 1, candidate: 1 }

test('a gradient button outranks a more used control that blends into the page', t => {
  const { button } = deriveComponents(
    raw({ controls: [control({ background: '#FAFAFA', color: '#111111', count: 9 }), GRADIENT] }),
    { background: '#FFFFFF' }
  )
  t.is(button.primary.background, null)
})

test('a gradient button outranks a more used grey one', t => {
  const { button } = deriveComponents(
    raw({ controls: [control({ background: '#444444', count: 9 }), GRADIENT] }),
    { background: '#FFFFFF' }
  )
  t.is(button.primary.background, null)
})

test('a button filled with the primary outranks a more used gradient one', t => {
  const { button } = deriveComponents(
    raw({ controls: [{ ...GRADIENT, count: 9 }, control({ background: '#533AFD' })] }),
    { primary: '#533AFD', background: '#FFFFFF' }
  )
  t.is(button.primary.background, '#533AFD')
  t.is(button.secondary.background, null)
})

test('buttons are null when the page has none', t => {
  t.is(deriveComponents(raw(), {}).button, null)
})

test('pill radius on components is 9999', t => {
  const { button } = deriveComponents(raw({ controls: [control({ radius: 'full' })] }), {})
  t.is(button.primary.radius, 9999)
})

test('a focus ring drawn with box-shadow is normalized like layout shadows', t => {
  const { input } = deriveComponents(
    raw({
      input: {
        background: '#FFFFFF',
        color: '#111111',
        radius: 4,
        padding: [8, 8, 8, 8],
        size: 16,
        border: null,
        candidate: 0
      }
    }),
    { states: { 0: { focus: { shadow: '#93C5FD 0px 0px 0px 3px' } } } }
  )
  t.deepEqual(input.focus, { shadow: '0 0 0 3px #93C5FD' })
})

test('without a primary, a colored control outranks a more used grey one', t => {
  const { button } = deriveComponents(
    raw({
      controls: [
        control({ background: '#EEEEEE', color: '#111111', count: 5 }),
        control({ background: '#E11D48', count: 1, candidate: 1 })
      ]
    }),
    { primary: null, states: {} }
  )
  t.is(button.primary.background, '#E11D48')
})

test('a ghost control filled with the page background is not the primary button', t => {
  const { button } = deriveComponents(
    raw({
      controls: [
        control({ background: '#1B1913', color: '#EDECEC80', count: 4 }),
        control({ background: '#EDECEC', color: '#1B1913', count: 1, candidate: 1 })
      ]
    }),
    { primary: null, background: '#1B1913', states: {} }
  )
  t.is(button.primary.background, '#EDECEC')
})

test('a ghost control a few shades off the page background is not the primary button', t => {
  const { button } = deriveComponents(
    raw({
      controls: [
        control({ background: '#0A0A0A', color: '#EDEDED', count: 6 }),
        control({ background: '#EDEDED', color: '#0A0A0A', count: 2, candidate: 1 })
      ]
    }),
    { primary: null, background: '#000000', states: {} }
  )
  t.is(button.primary.background, '#EDEDED')
})

test('a translucent fill that blends into the page is not the primary button, a visible one is', t => {
  const controls = [
    control({ background: '#0000000F', color: '#000000', count: 6 }),
    control({ background: '#1F883D', color: '#FFFFFF', count: 1, candidate: 1 })
  ]
  const { button } = deriveComponents(raw({ controls }), {
    primary: null,
    background: '#FFFFFF',
    states: {}
  })
  t.is(button.primary.background, '#1F883D')
})

test('a control without a readable label color is ranked without failing', t => {
  const controls = [
    control({ color: null, background: '#F8F8F8E6', count: 3 }),
    control({ background: '#00ADD8', candidate: 1 })
  ]
  const { button } = deriveComponents(raw({ controls }), {
    primary: '#00ADD8',
    background: '#FFFFFF',
    states: {}
  })
  t.is(button.primary.background, '#00ADD8')
})

test('a button sharing only the fill of the primary is still the secondary', t => {
  const controls = [control({ candidate: 0 }), control({ color: '#000000', candidate: 1 })]
  const { button } = deriveComponents(raw({ controls }), { primary: '#533AFD' })
  t.like(button.secondary, { background: '#533AFD', color: '#000000' })
})

test('between buttons used as often, the one higher on the page is the primary', t => {
  const controls = [
    control({ color: '#000000', top: 500, candidate: 0 }),
    control({ top: 10, candidate: 1 })
  ]
  const { button } = deriveComponents(raw({ controls }), { primary: '#533AFD' })
  t.is(button.primary.color, '#FFFFFF')
})

test('a card shadow is normalized like layout shadows', t => {
  const cards = [
    {
      background: null,
      radius: 8,
      padding: [16, 16, 16, 16],
      border: null,
      shadow: '0px 1px 2px #0000001A, 0px 0px 0px #00000000',
      count: 1
    }
  ]
  t.is(deriveComponents(raw({ cards }), {}).card.shadow, '0 1px 2px #0000001A')
})

test('a control set aside is never a button while the page has one of its own', t => {
  const controls = [
    control({ background: '#FF5E1F', count: 3, aside: true }),
    control({ background: '#0EA5E9', aside: false })
  ]
  const { button } = deriveComponents(raw({ controls }), { primary: '#FF5E1F' })
  t.is(button.primary.background, '#0EA5E9')
  t.is(button.secondary, null)
  t.false('aside' in button.primary)
})

test('a control set aside is the button when the page has no other', t => {
  const controls = [control({ background: '#FF5E1F', aside: true })]
  const { button } = deriveComponents(raw({ controls }), { primary: '#FF5E1F' })
  t.is(button.primary.background, '#FF5E1F')
  t.false('aside' in button.primary)
})
