'use strict'

const debug = require('debug-logfmt')('browserless:agent')

const flat = ({ accuracy, cost, timing, error }) => ({
  ...accuracy,
  ...cost,
  ...timing,
  ...(error && { error: error.message })
})

const succeeded = result => {
  if (result.status === 'error') throw result.error
  return result
}

const reach = async (page, label, goal) => {
  const result = await page.goal(goal)
  debug(label, { status: result.status, ...flat(await result.profiling()) })
  return succeeded(result)
}

module.exports = { reach, succeeded }
