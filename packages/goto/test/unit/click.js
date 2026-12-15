'use strict'

const { default: test } = require('ava')

const { runServer, getBrowserContext } = require('@browserless/test')

const clickSelector = require('../../src/click')

const COUNT_CLICKS = 'window.__clicks = (window.__clicks || 0) + 1'

const styledButton = css =>
  JSON.stringify(`<style>${css}</style><button onclick="${COUNT_CLICKS}"><slot></slot></button>`)

const SHADOW_COMPONENTS = `<script>
  const define = (name, html) =>
    customElements.define(name, class extends HTMLElement {
      constructor () {
        super()
        this.attachShadow({ mode: 'open' }).innerHTML = html
      }
    })
  define('x-button', '<button onclick="${COUNT_CLICKS}"><slot></slot></button>')
  define('x-outer', '<x-button><slot></slot></x-button>')
  define('x-link', '<p style="width:12em;line-height:4em">Read the full <a href="#" onclick="${COUNT_CLICKS}"><slot></slot></a></p>')
  define('x-after-cover', ${styledButton(
    ':host::after { content: ""; position: fixed; inset: 0 }'
  )})
  define('x-before-cover', ${styledButton(
    ':host::before { content: ""; position: fixed; inset: 0 }'
  )})
  define('x-static-after', ${styledButton(':host::after { content: " >" }')})
  define('x-empty-after', ${styledButton(':host::after { position: fixed; inset: 0 }')})
  define('x-covered', '<button onclick="${COUNT_CLICKS}">Hidden</button><div style="position:fixed;inset:0"></div>')
</script>`

const OVERLAY = '<div style="position:fixed;inset:0"></div>'

const click = async (t, body, selector) => {
  const browserless = await getBrowserContext(t)
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html; charset=utf-8')
    res.end(`<html><body>${SHADOW_COMPONENTS}${body}</body></html>`)
  })
  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, { url, adblock: false })
    const error = await clickSelector(page, selector).then(
      () => null,
      error => error.message
    )
    return { error, clicks: await page.evaluate(() => window.__clicks || 0) }
  })
  return run()
}

test('clicks an uncovered button', async t => {
  t.deepEqual(await click(t, `<button onclick="${COUNT_CLICKS}">Go</button>`, 'button'), {
    error: null,
    clicks: 1
  })
})

test('clicks a shadow button whose slotted label is reported as its own host', async t => {
  t.deepEqual(await click(t, '<x-button>Sign in</x-button>', 'x-button >>> button'), {
    error: null,
    clicks: 1
  })
})

test('clicks a shadow button whose label is slotted through an outer shadow host', async t => {
  t.deepEqual(await click(t, '<x-outer>Sign in</x-outer>', 'x-outer >>> x-button >>> button'), {
    error: null,
    clicks: 1
  })
})

test('clicks a shadow link whose slotted label wraps onto a second line', async t => {
  t.deepEqual(await click(t, '<x-link>terms and conditions of service</x-link>', 'x-link >>> a'), {
    error: null,
    clicks: 1
  })
})

test('does not click a button covered by an overlay', async t => {
  const { error, clicks } = await click(
    t,
    `<button onclick="${COUNT_CLICKS}">Go</button>${OVERLAY}`,
    'button'
  )
  t.is(clicks, 0)
  t.regex(error, /^Node is covered by <div>/)
})

test('does not click a shadow button covered by an overlay inside its shadow root', async t => {
  const { error, clicks } = await click(t, '<x-covered></x-covered>', 'x-covered >>> button')
  t.is(clicks, 0)
  t.regex(error, /^Node is covered by <div>/)
})

for (const host of ['x-after-cover', 'x-before-cover']) {
  test(`does not click a shadow button its host covers with a positioned pseudo-element: ${host}`, async t => {
    const { error, clicks } = await click(t, `<${host}>Sign in</${host}>`, `${host} >>> button`)
    t.is(clicks, 0)
    t.is(error, `Node is covered by <${host}> at the click point`)
  })
}

for (const host of ['x-static-after', 'x-empty-after']) {
  test(`clicks a slotted shadow button whose host pseudo-element paints no overlay: ${host}`, async t => {
    t.deepEqual(await click(t, `<${host}>Sign in</${host}>`, `${host} >>> button`), {
      error: null,
      clicks: 1
    })
  })
}

test('rejects a missing selector with the original click error', async t => {
  const { error, clicks } = await click(t, '', '#missing')
  t.is(clicks, 0)
  t.is(error, 'No element found for selector: #missing')
})

test('rejects a hidden button as not clickable', async t => {
  const { error, clicks } = await click(
    t,
    `<button style="display:none" onclick="${COUNT_CLICKS}">Go</button>`,
    'button'
  )
  t.is(clicks, 0)
  t.is(error, 'Node is either not clickable or not an Element')
})

test('rejects an invalid selector', async t => {
  const { error, clicks } = await click(t, '', 'button[')
  t.is(clicks, 0)
  t.regex(error, /button\[/)
})
