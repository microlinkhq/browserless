'use strict'

const recordRunningTransitions = ({ candidatesKey }, { createPaint }) => {
  const { animationsUnder } = createPaint()
  const running = new WeakSet()
  for (const element of globalThis[candidatesKey] ?? []) {
    for (const animation of animationsUnder(element)) {
      if (animation instanceof window.CSSTransition) running.add(animation)
    }
  }
  globalThis[`${candidatesKey}:transitions`] = running
}

const finishForcedTransitions = ({ candidatesKey }, { createPaint }) => {
  const { animationsUnder } = createPaint()
  const running = globalThis[`${candidatesKey}:transitions`] ?? new WeakSet()
  for (const element of globalThis[candidatesKey] ?? []) {
    for (const animation of animationsUnder(element)) {
      if (animation instanceof window.CSSTransition && !running.has(animation)) animation.finish()
    }
  }
}

module.exports = { recordRunningTransitions, finishForcedTransitions }
