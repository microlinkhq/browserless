'use strict'

const { domainToUnicode } = require('node:url')

const hostname = href => {
  const host = URL.parse(href)?.hostname
  return host && domainToUnicode(host).replace(/^www\./, '')
}

module.exports = (url, pageUrl) => (url === true ? hostname(pageUrl) : url)
