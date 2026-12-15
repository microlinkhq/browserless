'use strict'

const { setTimeout: delay } = require('timers/promises')

const { NOOP, toTimerDelay } = require('./constants')

module.exports = async ({ duration, onStarted, untilLoaded = false, start, stop }) => {
  const recordingWindow = new AbortController()
  let failure
  let navigation = Promise.resolve()

  try {
    await start()
    navigation = Promise.resolve(onStarted?.()).catch(error => {
      failure ??= error
      recordingWindow.abort()
    })
    await delay(toTimerDelay(duration), undefined, { signal: recordingWindow.signal }).catch(NOOP)
    if (untilLoaded) await navigation
  } catch (error) {
    failure ??= error
  } finally {
    try {
      await stop()
    } catch (error) {
      failure ??= error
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
