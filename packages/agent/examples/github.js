'use strict'

const agent = require('..')
const { reach, succeeded } = require('./util')

module.exports = async ({ page, browserless }) => {
  agent(page)

  await browserless.goto(page, { url: 'https://github.com/microlinkhq/browserless' })
  await reach(page, 'open issues', 'Open the list of open issues of this repository.')

  const { data } = succeeded(
    await page.extract('get the open issues listed on the page', {
      issues: { attr: { title: { type: 'string' }, url: { type: 'url' } } }
    })
  )
  return data
}
