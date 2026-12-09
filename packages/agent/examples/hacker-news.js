'use strict'

const agent = require('..')
const { reach, succeeded } = require('./util')

module.exports = async ({ page, browserless }) => {
  agent(page)

  await browserless.goto(page, { url: 'https://news.ycombinator.com' })
  await reach(page, 'open comments', 'Open the comments page of the first story on the front page.')

  const { data } = succeeded(
    await page.extract('get the story title, its points and the comments', {
      title: { type: 'string' },
      points: { type: 'number' },
      comments: { attr: { author: { type: 'string' }, text: { type: 'string' } } }
    })
  )
  return data
}
