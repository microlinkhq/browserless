'use strict'

const { domainToUnicode } = require('node:url')

const hostname = href => {
  const host = URL.parse(href)?.hostname
  return host && domainToUnicode(host).replace(/^www\./, '')
}

module.exports = (url, pageUrl, responseUrl) =>
  url === true ? hostname((pageUrl === 'about:blank' && responseUrl) || pageUrl) : url
