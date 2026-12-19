'use strict'

const debug = require('debug-logfmt')('browserless:screenshot')
const isHtmlContent = require('is-html-content')
const mime = require('mime').default

const timeSpan = require('../time-span')
const { evaluateIsolated, withPageHelpers } = require('../evaluate-isolated')
const getTheme = require('./theme')
const getHtml = require('./html')

const PRETTY_CONTENT_TYPES = ['json', 'text', 'html']
const DEFAULT_STYLESHEET_TIMEOUT_MS = 30000

const { inject } = require('@browserless/goto')

const getContentType = headers => {
  const contentType = mime.getExtension(require('@kikobeats/content-type')(headers['content-type']))
  return contentType === 'txt' ? 'text' : contentType
}

const JSONParse = input => {
  try {
    return {
      json: JSON.parse(input),
      error: false
    }
  } catch (error) {
    return { error: true }
  }
}

const refusesPrettyMarkup = headers =>
  headers['content-security-policy'] !== undefined || /xml/i.test(headers['content-type'])

function waitForStylesheets (timeout) {
  const loaded = Promise.all(
    [...document.querySelectorAll('link[rel="stylesheet"]')].map(link => {
      if (link.sheet) return Promise.resolve()
      return new Promise(resolve => {
        link.addEventListener('load', resolve, { once: true })
        link.addEventListener('error', resolve, { once: true })
      })
    })
  )
  if (timeout == null) return loaded
  let timer
  const expired = new Promise(resolve => {
    timer = setTimeout(resolve, timeout)
  })
  return Promise.race([loaded, expired]).finally(() => clearTimeout(timer))
}

function writePrettyHtml (markup, timeout) {
  document.write(markup)
  document.close()
  return waitForStylesheets(timeout)
}

module.exports = async (
  page,
  response,
  { timeout, stylesheetTimeout, codeScheme, animations = false, styles, scripts, modules }
) => {
  let [theme, content] = await Promise.all([getTheme(codeScheme), response.text()])

  if (isHtmlContent(content)) return

  let contentType = getContentType(response.headers())

  const { json, error } = JSONParse(content)

  if (!error) {
    content = json
    contentType = 'json'
  }

  if (!PRETTY_CONTENT_TYPES.includes(contentType)) return
  const timePretty = timeSpan()
  const html = await getHtml(content, { contentType, theme })
  if (refusesPrettyMarkup(response.headers())) await page.goto('about:blank')
  await evaluateIsolated(
    page,
    withPageHelpers([waitForStylesheets.toString()], writePrettyHtml),
    html,
    stylesheetTimeout ?? timeout ?? DEFAULT_STYLESHEET_TIMEOUT_MS
  )
  await inject(page, { timeout, animations, modules, scripts, styles })

  debug('pretty', { duration: timePretty() })
}

module.exports.waitForStylesheets = waitForStylesheets
