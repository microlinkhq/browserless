<div align="center">
  <img style="width: 500px; margin:3rem 0 1.5rem;" src="https://github.com/microlinkhq/browserless/raw/master/static/logo-banner.png#gh-light-mode-only" alt="browserless">
  <img style="width: 500px; margin:3rem 0 1.5rem;" src="https://github.com/microlinkhq/browserless/raw/master/static/logo-banner-light.png#gh-dark-mode-only" alt="browserless">
  <br><br>
  <a href="https://microlink.io"><img src="https://img.shields.io/badge/powered_by-microlink.io-blue?style=flat-square&color=%23EA407B" alt="Powered by microlink.io"></a>
  <img src="https://img.shields.io/github/tag/microlinkhq/browserless.svg?style=flat-square" alt="Last version">
  <a href="https://coveralls.io/github/microlinkhq/browserless"><img src="https://img.shields.io/coveralls/microlinkhq/browserless.svg?style=flat-square" alt="Coverage Status"></a>
  <a href="https://www.npmjs.org/package/browserless"><img src="https://img.shields.io/npm/dm/browserless.svg?style=flat-square" alt="NPM Status"></a>
  <br><br>
</div>

> @browserless/goto: Go to a page aborting unnecessary requests.

See the [Go To section](https://browserless.js.org/#/?id=gotopage-options) on our website for more details.

## Install

Using npm:

```sh
npm install @browserless/goto --save
```

## About

This package provides **advanced page navigation** with built-in ad blocking, smart waiting strategies, and extensive customization options. It's the core navigation engine that powers all browserless page loading operations.

### What this package does

The `@browserless/goto` package allows you to:

- **Navigate to pages** with optimized loading and smart waiting strategies
- **Block ads and trackers** using a [Ghostery ad-blocker](https://github.com/ghostery/adblocker) engine built at publish time and shipped in the package
- **Inject scripts, modules, and styles** into pages
- **Emulate devices** with viewport, user agent, and media features
- **Intercept and abort requests** by resource type
- **Handle cookies and HTTP authentication**

### Usage

```js
const createGoto = require('@browserless/goto')
const puppeteer = require('puppeteer')

const goto = createGoto({ 
  timeout: 30000,
  defaultDevice: 'Macbook Pro 13'
})

const browser = await puppeteer.launch()
const page = await browser.newPage()

const { response, device, error } = await goto(page, {
  url: 'https://example.com',
  adblock: true,
  waitUntil: 'auto'
})
```

### Options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `url` | `string` | — | Target URL to navigate to |
| `html` | `string` | — | HTML content to render (instead of URL) |
| `adblock` | `boolean` | `true` | Enable built-in ad blocker |
| `hideBlockedFrames` | `boolean` | `false` | Hide the iframes the ad blocker blocks instead of removing them. See [Blocked iframes](#blocked-iframes) |
| `waitUntil` | `string\|string[]` | `'auto'` | Navigation wait condition |
| `timeout` | `number` | `30000` | Navigation timeout in ms |
| `device` | `string` | `'Macbook Pro 13'` | Device to emulate; a desktop device supplies the viewport, while the platform token inside the user agent follows the host OS |
| `headers` | `object` | `{}` | Extra HTTP headers. The ones that can hold a secret go only to the origin of `url`, see [Credentials](#credentials) |
| `javascript` | `boolean` | `true` | Enable/disable JavaScript |
| `idleWaitInBudget` | `boolean` | `false` | Give the network idle wait of `waitUntil: 'auto'` only what is left of the navigation budget. See [Idle wait budget](#idle-wait-budget) |
| `keepLateResponse` | `boolean` | `false` | Return the main document's response when the navigation doesn't finish in time. See [Late load](#late-load) |
| `notifications` | `boolean` | `false` | Allow the notifications permission prompt |
| `postLoadInBudget` | `boolean` | `false` | End the steps after the navigation with the navigation budget. See [Post-load budget](#post-load-budget) |
| `animations` | `boolean` | `false` | Enable CSS animations |
| `colorScheme` | `string` | — | `'light'` or `'dark'` preference |
| `flattenShadowDOM` | `boolean` | `false` (`true` for `html()`) | Serialize open shadow DOM into HTML (mutates the page DOM; closed shadow roots are skipped) |
| `mediaType` | `string` | — | CSS media type (`'screen'`, `'print'`) |
| `timezone` | `string` | — | Timezone to emulate |
| `brandedClientHints` | `boolean` | `false` | Send client hints for a Microsoft Edge (`Edg/`, `EdgA/`) or Opera (`OPR/`) user agent, naming its brand instead of Google Chrome. Without it, such an agent gets none |
| `authenticate` | `object` | — | HTTP authentication credentials |
| `scripts` | `string\|string[]` | — | Scripts to inject |
| `modules` | `string\|string[]` | — | ES modules to inject |
| `styles` | `string\|string[]` | — | Stylesheets to inject |
| `click` | `string\|string[]` | — | CSS selectors to click |
| `scroll` | `string` | — | CSS selector to scroll into view |
| `abortTypes` | `string[]` | `[]` | Resource types to abort |
| `stubImages` | `boolean` | `false` | Answer the images in `abortTypes` with a transparent pixel instead of aborting them |
| `stubStylesheets` | `boolean` | `false` | Answer the stylesheets in `abortTypes` with an empty `200` instead of aborting them |
| `waitForSelector` | `string` | — | Wait for selector to appear |
| `waitForFunction` | `string` | — | Wait for function to return truthy |
| `waitForTimeout` | `number` | — | Wait for specified milliseconds |
| `waitOutsideBudget` | `boolean` | `false` | Set `waitForTimeout` aside from `timeout` before the other steps share it. See [Wait outside the budget](#wait-outside-the-budget) |
| `onPageRequest` | `function` | — | Request handler that resolves every intercepted request on the page. See [Request interception](#request-interception) |

### Smart waiting with `waitUntil: 'auto'`

The default `'auto'` mode intelligently waits for page readiness:

```js
// Auto mode combines 'load' with 'networkidle2' smartly
await goto(page, { url: 'https://example.com', waitUntil: 'auto' })

// Standard Puppeteer wait conditions also supported
await goto(page, { url: 'https://example.com', waitUntil: 'networkidle0' })
await goto(page, { url: 'https://example.com', waitUntil: ['load', 'domcontentloaded'] })
```

Auto mode waits for `load`, then for the network to settle the way Puppeteer's `networkidle2` does: at most 2 requests in flight for 500 ms. The part of that window the page was already quiet for before the wait started is credited, so a page that settled early does not pay the full window.

Pass `waitUntilAuto` to replace that last step. `goto` calls it as `waitUntilAuto(page, { response, timeout, isLateResponse })`, where `response` is the navigation response and `timeout` is the navigation timeout `page.goto` got, a fixed budget rather than the time left unless you pass [`idleWaitInBudget`](#idle-wait-budget) or [`postLoadInBudget`](#post-load-budget). `isLateResponse` is `true` when `response` comes from [`keepLateResponse`](#late-load). Your function returns a promise settled with `p-reflect`'s shape, `{ isFulfilled, isRejected, ... }`, as the default does. The default, exposed as `goto.waitUntilAuto`, also takes `credit: false` to ask for the full window with no credit.

### Idle wait budget

The navigation budget is two thirds of `timeout`. `page.goto` gets 7/8 of it, and by default the network idle wait of `waitUntil: 'auto'` gets those 7/8 again, whatever the navigation already spent. A page whose `load` came in time but whose network never settles can then outlast a caller that expects the whole `timeout` back.

Pass `idleWaitInBudget: true` to end that wait with the navigation budget:

```js
const { response } = await goto(page, { url, timeout: 9500, idleWaitInBudget: true })
```

The wait gets the time left of the budget, counted from the start of the navigation, so the time spent in between, such as in `waitForSelector` or `waitForTimeout`, counts too, except a wait set aside with [`waitOutsideBudget`](#wait-outside-the-budget). It never gets more than it gets without the option, and with nothing left it gets 1 ms. A `waitUntilAuto` of your own receives the same value as `timeout`. `@browserless/pdf` passes one and sizes its viewport settle from that value, never below the action timeout, so a PDF of a slow page settles for less with the option on. `@browserless/screenshot` passes one too, but its screenshots settle for the action timeout whatever the value.

### Post-load budget

After the navigation, `goto` runs its own steps: consent and overlay dismissal with `adblock`, the style of `animations: false`, the injections of `mediaType`, `modules`, `scripts` and `styles`, `click`, `scroll` and `flattenShadowDOM`. Each gets the action timeout, 1/11 of the navigation budget. On a page whose main thread is busy, every step waits for it and spends its whole timeout, so after a late `load` they run past the navigation budget into the time a caller keeps for reading the page.

Pass `postLoadInBudget: true` to end those steps with the navigation budget:

```js
const { response } = await goto(page, { url, timeout: 9500, keepLateResponse: true, postLoadInBudget: true })
```

- Each step gets the action timeout or what is left of the budget, counted from the start of the navigation, whichever is less.
- A step with nothing left is skipped and never started, so it queues no work ahead of the caller's reads. A step that started and then timed out can still be running in the page. A skipped `flattenShadowDOM` sets `error` to a `TimeoutError` when nothing set it before, as a timed-out one does.
- The network idle wait of `waitUntil: 'auto'` ends with the budget, as with [`idleWaitInBudget`](#idle-wait-budget), less the action timeout when `flattenShadowDOM` is set, so the flattening that follows it still runs.
- `waitForSelector`, `waitForFunction` and `waitForTimeout` keep their own timeouts. The time they take counts against the budget, except a wait set aside with [`waitOutsideBudget`](#wait-outside-the-budget).

A page that answers in time and has an idle main thread runs every step as without the option.

### Wait outside the budget

`goto` divides `timeout` between the navigation and the steps after it without looking at `waitForTimeout`. A caller that gives a longer `timeout` to fit a long wait also gives a longer one to a page whose `load` never comes, and the two together can outlast it.

Pass `waitOutsideBudget: true`, with a `timeout` that includes the wait, to set it aside first:

```js
const { response } = await goto(page, { url, timeout: 19500, waitForTimeout: 10000, waitOutsideBudget: true })
```

- Every other step of `goto` gets the time it would get with `timeout: 9500` and no wait. The time spent in `waitForTimeout` counts against no budget.
- A navigation to a `url` that fails or doesn't finish in time, so `response` is `undefined`, skips the wait. With `keepLateResponse`, a document that arrived late has a response, so it keeps the wait. So does a navigation that succeeds with a `null` response, such as one to a hash of the same page.
- An `html` document keeps the wait even when its `load` never comes, since the page already holds it.
- A wait as long as `timeout` or longer is not set aside, and runs as without the option.
- What `@browserless/screenshot` and `@browserless/pdf` do outside `goto` still takes its timeouts from the whole `timeout`.

### Late load

The navigation waits for `load` for 7/8 of two thirds of `timeout`. A page whose `load` never comes in time, such as one with a subresource that never finishes, gets `response: undefined`, although its document arrived.

Pass `keepLateResponse: true` to get that document's response instead:

```js
const { response } = await goto(page, { url, timeout: 9500, keepLateResponse: true })
```

The response is the one of the last main frame document that reached `DOMContentLoaded` before the timeout, so the page holds the whole parsed document. It's returned for any navigation that doesn't finish in time, including a `waitUntil: 'networkidle0'` that never settles:

- After a redirect, it is the final response, with the redirect in `response.request().redirectChain()`.
- When the page navigates again by itself, it is the response of the document the page ended on.
- When the page committed a document that is still being parsed, there is no response, because the page holds only part of that document.
- When the page ends on a document the navigation did not load from the network, such as one restored from the back/forward cache or activated from a prerender, there is no response.

`error` can still hold the navigation timeout next to a late response, so check `response` first.

A late response skips the network idle wait of `waitUntil: 'auto'`. The navigation already spent its share of `timeout`, and a page whose `load` never came seldom goes idle, so that wait would take the time left to read the page. A `waitUntilAuto` of your own still runs, with the late response and `isLateResponse: true`, so it can skip its own wait on a late page too. Passing `goto.waitUntilAuto` is the same as passing none, so it's skipped too.

`keepLateResponse` doesn't apply to `html`, which has no main document response.

### Built-in Ad Blocker

The package builds a [Ghostery ad-blocker](https://github.com/ghostery/adblocker) engine at publish time, shipped in the package, that blocks ads and trackers automatically. It combines Ghostery's full filter set (EasyList, EasyPrivacy, uBlock Origin filters, privacy and annoyance lists) with [HaGeZi Multi PRO](https://hagezi-mirror.dnsbunker.org). HaGeZi rules apply to third-party requests only, so a listed company's own site keeps loading its resources:

```js
// Enabled by default
await goto(page, { url: 'https://example.com', adblock: true })

// Disable for specific pages
await goto(page, { url: 'https://example.com', adblock: false })

// The adblocker can be disabled mid-session
page.disableAdblock()
```

#### Blocked iframes

The ad blocker removes from the page the iframes whose address it blocks. A page script that keeps a reference to such an iframe then finds its `contentWindow` set to `null`. Some consent managers message an iframe of their own like this, and retry when the message fails: a retry that throws can turn their retry count into a string, so the retries never end, the tab grows by gigabytes in seconds and stops answering.

With `hideBlockedFrames: true`, those iframes stay in the page with `display: none !important`, which a later style change from the page does not undo, short of the page writing its own inline `!important` `display` more than ten times. The request for their document is aborted, so nothing runs inside them. This also covers iframes the page adds or points at a blocked address after it loads. They are invisible in a screenshot, and the page scripts that talk to them stop on their own retry limit:

```js
await goto(page, { url: 'https://example.com', hideBlockedFrames: true })
```

The package also ships the filters the engine was built from. When your install resolves an adblocker version that cannot read the prebuilt engine, the first navigation parses those filters instead. That takes about a second, once per process, and downloads nothing.

The engine is loaded by the first navigation of the process, within that navigation's step budget (`timeout` × 2/3 × 1/11, so 576ms for `timeout: 9500`). When the budget runs out first, the navigation goes on, and the ads it requests until the engine is ready are not blocked. Call `goto.warmup()` before the first navigation to rule that out:

```js
const goto = createGoto({ timeout: 30000 })
await goto.warmup()
```

Once the engine is loaded, a step that runs out of budget still blocks: Chrome gets the command that turns interception on before the one that navigates.

Cookie consent handling (opt-out) is included as part of `adblock: true` and powered by [duckduckgo/autoconsent](https://github.com/duckduckgo/autoconsent).

`adblock: true` also dismisses generic announcement dialogs that autoconsent does not cover: ARIA dialogs (`role="dialog"`, `role="alertdialog"`, `aria-modal`, `<dialog open>`) with no consent language and a single acknowledge-style button ("I understand", "Got it", "OK", or an `aria-label="close"` button). Dialogs containing form fields are left untouched unless they expose an explicit close button, and only `<button>` elements are clicked so a dismissal can never navigate. It also covers notification/push opt-in overlays that carry no dialog role, such as the one AliExpress renders over its header: those are clicked only when the copy is about notifications, the overlay sits in a positioned container smaller than the viewport, it holds no form fields and no consent language, and it exposes an explicitly dismissive control ("Not now", "No permitir", "Nicht jetzt", an `aria-label="close"` affordance). The affirmative control ("Allow", "Permitir") is never clicked, and a control inside a link is skipped so a dismissal cannot navigate.

### Notifications

Notifications are denied by default, so sites skip the overlays they render to ask for them. `Notification.permission` and `navigator.permissions.query({ name: 'notifications' })` both read `denied`, the pair of values Chrome reports for a user who blocked notifications, and `window.Notification` stays exposed as in stock Chrome.

The permission belongs to the page's browser context and is applied on every navigation, so pages sharing a context share the value, and a page driven without `goto` keeps Chrome's default.

```js
// denied (default)
await goto(page, { url: 'https://example.com' })

// Chrome's out-of-the-box state, where `Notification.permission` reads `default`
await goto(page, { url: 'https://example.com', notifications: true })
```

### Script and style injection

Inject external resources or inline code:

```js
await goto(page, {
  url: 'https://example.com',
  // External URLs
  scripts: ['https://cdn.example.com/library.js'],
  // ES modules
  modules: ['https://cdn.example.com/module.mjs'],
  // CSS (URLs, paths, or inline)
  styles: [
    'https://cdn.example.com/styles.css',
    'body { background: red; }'
  ]
})
```

### Request interception

Abort specific resource types to speed up navigation:

```js
await goto(page, {
  url: 'https://example.com',
  abortTypes: ['image', 'stylesheet', 'font', 'media']
})
```

`abortTypes` owns request interception for the call. When the call ends, goto turns interception off unless adblock or an `onPageRequest` handler still uses it. That includes interception you turned on with `page.setRequestInterception(true)`: goto cannot see it, so your own `request` handler stops receiving interceptable requests.

To route requests yourself, pass `onPageRequest`. goto turns interception on, keeps it on after the call, and sends each request on the page to your handler, so the handler must resolve every request it gets. Resolve with a priority, so `abortTypes` and adblock still apply to the same request:

```js
const { DEFAULT_INTERCEPT_RESOLUTION_PRIORITY } = require('puppeteer')

await goto(page, {
  url: 'https://example.com',
  abortTypes: ['image', 'stylesheet', 'font', 'media'],
  onPageRequest: request => {
    console.log('Request:', request.url())
    if (request.isInterceptResolutionHandled()) return
    return request.continue(request.continueRequestOverrides(), DEFAULT_INTERCEPT_RESOLUTION_PRIORITY)
  }
})
```

A handler that calls `request.continue()` or `request.respond()` without a priority resolves the request at once, before `abortTypes` can abort it. Skip a request that `request.isInterceptResolutionHandled()` reports as resolved: adblock enabled by an earlier goto resolves the requests it blocks before your handler runs, and resolving one again rejects with `Request is already handled!`.

### Device emulation

```js
// Use preset device
await goto(page, { url: 'https://example.com', device: 'iPhone 13' })

// Custom viewport
await goto(page, {
  url: 'https://example.com',
  viewport: { width: 1920, height: 1080 }
})

// Custom headers
await goto(page, {
  url: 'https://example.com',
  headers: {
    'user-agent': 'custom-agent',
    'cookie': 'session=abc123'
  }
})
```

Device names are matched loosely, so `'macbook pro 13'` finds `'Macbook Pro 13'`; the same lookup serves `device` and the `defaultDevice` factory option. The user agent of a device without a `headers['user-agent']` of your own advertises the Chrome version of the running browser. The `headers` object you pass is never modified.

### Credentials

A header that can hold a secret, such as `authorization` or a custom `x-session-token`, is sent only with the requests to the exact origin of `url`. Another subdomain, a third-party image or script and a redirect to another origin never get it. That is also what Chrome does with its own HTTP login.

```js
await goto(page, {
  url: 'https://example.com',
  headers: {
    authorization: 'Bearer token', // only https://example.com
    'accept-language': 'es' // every request
  }
})
```

Every request gets `accept`, `accept-encoding`, `accept-language`, `cache-control`, `dnt`, `referer`, `sec-gpc`, `sec-ch-*` and `user-agent`. Any other name counts as a secret, except `sec-fetch-*`, which the browser sets on its own. `cookie` is set as cookies for the host of `url`.

When `url` is missing, as in `goto(page, { html })`, no request gets them. The next navigation of a page replaces them, and one without headers removes them. `page.setExtraHTTPHeaders` does not reach them.

While they are set, the page bypasses service workers, since the requests a worker makes cannot carry them. WebSocket handshakes never get them either. Requests to that origin from a cross-site iframe do get them, also when the browser runs the frame in its own process. A header Chrome refuses, such as a value with a line break, is dropped and the request goes on without the credentials.

### Return value

The `goto` function returns:

```js
const { response, device, error } = await goto(page, { url })

// response: Puppeteer Response object (or undefined if navigation failed or timed out, see keepLateResponse)
// device: { userAgent, viewport } used for the request
// error: Error object if navigation failed
```

### How it fits in the monorepo

This is the **core navigation engine** used by the entire browserless ecosystem:

| Consumer | Purpose |
|----------|---------|
| `browserless` (core) | Powers `.goto()`, `.html()`, `.text()`, `.pdf()`, `.screenshot()` |
| `@browserless/screenshot` | Navigation before capturing screenshots |
| `@browserless/pdf` | Navigation before generating PDFs |
| `@browserless/function` | Navigation for sandboxed function execution |
| `@browserless/lighthouse` | Navigation for Lighthouse audits |

### Dependencies

| Package | Purpose |
|---------|---------|
| `@browserless/devices` | Device descriptor lookups and emulation |
| `@ghostery/adblocker-puppeteer` | Ad and tracker blocking |
| `debug-logfmt` | Structured debug logging |
| `is-url-http` | Detect if value is URL for injection |
| `p-reflect` / `p-timeout` | Promise utilities for timeouts |
| `shallow-equal` | Viewport comparison optimization |
| `timeweb` | Virtual clock source, patched and exported as `timeweb` for `@browserless/capture` frames and `@browserless/brand` |
| `tough-cookie` | Cookie string parsing |

## License

**@browserless/goto** © [Microlink](https://microlink.io), released under the [MIT](https://github.com/microlinkhq/browserless/blob/master/LICENSE.md) License.<br>
Authored and maintained by [Microlink](https://microlink.io) with help from [contributors](https://github.com/microlinkhq/browserless/contributors).

The [logo](https://thenounproject.com/term/browser/288309/) has been designed by [xinh studio](https://xinh.studio).

> [microlink.io](https://microlink.io) · GitHub [microlinkhq](https://github.com/microlinkhq) · X [@microlinkhq](https://x.com/microlinkhq)
