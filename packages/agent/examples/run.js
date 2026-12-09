'use strict'

const agent = require('..')
const { reach, succeeded } = require('./util')

module.exports = async ({ page, browserless, opts }) => {
  const { url, goal, extract } = opts
  if (!url || !goal || !extract) {
    throw new TypeError(
      'Usage: browserless exec examples/run.js --url=<url> --goal=<goal> --extract=<what to get>'
    )
  }
  agent(page)

  await browserless.goto(page, { url })
  await reach(page, 'goal', goal)

  const { data } = succeeded(await page.extract(extract))
  return data
}
