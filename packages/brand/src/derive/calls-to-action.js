'use strict'

const callsToAction = controls => {
  const pageOwn = controls.filter(({ aside }) => !aside)
  return (pageOwn.length ? pageOwn : controls).map(({ aside, ...control }) => control)
}

module.exports = { callsToAction }
