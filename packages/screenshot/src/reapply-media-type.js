'use strict'

const { setTimeout: delay } = require('node:timers/promises')

const RESTORE_TIMEOUT_MS = 1000

const noop = () => {}

const restore = async (page, mediaType) => {
  try {
    await page.evaluate(noop)
  } catch {}
  await page.emulateMediaType(mediaType).catch(noop)
}

module.exports = async (page, mediaType) => {
  if (!mediaType) return
  const deadline = new AbortController()
  try {
    await Promise.race([
      restore(page, mediaType),
      delay(RESTORE_TIMEOUT_MS, undefined, { signal: deadline.signal })
    ])
  } finally {
    deadline.abort()
  }
}
