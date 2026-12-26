'use strict'

const { default: test } = require('ava')

const { createGoto, createPage } = require('../src/fake')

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

test('a fake goto answers every step budget it exposes with the configured action budget', t => {
  const { timeouts } = createGoto({ action: 1234 })
  t.is(timeouts.action(), 1234)
  t.is(timeouts.postNavigationStep(), 1234)
  t.is(timeouts.goto(), 1234)
})

test('a fake page answers a capture on its client with the screenshot it was given', async t => {
  const seen = []
  const page = createPage({
    screenshot: async params => {
      seen.push(params)
      return Buffer.from('shot')
    }
  })
  const { data } = await page._client().send('Page.captureScreenshot', { format: 'png' })
  t.is(Buffer.from(data, 'base64').toString(), 'shot')
  t.deepEqual(seen, [{ format: 'png' }])
  t.deepEqual(page.sent, [{ method: 'Page.captureScreenshot', params: { format: 'png' } }])
})
