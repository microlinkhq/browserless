'use strict'

const createDebug = require('debug-logfmt')
const debug = createDebug('browserless:brand')
const debugStep = createDebug('browserless:brand:step')

const MAX_URL_LENGTH = 200
const QUERY_OR_FRAGMENT = /[?#]/
const USERINFO = /^((?:[a-z][a-z\d+.-]*:)*\/\/)[^/\\]*@/i

const toLogUrl = url =>
  url.split(QUERY_OR_FRAGMENT, 1)[0].replace(USERINFO, '$1').slice(0, MAX_URL_LENGTH)

let extractions = 0

const createSteps = () => {
  const id = ++extractions
  const pending = new Set()
  const isTracking = () => debug.enabled || debugStep.enabled

  const begin = name => {
    const entry = { name, elapsed: createDebug.timeSpan() }
    pending.add(entry)
    return outcome => {
      pending.delete(entry)
      debugStep({ id, name, duration: entry.elapsed(), ...outcome })
    }
  }

  const track = (name, read) => {
    if (!isTracking()) return read()
    const end = begin(name)
    return new Promise(resolve => resolve(read())).then(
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
    if (!isTracking()) return fn()
    const end = begin(name)
    try {
      const value = fn()
      end()
      return value
    } catch (error) {
      end({ failed: true })
      throw error
    }
  }

  const timedOut = (url, timeout) => {
    if (!debug.enabled) return
    const names = [...pending].map(({ name, elapsed }) => `${name}:${elapsed()}`)
    debug('timeout', {
      id,
      url: toLogUrl(url),
      timeout,
      pending: names.join(',') || 'none'
    })
  }

  const restart = () => pending.clear()

  return { restart, track, time, timedOut }
}

module.exports = createSteps
