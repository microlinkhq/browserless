'use strict'

const agentRuntime = require('./runtime')
const pageOutline = require('./outline')
const { isFrameGone } = require('@browserless/errors')
const { BlockedError, StaleDecisionError } = require('./errors')
const { setTimeout: sleep } = require('node:timers/promises')

const KEYBOARD_TARGET = { focused: true }
const RUNTIME_CHECKS_COVERAGE = { checkCoverage: false }
const SETTLE_LIMITS = { autocompleteMs: 200, defaultMs: 50, minFrames: 2 }
const OUTLINE_LIMITS = { characters: 60000, text: 80, attribute: 80, siblings: 3 }
const NAVIGATION_LIMIT_MS = 1500
const NAVIGATION_POLL_MS = 50
const BUSY_LIMIT_MS = 3000
const BUSY_POLL_MS = 50
const DOCUMENT_READY_LIMIT_MS = 3000
const DOCUMENT_READY_POLL_MS = 50
const OUTLINE_STABLE_POLL_MS = 250
const OUTLINE_STABLE_LIMIT_MS = 3000

const pageChanged = (before, after) =>
  JSON.stringify(before.marker) !== JSON.stringify(after.marker)

const ELEMENT_GONE = /Node is detached from document|not clickable or not an Element/

const isTargetGone = error => isFrameGone(error) || ELEMENT_GONE.test(error.message)

// Puppeteer's isolated world shares the DOM and hides its window from page scripts.
const agentWorld = page => page.mainFrame?.().isolatedRealm?.() ?? page

const inPage = (page, method, ...args) => agentWorld(page).evaluate(agentRuntime, method, ...args)

const snapshotUnlessNavigating = page =>
  inPage(page, 'snapshot').catch(error => {
    if (isFrameGone(error)) return null
    throw error
  })

const observe = async page => {
  const deadline = Date.now() + DOCUMENT_READY_LIMIT_MS
  while (true) {
    const state = await snapshotUnlessNavigating(page)
    if (state) return state
    if (Date.now() >= deadline) {
      throw new BlockedError('unsupported_surface', 'No document body is available.')
    }
    await sleep(DOCUMENT_READY_POLL_MS)
  }
}

const readOutline = page => page.evaluate(pageOutline, OUTLINE_LIMITS)

const readStableOutline = async page => {
  const deadline = Date.now() + OUTLINE_STABLE_LIMIT_MS
  let current = await readOutline(page)
  while (Date.now() < deadline) {
    await sleep(OUTLINE_STABLE_POLL_MS)
    const next = await readOutline(page)
    if (next.outline === current.outline) return next
    current = next
  }
  return current
}

// Navigation can destroy the page context mid-wait; the next observation handles that.
const settle = async (page, action) => {
  await inPage(page, 'settled', action, SETTLE_LIMITS).catch(() => {})
  await inPage(page, 'untilIdle', action, BUSY_LIMIT_MS, BUSY_POLL_MS).catch(() => {})
  await inPage(page, 'waitForNavigation', action, NAVIGATION_LIMIT_MS, NAVIGATION_POLL_MS).catch(
    () => {}
  )
}

const scroll = async (page, state, action) => {
  if (pageChanged(state, await observe(page))) throw new StaleDecisionError()
  await page.mouse.move(state.w / 2, state.h / 2)
  await page.mouse.wheel({ deltaY: action.delta })
}

const input = async (page, state, action, text) => {
  let handle
  try {
    handle = await agentWorld(page).evaluateHandle(agentRuntime, 'element', action.node)
    const element = handle.asElement()
    const assertFresh = async (requirements = {}) => {
      if (!(await inPage(page, 'targetFresh', state, action, requirements))) {
        throw new StaleDecisionError()
      }
    }
    // Focus can trigger menus/re-renders, so freshness is checked again after it.
    const focusForKeyboard = async () => {
      await element.focus()
      await assertFresh(KEYBOARD_TARGET)
    }
    await assertFresh()
    if (action.kind === 'fill') {
      await focusForKeyboard()
      await inPage(page, 'selectContents', action.node)
      await assertFresh(KEYBOARD_TARGET)
      if (text) await page.keyboard.sendCharacter(text)
      else await page.keyboard.press('Backspace')
    } else if (action.kind === 'submit') {
      await focusForKeyboard()
      await page.keyboard.press('Enter')
    } else if (action.kind === 'select') {
      await element.select(action.value)
    } else if (action.kind === 'click') {
      const point = await inPage(page, 'clickLabelIfCovered', action.node)
      if (point) await page.mouse.click(point.x, point.y)
      else await element.click(RUNTIME_CHECKS_COVERAGE)
    } else throw new TypeError('Unknown observed action.')
  } catch (error) {
    if (isTargetGone(error)) throw new StaleDecisionError()
    throw error
  } finally {
    await handle?.dispose().catch(() => {})
  }
}

const execute = (page, state, action, text) =>
  action.kind === 'scroll' ? scroll(page, state, action) : input(page, state, action, text)

module.exports = {
  readStableOutline,
  observe,
  execute,
  settle,
  pageChanged,
  SETTLE_LIMITS,
  OUTLINE_LIMITS
}
