'use strict'

const MAX_PRELUDE_LENGTH = 1000
const MAX_DECLARATION_LENGTH = 2000
const BLOCK_TOKEN = /[{}"'()\\;]/g
const DECLARATION_TOKEN = /["'()\\;]/g
const noop = () => {}

const skipString = (text, start) => {
  const quote = text[start]
  let index = start + 1
  while (index < text.length) {
    const char = text[index]
    if (char === '\\') index += 2
    else if (char === quote || char === '\n') return index + 1
    else index++
  }
  return index
}

const COMMENT_TOKEN = /url\(|["'\\]|\/\*/gi
const WHITESPACE = /\s/
const QUOTES = new Set(['"', "'"])

const skipUrl = (text, start) => {
  let index = start
  while (index < text.length && WHITESPACE.test(text[index])) index++
  if (index === text.length || QUOTES.has(text[index])) return index
  const end = text.indexOf(')', index)
  return end === -1 ? text.length : end + 1
}

const stripComments = text => {
  if (!text.includes('/*')) return text
  const tokens = new RegExp(COMMENT_TOKEN)
  let stripped = ''
  let from = 0
  let match
  while ((match = tokens.exec(text))) {
    const { index } = match
    const token = match[0]
    if (token === '\\') tokens.lastIndex = index + 2
    else if (token === '"' || token === "'") tokens.lastIndex = skipString(text, index)
    else if (token !== '/*') tokens.lastIndex = skipUrl(text, index + token.length)
    else {
      stripped += text.slice(from, index)
      const end = text.indexOf('*/', index + 2)
      if (end === -1) return stripped
      from = tokens.lastIndex = end + 2
    }
  }
  return stripped + text.slice(from)
}

const toDeclaration = (block, start, end, declarations) => {
  if (end - start > MAX_DECLARATION_LENGTH) return
  const text = block.slice(start, end)
  const separator = text.indexOf(':')
  if (separator > 0) {
    declarations.push([
      text.slice(0, separator).trim().toLowerCase(),
      text.slice(separator + 1).trim()
    ])
  }
}

const splitDeclarations = block => {
  const declarations = []
  const tokens = new RegExp(DECLARATION_TOKEN)
  let start = 0
  let depth = 0
  let match
  while ((match = tokens.exec(block))) {
    const { index } = match
    const token = match[0]
    if (token === '\\') tokens.lastIndex = index + 2
    else if (token === '"' || token === "'") tokens.lastIndex = skipString(block, index)
    else if (token === '(') depth++
    else if (token === ')') depth = Math.max(0, depth - 1)
    else if (depth === 0) {
      toDeclaration(block, start, index, declarations)
      start = index + 1
    }
  }
  toDeclaration(block, start, block.length, declarations)
  return declarations
}

const scanCss = (
  source,
  { onRule = noop, onPrelude = noop, onStatement = noop, skipBlock = () => false } = {}
) => {
  const text = stripComments(source)
  const preludes = []
  const tokens = new RegExp(BLOCK_TOKEN)
  let segmentStart = 0
  let statementStart = 0
  let depth = 0
  let skippedFrom = 0
  let match

  const isSkipping = () => skippedFrom > 0

  const emitBlock = end => {
    if (!isSkipping() && text.slice(segmentStart, end).trim()) {
      onRule({ preludes, block: text.slice(segmentStart, end) })
    }
  }

  while ((match = tokens.exec(text))) {
    const { index } = match
    const token = match[0]
    if (token === '\\') {
      tokens.lastIndex = index + 2
    } else if (token === '"' || token === "'") {
      tokens.lastIndex = skipString(text, index)
    } else if (token === '(') {
      depth++
    } else if (token === ')') {
      depth = Math.max(0, depth - 1)
    } else if (depth > 0) {
      continue
    } else if (token === ';') {
      if (preludes.length === 0) onStatement(text.slice(statementStart, index).trim())
      statementStart = index + 1
    } else if (token === '{') {
      emitBlock(statementStart)
      const wholePrelude = text.slice(statementStart, index).trim()
      const prelude = wholePrelude.slice(0, MAX_PRELUDE_LENGTH)
      preludes.push(prelude)
      if (!isSkipping() && skipBlock(wholePrelude)) skippedFrom = preludes.length
      if (!isSkipping()) onPrelude(prelude)
      segmentStart = statementStart = index + 1
    } else {
      emitBlock(index)
      if (preludes.length === skippedFrom) skippedFrom = 0
      preludes.pop()
      segmentStart = statementStart = index + 1
    }
  }
}

const SPLIT_TOKEN = /["'()\\,]/g

const splitTopLevel = value => {
  const parts = []
  const tokens = new RegExp(SPLIT_TOKEN)
  let start = 0
  let depth = 0
  let match
  while ((match = tokens.exec(value))) {
    const { index } = match
    const token = match[0]
    if (token === '\\') tokens.lastIndex = index + 2
    else if (token === '"' || token === "'") tokens.lastIndex = skipString(value, index)
    else if (token === '(') depth++
    else if (token === ')') depth = Math.max(0, depth - 1)
    else if (depth === 0) {
      parts.push(value.slice(start, index))
      start = index + 1
    }
  }
  parts.push(value.slice(start))
  return parts
}

module.exports = { scanCss, skipString, splitDeclarations, splitTopLevel, stripComments }
