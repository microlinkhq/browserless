'use strict'

const isolatedRealm = page =>
  typeof page.mainFrame === 'function' ? page.mainFrame().isolatedRealm() : page

const evaluateIsolated = (page, pageFunction, ...args) =>
  isolatedRealm(page).evaluate(pageFunction, ...args)

// An evaluate only serializes the function it is given, so an in-page helper
// can't be shared across evaluates by reference. The helper source is composed
// in front of `fn` on the Node side (no in-page eval, so page CSP is untouched).
const withPageHelpers = (helpers, fn) =>
  Object.defineProperty(
    // eslint-disable-next-line no-new-func
    new Function(`${helpers.join('\n')}\nreturn (${fn}).apply(null, arguments)`),
    'name',
    { value: fn.name }
  )

module.exports = { evaluateIsolated, withPageHelpers }
