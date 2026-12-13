'use strict'

const pTimeout = require('p-timeout').default
const {
  timeweb: { TIMEWEB }
} = require('@browserless/goto')

const MIN_TIMER_MS = 16
const FRAME_MS = 1000 / 60
const SIMULATION = `{ fixedFrameDuration: ${FRAME_MS} }`
const ANIMATION_HANDLER = 'function processAnimation(animation) {'

const leavingAnimationsNative = source => {
  const matches = source.split(ANIMATION_HANDLER).length - 1
  if (matches !== 1) {
    throw new Error(`The clock patch matches ${matches} times instead of once.`)
  }
  return source.replace(ANIMATION_HANDLER, () => `${ANIMATION_HANDLER} return;`)
}

const CLOCK_SCRIPT = `(() => {
  if (window.timeweb) return
  ${leavingAnimationsNative(TIMEWEB)}
  window.timeweb.config({ minimumTimeout: ${MIN_TIMER_MS} })
  window.timeweb.startRealtimeSimulation(${SIMULATION})
})()`
const JUMP_MS = 3000
const JUMP_FRAMES = 60
const JUMP_TIMEOUT = 1500
const JUMP_BUDGET_MS = 250
const JUMPED = 'jumped'

const installClock = async page => {
  const { identifier } = await page.evaluateOnNewDocument(CLOCK_SCRIPT)
  return () => page.removeScriptToEvaluateOnNewDocument(identifier)
}

const jump = async ({ frames, frameMs, budgetMs, jumped, simulation }) => {
  const clock = window.timeweb
  if (!clock) return null
  const realNow = () => clock.realtime.performance.now()
  const startedAt = realNow()
  clock.stopRealtimeSimulation()
  try {
    for (let frame = 0; frame < frames; frame++) {
      await clock.increment(frameMs)
      if (realNow() - startedAt > budgetMs) return null
    }
  } finally {
    clock.startRealtimeSimulation(simulation)
  }
  return jumped
}

const createClock = page => {
  let present = true
  const advance = async () => {
    if (!present) return false
    const outcome = await pTimeout(
      page.mainFrame().evaluate(jump, {
        frames: JUMP_FRAMES,
        frameMs: JUMP_MS / JUMP_FRAMES,
        budgetMs: JUMP_BUDGET_MS,
        jumped: JUMPED,
        simulation: { fixedFrameDuration: FRAME_MS }
      }),
      { milliseconds: JUMP_TIMEOUT, fallback: () => null }
    ).catch(() => null)
    present = outcome === JUMPED
    return present
  }
  return { advance, isPresent: () => present }
}

module.exports = { installClock, createClock, leavingAnimationsNative, CLOCK_SCRIPT }
