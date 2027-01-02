'use strict'

const RAN_OUT = Symbol('brand read ran out of time')

const createRunOut = deadline => {
  let timer
  const ranOut = new Promise(resolve => {
    if (deadline !== Infinity) {
      timer = setTimeout(resolve, Math.max(0, deadline - Date.now()), RAN_OUT)
    }
  })
  const check = () => {
    if (Date.now() >= deadline) throw RAN_OUT
  }
  return {
    check,
    within: async promise => {
      const value = await Promise.race([promise, ranOut])
      if (value === RAN_OUT) throw RAN_OUT
      check()
      return value
    },
    stop: () => clearTimeout(timer)
  }
}

const withinHalfOfLeft = (milliseconds, deadline) =>
  Math.min(milliseconds, Math.max(0, deadline - Date.now()) / 2)

module.exports = { RAN_OUT, createRunOut, withinHalfOfLeft }
