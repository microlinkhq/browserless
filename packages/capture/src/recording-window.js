'use strict'

const { setTimeout: delay } = require('timers/promises')

const { NOOP, toTimerDelay } = require('./constants')

module.exports = async ({
  duration,
  onStarted,
  onFailure = NOOP,
  untilLoaded = false,
  start,
  stop
}) => {
  const recordingWindow = new AbortController()
  let failure
  const fail = error => {
    if (failure !== undefined) return
    failure = error
    onFailure(error)
  }
  let navigation = Promise.resolve()

  try {
    await start()
    navigation = Promise.resolve(onStarted?.()).catch(error => {
      fail(error)
      recordingWindow.abort()
    })
    await delay(toTimerDelay(duration), undefined, { signal: recordingWindow.signal }).catch(NOOP)
    if (untilLoaded) await navigation
  } catch (error) {
    fail(error)
  } finally {
    try {
      await stop()
    } catch (error) {
      fail(error)
    }
  }

  return {
    failure: () => failure,
    settle: async () => {
      await navigation
      if (failure) throw failure
    }
  }
}
