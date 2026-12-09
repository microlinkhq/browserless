'use strict'

const { default: test } = require('ava')

const createCapture = require('../src/create-capture')
const { createGoto } = require('./helpers/capture')

test('a device without a viewport records at the page viewport, untouched', async t => {
  const PAGE_VIEWPORT = { width: 800, height: 600 }
  const goto = createGoto(undefined, { device: { userAgent: 'test-agent' } })
  let recordedViewport
  const page = {
    viewport: () => PAGE_VIEWPORT,
    setViewport: async () => t.fail('the viewport is left as it is')
  }

  const capture = createCapture({
    mode: 'test',
    run: async (page, opts, viewport) => {
      recordedViewport = viewport
      return Buffer.from('video')
    }
  })({ goto })(page)

  await capture('https://example.com')

  t.is(recordedViewport, PAGE_VIEWPORT)
})
