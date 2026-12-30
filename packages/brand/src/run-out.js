'use strict'

const RAN_OUT = Symbol('brand read ran out of time')

const createRunOut = deadline => {
  let timer
  const ranOut = new Promise((resolve, reject) => {
    if (deadline !== Infinity) {
      timer = setTimeout(reject, Math.max(0, deadline - Date.now()), RAN_OUT)
    }
  })
  return {
    within: async promise => {
      const value = await Promise.race([promise, ranOut])
      if (Date.now() >= deadline) throw RAN_OUT
      return value
    },
    stop: () => clearTimeout(timer)
  }
}

module.exports = { RAN_OUT, createRunOut }
