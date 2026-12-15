'use strict'

const { default: test } = require('ava')

const openRecordingWindow = require('../src/recording-window')
const { MAX_TIMER_MS } = require('../src/constants')

const LONG_WINDOW_MS = 10000

const recordingWindow = ({ start = async () => {}, stop = async () => {}, ...opts } = {}) =>
  openRecordingWindow({ duration: 0, start, stop, ...opts })

test('a failed navigation ends the recording window early', async t => {
  const navigationError = new Error('navigation failed')
  const startedAt = Date.now()

  const window = await recordingWindow({
    duration: LONG_WINDOW_MS,
    onStarted: async () => {
      throw navigationError
    }
  })

  t.true(Date.now() - startedAt < LONG_WINDOW_MS / 2)
  t.is(window.failure(), navigationError)
  await t.throwsAsync(window.settle(), { is: navigationError })
})

test('a recorder that fails to start is the failure, and the recorder is still stopped', async t => {
  const startError = new Error('start failed')
  const failures = []
  let stops = 0

  const window = await recordingWindow({
    onFailure: error => failures.push(error),
    start: async () => {
      throw startError
    },
    stop: async () => {
      stops++
    }
  })

  t.is(stops, 1)
  t.is(window.failure(), startError)
  t.deepEqual(failures, [startError])
})

test('a recorder that fails to stop is the failure', async t => {
  const stopError = new Error('stop failed')
  const failures = []

  const window = await recordingWindow({
    onFailure: error => failures.push(error),
    stop: async () => {
      throw stopError
    }
  })

  t.is(window.failure(), stopError)
  t.deepEqual(failures, [stopError])
  await t.throwsAsync(window.settle(), { is: stopError })
})

test('the first failure wins over a later stop failure', async t => {
  const navigationError = new Error('navigation failed')
  const failures = []

  const window = await recordingWindow({
    untilLoaded: true,
    onFailure: error => failures.push(error),
    onStarted: async () => {
      throw navigationError
    },
    stop: async () => {
      throw new Error('stop failed')
    }
  })

  t.is(window.failure(), navigationError)
  t.deepEqual(failures, [navigationError])
})

test('a window longer than a timer can hold does not end at once', async t => {
  const navigationError = new Error('navigation failed')
  const startedAt = Date.now()

  const window = await recordingWindow({
    duration: MAX_TIMER_MS + 1,
    onStarted: () => new Promise((_resolve, reject) => setTimeout(reject, 50, navigationError))
  })

  t.true(Date.now() - startedAt >= 40)
  t.is(window.failure(), navigationError)
})
