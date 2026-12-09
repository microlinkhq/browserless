'use strict'

const { Writable } = require('stream')

const createCapture = require('../create-capture')
const openRecordingWindow = require('../recording-window')
const { even } = require('../recorder')
const { DEFAULT, EMPTY_VIDEO_MESSAGE, normalizeType } = require('../constants')

const runRecord = async (page, opts, viewport, { onStarted }) => {
  if (opts.type !== undefined && normalizeType(opts.type) === 'webm') {
    throw new TypeError('The record mode outputs mp4; `type` cannot be `webm`.')
  }
  if (typeof page.record !== 'function') {
    throw new Error('page.record() requires puppeteer >= 25.10 and Chrome M153+.')
  }

  const {
    duration = DEFAULT.duration,
    fps = DEFAULT.fps,
    audio = false,
    untilLoaded = false
  } = opts
  const recorder = await page.record({
    audio: Boolean(audio),
    frameRate: fps,
    maxWidth: even(viewport.width),
    maxHeight: even(viewport.height)
  })

  const chunks = []
  const recording = await openRecordingWindow({
    duration,
    onStarted,
    untilLoaded,
    start: () =>
      recorder.pipe(
        new Writable({
          write (chunk, _encoding, callback) {
            chunks.push(Buffer.from(chunk))
            callback()
          }
        })
      ),
    stop: () => recorder.stop()
  })
  await recording.settle()

  return Buffer.concat(chunks)
}

module.exports = createCapture({
  mode: 'record',
  run: runRecord,
  videoOnly: true,
  emptyBufferMessage: EMPTY_VIDEO_MESSAGE
})
