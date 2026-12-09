'use strict'

const fs = require('fs/promises')
const os = require('os')
const path = require('path')
const { default: test } = require('ava')

const createScreenshotCapture = require('../src/screenshot')
const { createGoto, createPage } = require('./helpers/capture')

const URL = 'https://example.com'
const FRAME = Buffer.from('jpeg')

test.before(async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'capture-screenshot-'))
  test.ffmpegPath = path.join(dir, 'ffmpeg')
  await fs.writeFile(test.ffmpegPath, '#!/bin/sh\nexec cat\n', { mode: 0o755 })
})

const createShootingPage = shoot => {
  const page = createPage()
  let calls = 0
  page.screenshot = () => shoot(calls++)
  return page
}

const capture = (page, opts) =>
  createScreenshotCapture({ goto: createGoto() })(page)(URL, {
    duration: 300,
    fps: 20,
    ffmpegPath: test.ffmpegPath,
    ...opts
  })

test('a frame error that is not a navigation fails the capture', async t => {
  const targetClosed = new Error('Protocol error (Page.captureScreenshot): Target closed')
  const page = createShootingPage(call => (call < 2 ? FRAME : Promise.reject(targetClosed)))
  const error = await t.throwsAsync(capture(page))
  t.is(error, targetClosed)
})

test('a frame lost to a navigation is skipped and the recording goes on', async t => {
  const destroyed = new Error(
    'Execution context was destroyed, most likely because of a navigation.'
  )
  const page = createShootingPage(call => (call === 1 ? Promise.reject(destroyed) : FRAME))
  const video = await capture(page)
  t.true(video.length > 0)
})

test('a stalled frame is skipped instead of holding the recording open', async t => {
  const page = createShootingPage(call => (call === 1 ? new Promise(() => {}) : FRAME))
  const startedAt = Date.now()
  const video = await capture(page, { duration: 1500 })
  t.true(video.length > 0)
  t.true(Date.now() - startedAt < 5000)
})
