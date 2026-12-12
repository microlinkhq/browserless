'use strict'

const recordRunningTransitions = ({ candidatesKey }) => {
  const running = new WeakSet()
  for (const element of globalThis[candidatesKey] ?? []) {
    for (const animation of element.getAnimations({ subtree: true })) {
      if (animation instanceof window.CSSTransition) running.add(animation)
    }
  }
  globalThis[`${candidatesKey}:transitions`] = running
}

const finishForcedTransitions = ({ candidatesKey }) => {
  const running = globalThis[`${candidatesKey}:transitions`] ?? new WeakSet()
  for (const element of globalThis[candidatesKey] ?? []) {
    for (const animation of element.getAnimations({ subtree: true })) {
      if (animation instanceof window.CSSTransition && !running.has(animation)) animation.finish()
    }
  }
}

module.exports = { recordRunningTransitions, finishForcedTransitions }
