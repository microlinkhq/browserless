'use strict'

const { default: test } = require('ava')

const createScreenshot = require('..')
const { createGoto, createPage } = require('@browserless/test/fake')

test('a dialog that opens while the overlay is composed is dismissed', async t => {
  let dismissed = 0
  let opened = false
  const dialog = { dismiss: async () => dismissed++ }
  const page = createPage({
    viewport: () => {
      if (!opened) page.listeners.get('dialog')?.(dialog)
      opened = true
      return { width: 64, height: 64 }
    }
  })

  await createScreenshot({ goto: createGoto() })(page)('https://example.com', {
    codeScheme: false,
    overlay: { background: '#fff' }
  })

  t.is(dismissed, 1)
  t.false(page.listeners.has('dialog'))
})
