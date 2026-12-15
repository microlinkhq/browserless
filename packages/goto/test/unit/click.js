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
  define('x-underline', ${styledButton(
    ':host { position: relative; display: inline-block } :host::after { content: ""; position: absolute; left: 0; right: 0; bottom: -6px; height: 2px }'
  )})
  define('x-pointer-button', ${styledButton('button { pointer-events: auto }')})
  define('x-specific-slot', ${styledButton('button slot { pointer-events: auto }')})
  define('x-outer-cover', ${styledButton('')})
  define('x-covered', '<button onclick="${COUNT_CLICKS}">Hidden</button><div style="position:fixed;inset:0"></div>')
  define('x-important-slot', ${styledButton('button slot { pointer-events: auto !important }')})
  define('x-inline-slot', '<button onclick="${COUNT_CLICKS}"><slot style="pointer-events: auto !important"></slot></button>')
  define('x-sized-slot', '<style>:host { display: block; width: 600px; height: 200px }</style><button onclick="${COUNT_CLICKS}"><slot style="display: block; font-size: 60px; line-height: 100px"></slot></button>')
  define('x-outer-auto-slot', '<style>slot { pointer-events: auto }</style><x-button><slot></slot></x-button>')
  define('x-empty-style-slot', '<button onclick="${COUNT_CLICKS}"><slot style=""></slot></button>')
  customElements.define('x-cssom-slot', class extends HTMLElement {
    constructor () {
      super()
      const root = this.attachShadow({ mode: 'open' })
      root.innerHTML = '<button onclick="${COUNT_CLICKS}"><slot></slot></button>'
      root.querySelector('slot').style.setProperty('pointer-events', 'auto', 'important')
    }
  })
  define('x-outer-pointer', '<x-pointer-button><slot></slot></x-pointer-button>')
  define('x-other-slot', '<button onclick="${COUNT_CLICKS}" style="position:fixed;top:0;left:0;width:200px;height:80px"><slot name="label"></slot></button><span style="position:fixed;top:0;left:0;font-size:80px;line-height:80px"><slot></slot></span>')
</script>`

const OVERLAY = '<div style="position:fixed;inset:0"></div>'

const click = async (t, body, selector, { inspect, headers = {} } = {}) => {
  const browserless = await getBrowserContext(t)
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html; charset=utf-8')
    for (const [name, value] of Object.entries(headers)) res.setHeader(name, value)
    res.end(
      `<html><head><style>x-outer-cover::after { content: ''; position: fixed; inset: 0 }</style></head><body>${SHADOW_COMPONENTS}${body}</body></html>`
    )
  })
  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, { url, adblock: false })
    const error = await clickSelector(page, selector).then(
      () => null,
      error => error.message
    )
    const clicks = await page.evaluate(() => window.__clicks || 0)
    return inspect
      ? { error, clicks, inspected: await page.evaluate(...inspect) }
      : { error, clicks }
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

for (const host of ['x-after-cover', 'x-before-cover', 'x-outer-cover']) {
  test(`does not click a shadow button its host covers with a positioned pseudo-element: ${host}`, async t => {
    const { error, clicks } = await click(t, `<${host}>Sign in</${host}>`, `${host} >>> button`)
    t.is(clicks, 0)
    t.is(error, `Node is covered by <${host}> at the click point`)
  })
}

for (const host of [
  'x-static-after',
  'x-empty-after',
  'x-underline',
  'x-pointer-button',
  'x-specific-slot',
  'x-important-slot',
  'x-inline-slot',
  'x-sized-slot',
  'x-empty-style-slot'
]) {
  test(`clicks a slotted shadow button whose host pseudo-element is not at the click point: ${host}`, async t => {
    t.deepEqual(await click(t, `<${host}>Sign in</${host}>`, `${host} >>> button`), {
      error: null,
      clicks: 1
    })
  })
}

test('does not click a shadow button covered by text from another slot of its host', async t => {
  const { error, clicks } = await click(
    t,
    '<x-other-slot><span slot="label">Sign in</span>WWWWWWWW</x-other-slot>',
    'x-other-slot >>> button'
  )
  t.is(clicks, 0)
  t.is(error, 'Node is covered by <x-other-slot> at the click point')
})

test('clicks a nested slotted button whose outer slot sets pointer-events', async t => {
  t.deepEqual(
    await click(
      t,
      '<x-outer-auto-slot>Sign in</x-outer-auto-slot>',
      'x-outer-auto-slot >>> x-button >>> button'
    ),
    { error: null, clicks: 1 }
  )
})

test('clicks a nested slotted button whose inner button sets pointer-events', async t => {
  t.deepEqual(
    await click(
      t,
      '<x-outer-pointer>Sign in</x-outer-pointer>',
      'x-outer-pointer >>> x-pointer-button >>> button'
    ),
    { error: null, clicks: 1 }
  )
})

const slotStyle = name => {
  const slot = document.querySelector(name).shadowRoot.querySelector('slot')
  return {
    attribute: slot.getAttribute('style'),
    pointerEvents: [
      slot.style.getPropertyValue('pointer-events'),
      slot.style.getPropertyPriority('pointer-events')
    ]
  }
}

const STYLE_ATTRIBUTES_BLOCKED = { 'content-security-policy': "style-src-attr 'none'" }

for (const [label, host, headers, attribute, pointerEvents] of [
  ['bare slot', 'x-button', {}, null, ['', '']],
  ['empty style attribute', 'x-empty-style-slot', {}, '', ['', '']],
  [
    'inline important value',
    'x-inline-slot',
    {},
    'pointer-events: auto !important',
    ['auto', 'important']
  ],
  [
    'inline value blocked by CSP',
    'x-inline-slot',
    STYLE_ATTRIBUTES_BLOCKED,
    'pointer-events: auto !important',
    ['', '']
  ],
  [
    'script value under CSP',
    'x-cssom-slot',
    STYLE_ATTRIBUTES_BLOCKED,
    'pointer-events: auto !important;',
    ['auto', 'important']
  ]
]) {
  test(`leaves the slot style as it was: ${label}`, async t => {
    t.deepEqual(
      await click(t, `<${host}>Sign in</${host}>`, `${host} >>> button`, {
        headers,
        inspect: [slotStyle, host]
      }),
      { error: null, clicks: 1, inspected: { attribute, pointerEvents } }
    )
  })
}

test('clicks a slotted shadow button on a page whose CSP blocks style attributes', async t => {
  t.deepEqual(
    await click(t, '<x-button>Sign in</x-button>', 'x-button >>> button', {
      headers: STYLE_ATTRIBUTES_BLOCKED
    }),
    { error: null, clicks: 1 }
  )
})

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
