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
  if (text.length < input.length) text = text.trimEnd() + '…'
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

const HIGHLIGHT_YIELD_EVERY_CHARS = 10000
const HIGHLIGHT_MAX_LINE_LENGTH = 1000
const HIGHLIGHT_MAX_CHARS = 100000

let prism

const loadPrism = () => {
  const sandbox = { module: { exports: {} } }
  vm.runInNewContext(readFileSync(path.resolve(__dirname, 'prism.js'), 'utf8'), sandbox)
  return sandbox.module.exports
}

const highlightLine = (line, grammar) =>
  line.length > HIGHLIGHT_MAX_LINE_LENGTH
    ? escapeText(line)
    : prism.highlight(line, prism.languages[grammar], grammar)

const escapeTail = (tail, grammar) =>
  grammar === 'js' ? `\n<span>${escapeText(tail.slice(1))}</span>` : escapeText(tail)

const highlight = async (code, grammar) => {
  prism = prism || loadPrism()
  const cut = code.indexOf('\n', HIGHLIGHT_MAX_CHARS)
  const head = cut === -1 ? code : code.slice(0, cut)
  const tail = cut === -1 ? '' : escapeTail(code.slice(cut), grammar)
  const lines = head.split('\n')
  let pending = 0
  for (let index = 0; index < lines.length; index++) {
    if (pending >= HIGHLIGHT_YIELD_EVERY_CHARS) {
      await yieldToEventLoop()
      pending = 0
    }
    pending += lines[index].length + 1
    lines[index] = highlightLine(lines[index], grammar)
  }
  return lines.join('\n') + tail
}

const escapeText = str => str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const escapeHtml = str => escapeText(str).replace(/"/g, '&quot;')

module.exports = async (payload, { contentType, theme }) => {
  const css = `${resetCSS}\n${theme}`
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
  <pre class="${lang}" tabindex="0"><code class="${lang}">${code}</code></pre>
</body>
</html>`
}

module.exports.escapeHtml = escapeHtml
