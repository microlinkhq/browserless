'use strict'

const fs = require('fs/promises')
const os = require('os')
const path = require('path')
const { default: test } = require('ava')

const createScreencastCapture = require('../src/screencast')
const { createGoto, createPage } = require('./helpers/capture')

test.before(async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'capture-screencast-'))
  test.ffmpegPath = path.join(dir, 'ffmpeg')
  await fs.writeFile(test.ffmpegPath, '#!/bin/sh\nexec cat\n', { mode: 0o755 })
})

test('a fractional quality is rounded, as chrome only takes an integer', async t => {
  const requests = []
  const page = createPage()
  page._client = () => ({
    on: () => {},
    off: () => {},
    send: async (method, params) => {
      requests.push([method, params])
    }
  })
  await createScreencastCapture({ goto: createGoto() })(page)('https://example.com', {
    duration: 50,
    quality: 42.5,
    ffmpegPath: test.ffmpegPath
  })
  const [, params] = requests.find(([method]) => method === 'Page.startScreencast')
  t.is(params.quality, 43)
})
