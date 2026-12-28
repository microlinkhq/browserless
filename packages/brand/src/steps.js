'use strict'

const createDebug = require('debug-logfmt')
const debug = createDebug('browserless:brand')

let extractions = 0

const createSteps = () => {
  const id = ++extractions
  const pending = new Set()

  const begin = name => {
    const entry = { name, elapsed: createDebug.timeSpan() }
    pending.add(entry)
    return outcome => {
      pending.delete(entry)
      debug('step', { id, name, duration: entry.elapsed(), ...outcome })
    }
  }

  const track = (name, read) => {
    if (!debug.enabled) return read()
    const end = begin(name)
    return read().then(
      value => {
        end()
        return value
      },
      error => {
        end({ failed: true })
        throw error
      }
    )
  }

  const time = (name, fn) => {
    if (!debug.enabled) return fn()
    const end = begin(name)
    try {
      return fn()
    } finally {
      end()
    }
  }

  const timedOut = (url, timeout) => {
    if (!debug.enabled) return
    const names = [...pending].map(({ name, elapsed }) => `${name}:${elapsed()}`)
    debug('timeout', { id, url, timeout, pending: names.join(',') || 'none' })
  }

  const restart = () => pending.clear()

  return { restart, track, time, timedOut }
}

module.exports = createSteps
