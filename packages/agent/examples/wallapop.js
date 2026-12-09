'use strict'

const agent = require('..')
const { reach, succeeded } = require('./util')

module.exports = async ({ page, browserless }) => {
  agent(page)

  await browserless.goto(page, { url: 'https://wallapop.com' })
  await reach(page, 'search', 'busca "bmw x3"')
  await reach(page, 'sort', 'ordena los resultados de más barato a más caro')

  const { data } = succeeded(
    await page.extract('get the search results', {
      products: {
        attr: { name: { type: 'string' }, price: { type: 'number' }, url: { type: 'url' } }
      }
    })
  )
  return data
}
