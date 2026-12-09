'use strict'

const { default: test } = require('ava')

const { createPage } = require('../src/fake')

test('an unknown page function override is rejected when the page is created', t => {
  t.throws(() => createPage({ pageFunctions: { notAPageFunction: () => {} } }), {
    instanceOf: TypeError,
    message: 'fake page: unknown page function `notAPageFunction`'
  })
})

test('a page that settles reports a covered, quiet viewport', async t => {
  const viewport = await createPage().evaluate('readViewport')
  t.is(viewport.coverage, 1)
  t.true(viewport.sinceMutation > 0)
})

test('a page that never settles reports an empty, changing viewport', async t => {
  const viewport = await createPage({ settles: false }).evaluate('readViewport')
  t.is(viewport.coverage, 0)
  t.is(viewport.sinceMutation, 0)
})

test('an override replaces the default answer of a page function', async t => {
  const page = createPage({ pageFunctions: { readViewport: () => 'overridden' } })
  t.is(await page.evaluate('readViewport'), 'overridden')
  t.deepEqual(page.evaluated, ['readViewport'])
})
