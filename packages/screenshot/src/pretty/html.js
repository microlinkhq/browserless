/* eslint-disable prefer-regex-literals */

'use strict'

const mapValuesDeep = require('map-values-deep')
const { readFileSync } = require('fs')
const path = require('path')
const vm = require('vm')
const { setImmediate: yieldToEventLoop } = require('timers/promises')

const resetCSS = `<style>
  * {
    box-sizing: border-box;
  }

  body {
    margin: 0;
    border-radius: 0;
  }

  body pre[class*="language-"] {
    margin: 0;
    border-radius: 0;
    padding: 2rem;
    border: 0;

    position: absolute;
    right: 0;
    left: 0;
    top: 0;
    bottom: 0;
  }

  span  {
    line-height: 1.6;
    font-size: 36px;
    font-weight: 400;
    font-family: "Operator Mono", "Fira Code", "SF Mono", "Roboto Mono", "Ubuntu Mono", Menlo, monospace;
  }
</style>`

const JSON_MAX_LENGTH = 71 * 0.5
const TEXT_MAX_LENGTH = 96 * 0.6

const truncate = (input, maxLength) => {
  let text = input.slice(0, maxLength)
  if (text.length < input.length) text = text.trim() + '…'
  return text
}

const JSON_INDENT = 4
const INDENTATION = ' '.repeat(JSON_INDENT)
const ADJACENT_OBJECTS = new RegExp(`},\\n${INDENTATION}{`, 'g')
const ARRAY_OPENING_OBJECT = new RegExp(`\\[\\n${INDENTATION}{`, 'g')
const ARRAY_CLOSING_OBJECT = / {2}\}\n]/g

const compactJSON = payload => {
  const sanetized = mapValuesDeep(payload, value => {
    if (typeof value !== 'string') return value
    return truncate(value, JSON_MAX_LENGTH)
  })

  return JSON.stringify(sanetized, null, JSON_INDENT)
    .replace(ADJACENT_OBJECTS, '}, {')
    .replace(ARRAY_OPENING_OBJECT, '[{')
    .replace(ARRAY_CLOSING_OBJECT, '}]')
}

const compactText = payload => {
  return payload
    .split('\n')
    .map(str => truncate(str, TEXT_MAX_LENGTH))
    .join('\n')
}

const content = (payload, contentType) =>
  contentType === 'json' ? compactJSON(payload) : compactText(payload)

const grammarName = contentType => (contentType === 'json' ? 'js' : 'text')

const HIGHLIGHT_CHUNK_LINES = 2000

let prism

const loadPrism = () => {
  const sandbox = { module: { exports: {} } }
  vm.runInNewContext(readFileSync(path.resolve(__dirname, 'prism.js'), 'utf8'), sandbox)
  return sandbox.module.exports
}

const highlight = async (code, grammar) => {
  prism = prism || loadPrism()
  const lines = code.split('\n')
  const chunks = []
  for (let start = 0; start < lines.length; start += HIGHLIGHT_CHUNK_LINES) {
    if (start > 0) await yieldToEventLoop()
    const chunk = lines.slice(start, start + HIGHLIGHT_CHUNK_LINES).join('\n')
    chunks.push(prism.highlight(chunk, prism.languages[grammar], grammar))
  }
  return chunks.join('\n')
}

const escapeHtml = str =>
  str.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

module.exports = async (payload, { contentType, theme }) => {
  const themeIsLink = theme.startsWith('<link')
  const css = themeIsLink ? resetCSS : `${resetCSS}\n${theme}`
  const grammar = grammarName(contentType)
  const lang = `language-${grammar}`
  const code = await highlight(content(payload, contentType), grammar)

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  ${css}
</head>
<body id="screenshot">
  <pre class="${lang}" tabindex="0"><code class="${lang}">${code}</code></pre>${
    themeIsLink ? `\n  ${theme}` : ''
  }
</body>
</html>`
}

module.exports.escapeHtml = escapeHtml
