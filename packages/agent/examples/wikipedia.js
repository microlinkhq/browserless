'use strict'

const agent = require('..')
const { reach, succeeded } = require('./util')

module.exports = async ({ page, browserless }) => {
  agent(page)

  await browserless.goto(page, { url: 'https://en.wikipedia.org/wiki/Main_Page' })
  await reach(
    page,
    'open article',
    'Search for "Gödel\'s incompleteness theorems" and open that article.'
  )

  const { data } = succeeded(
    await page.extract('get the article title and its first paragraph', {
      title: { type: 'string' },
      firstParagraph: { type: 'string' }
    })
  )
  return data
}
