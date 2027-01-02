'use strict'

const { getBrowserContext, runServer } = require('@browserless/test')
const { default: test } = require('ava')

const createPdf = require('..')

const TIMEOUT = 30000
const STRIPES = 'repeating-linear-gradient(0deg,#c84,#c84 40px,#26c 40px,#26c 80px)'
const HTML = `<!doctype html><body style="margin:0;height:20000px;background:${STRIPES}"></body>`

const minDurationOf = async (t, opts) => {
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(HTML)
  })
  const browserless = await getBrowserContext(t)
  return browserless.withPage((page, goto) => async () => {
    let seen
    await createPdf({ goto })(page)(url, {
      adblock: false,
      timeout: TIMEOUT,
      beforeScroll: ({ minDuration }) => {
        seen = minDuration
      },
      ...opts
    })
    return seen
  })()
}

for (const waitUntil of ['auto', 'load']) {
  test(`scrollStepMs reaches the scroll of a pdf that waits until ${waitUntil}`, async t => {
    const byDefault = await minDurationOf(t, { waitUntil })

    t.is(await minDurationOf(t, { waitUntil, scrollStepMs: 25 }), byDefault / 2)
  })
}
