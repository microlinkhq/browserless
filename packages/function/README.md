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

> @browserless/function: Run arbitrary JavaScript inside a browser sandbox.

See the [function section](https://browserless.js.org/#/?id=function) on our website for more information.

## Install

Using npm:

```sh
npm install @browserless/function --save
```

## About

This package provides a **secure sandbox** for running arbitrary JavaScript code with runtime access to a browser page. It executes user-provided functions in an isolated VM environment, with optional access to Puppeteer's page API.

### What this package does

The `@browserless/function` package allows you to:

- **Execute arbitrary JavaScript** in a secure, isolated VM sandbox
- **Access the browser page** from within the sandbox for DOM manipulation
- **Capture console output** and execution profiling data
- **Pass custom data** to the sandboxed function at runtime
- **Handle errors gracefully** with structured result objects

### Usage

First, create a function instance by calling the factory:

```js
const createFunction = require('@browserless/function')()
```

You can optionally pass a `tmpdir` for the sandbox working directory:

```js
const createFunction = require('@browserless/function')({ tmpdir: '/tmp/functions' })
```

Pass `installSsrf` to decide which addresses the installation of the packages a function requires can connect to. It is called with each address and port before the connection opens, only `true` allows it, and it has to be synchronous. The example below uses [`ipaddr.js`](https://github.com/whitequark/ipaddr.js), which you install yourself:

```sh
npm install ipaddr.js --save
```

```js
const ipaddr = require('ipaddr.js')

const createFunction = require('@browserless/function')({
  installSsrf: address => ipaddr.process(address).range() === 'unicast'
})
```

A bundled host has to keep `isolated-function` external. Its [`installSsrf`](https://github.com/Kikobeats/isolated-function#installssrf) section details what the check covers, proxies included.

Then use it to run arbitrary JavaScript:

```js
// Simple function without page access
const code = ({ query }) => query.value * 2

const myFn = createFunction(code)
const result = await myFn('https://example.com', { query: { value: 21 } })

console.log(result)
// => { isFulfilled: true, value: 42, profiling: {...}, logging: {...} }
```

### Accessing the page

When your code references `page`, browserless automatically provides access to the Puppeteer page:

```js
const createFunction = require('@browserless/function')()

// Function with page access
const code = async ({ page }) => {
  const title = await page.title()
  const content = await page.evaluate(() => document.body.innerText)
  return { title, content }
}

const scraper = createFunction(code)
const result = await scraper('https://example.com')

console.log(result)
// => { isFulfilled: true, value: { title: 'Example', content: '...' }, ... }
```

### Available context

The sandboxed function receives these properties:

| Property | Description |
|----------|-------------|
| `url` | Target URL passed to the function (no browser required) |
| `page` | Puppeteer [Page](https://pptr.dev/api/puppeteer.page) object (if referenced in code), in the viewport it was opened with. Screenshots take its `deviceScaleFactor`. The first one reads the viewport of the page, so do not change it from outside while the function runs |
| `device` | Device descriptor with `userAgent` and `viewport` |
| `...opts` | Any custom options passed at runtime |

Pass values meant for your function under `args`. They are kept apart from the runtime options, so a value named `code`, `source` or `vmOpts` reaches your function instead of changing how it runs:

```js
const myFn = createFunction(({ code }) => code, { args: { code: 'abc' } })
await myFn('https://example.com') // => { isFulfilled: true, value: 'abc', ... }

// per-call args merge over the ones given at creation
await myFn('https://example.com', { args: { code: 'xyz' } }) // value: 'xyz'
```

`args` win over other custom options with the same name. `response` and `url` come from the runtime and win over `args`. So does `page`, when the function runs with one; a function that does not use `page` still receives `args.page`. `device` comes from the runtime, and `args` cannot set it.

### Result object

The function returns a structured result:

| Property | Description |
|----------|-------------|
| `isFulfilled` | `true` if execution succeeded, `false` if error |
| `value` | Return value (success) or error object (failure) |
| `profiling` | Execution timing and resource usage (see below) |
| `logging` | Captured console output (`log`, `warn`, `error`, etc.) |

An error the function throws is a failed result, unless `@browserless/errors` classifies it as a `BrowserlessError` (a lost page is `EBRWSRCONTEXTCONNRESET`, a protocol error `EPROTOCOL`, both retried when the function needs a browser). Then the call rejects with that error, which keeps the failed result as `error.result`, with the original error, `profiling` and `logging`. A `Protocol error` message counts only on an error named `ProtocolError`, `TargetCloseError` or `ConnectionClosedError`, the names Puppeteer gives its own: a function that throws `new Error('Protocol error: …')` gets a failed result and is not retried. The check goes by the name, so a function that sets one of them itself is classified too. A `hostPage` method that rejects with one of the three keeps its name inside the function.

An error the function does not await, such as a throw in a timer or a rejected promise nobody handles, is a failed result too when it happens before the function answers, and is classified and retried like an error it throws. After the answer, the call rejects with a `ChildProcessError` whose message ends with the error's stack. It is not retried, whatever that stack says, because the function already ran to its end.

#### Profiling

The `profiling` object contains phased timing and resource data:

| Property | Description |
|----------|-------------|
| `phases.compile` | Time to compile the sandbox script (ms) |
| `phases.spawn` | Time to spawn the child process (ms) |
| `phases.run` | Time executing the user function (ms) |
| `phases.total` | Total wall-clock time (ms) |
| `cpu` | CPU time consumed (ms) |
| `memory` | Peak memory usage (bytes) |

### Teardown

Call `.teardown()` on the factory instance to clean up sandbox resources:

```js
const createFunction = require('@browserless/function')({ tmpdir: '/tmp/functions' })

// ... use createFunction ...

await createFunction.teardown()
```

### extendPage

Attach extra methods on `page`. JSON values become async getters. Functions are inlined as async methods (`this` is the page; use a function, not an arrow, when you need `this`). If the user function only uses these methods, Chromium is not started:

```js
const myFn = createFunction(({ page }) => page.html(), {
  extendPage: { url, html }
})

const result = await myFn('https://example.com')
// => { isFulfilled: true, value: html, ... }
```

### hostPage

Attach methods on `page` that the host resolves when the user function calls them, rather than values decided before it runs. Work the function never reaches costs nothing:

```js
const myFn = createFunction(({ page }) => page.content(), {
  hostPage: { content: () => fetchThePage(url) }
})

const result = await myFn('https://example.com')
// => { isFulfilled: true, value: html, ... }, and fetchThePage ran once
```

`fetchThePage` runs because the function awaited `content`. A function returning `420` without touching `page` never triggers it, and neither does a branch it does not take:

```js
const myFn = createFunction('async ({ page }) => (false ? await page.content() : "skipped")', {
  hostPage: { content: () => fetchThePage(url) }
})

const result = await myFn('https://example.com')
// => { isFulfilled: true, value: 'skipped', ... }, and fetchThePage never ran
```

Unlike `extendPage`, the method itself stays on the host rather than being serialized into the isolate; the call travels over the channel at the moment it is made. Its arguments and its result still cross that channel, so both have to be values the channel can carry: a `BigInt`, for instance, rejects the call rather than resolving it.

Both kinds can sit on the same page, and either counts as satisfying that method, so a function using only these does not start Chromium. A name present on both is the `extendPage` value, and that host method is not reachable.

The same method and arguments resolve once per run. 32 distinct calls are allowed per run; `vmOpts.maxHostCalls` changes the cap. The isolate runs untrusted code and can reach the channel directly, so treat every argument as untrusted input. Every `hostPage` value has to be a function.

### Options

```js
const myFn = createFunction(code, {
  // Browserless instance factory
  getBrowserless: () => require('browserless')(),
  
  // Retries after a failed attempt, so `retry: 0` runs the function once.
  // The default path hands it to `createContext`, which retries on a fresh
  // browser context. The `getPage` path retries on the page `getPage` gives.
  // A function that needs no browser runs once.
  retry: 2,
  
  // Milliseconds the run may take, retries included, before the call rejects
  // with `EBRWSRTIMEOUT`, whether or not it needs a browser. Waiting on an
  // async `getBrowserless` and closing the browser context are not counted;
  // Chromium still starting up is. `0` is a 1ms budget, and anything above
  // `2 ** 31 - 1`, `Infinity` included, sets no deadline on the call.
  // Navigation still needs a finite budget, so pair it with a finite
  // `gotoOpts.timeout`.
  // Left unset, the default path keeps the browserless instance's timeout.
  // The isolate keeps running after the rejection; `vmOpts.timeout` stops it.
  timeout: 30000,
  
  // Extra methods on `page`. JSON values become async getters; functions
  // are inlined as async methods. If the function only uses these methods,
  // Chromium is not started.
  extendPage: {
    url,
    html
  },

  // Methods on `page` the host resolves when the function calls them. The
  // method stays on the host and one the function never reaches is never
  // resolved, though arguments and results still cross the channel and must
  // be values it can carry. Counts as satisfying that method, like extendPage.
  hostPage: {
    content: () => fetchThePage(url)
  },

  // Options passed to browserless.goto()
  gotoOpts: {
    scripts: ['https://cdn.example.com/library.js'],
    waitUntil: 'networkidle0'
  },
  
  // VM sandbox options (passed to isolated-function)
  vmOpts: { /* ... */ },

  // Values for your function, spread into its argument. Never read as a
  // runtime option. Must be a plain object.
  args: { code: 'abc' },

  // Whether the function reads `page`. Without it, the code is parsed on the
  // main thread to find out, so pass it when you already know. It describes
  // this code only: a per-call `code` override is still parsed. With `true`,
  // the code is still parsed to tell whether Chromium has to start.
  usesPage: true,

  // What the function does with `page`, from `pageAccessOf(code)` (exported
  // next to `createFunction`: `require('@browserless/function').pageAccessOf`). Pass it
  // when you analyzed the code elsewhere, such as on a worker thread: it is
  // plain data, so it crosses `postMessage`, and with it nothing is parsed on
  // this thread. Whether Chromium starts is still decided here, against this
  // call's `extendPage` and `hostPage`. `usesPage` and `needsBrowser: true`
  // still take precedence. Like `usesPage`, it describes this code only: a
  // per-call `code` override is still parsed.
  pageAccess: pageAccessOf(code),

  // Run against a page that is already navigated, instead of creating a
  // context and navigating. It replaces that path, so `getBrowserless` is not
  // consulted when it is set. No `goto` happens and the page is never closed:
  // whoever supplied it owns its lifetime. Pass `response` when you have it,
  // so the function still sees `_response`. `timeout` bounds how long the
  // caller waits. It leaves the page open, and the snippet plus its isolate
  // subprocess keep running until the snippet returns or the page is closed.
  // `device` and `response` are optional. Without a device, the `{ userAgent,
  // viewport }` a snippet sees is read off the page, so it matches what the
  // default path reports; pass your own to override it.
  getPage: async () => ({ page, device, response }),

  // Called with the error of a failed `getPage` attempt, before deciding
  // whether to retry it. Being called does not mean another attempt follows:
  // it also runs on the last attempt and on an error that is not retried. A
  // timeout, an `AbortError`, a `TypeError` (other than a network one) and a
  // thrown value that is not an `Error` end the call at once, without calling
  // it. Throw, or reject, to stop retrying:
  // the call rejects with that error, unless `timeout` expires first while it
  // is pending, in which case the timeout error wins. Use it when you know the
  // failure will happen again, such as a command your sandbox denied.
  onAttemptFailed: error => {
    if (isDeterministic(error)) throw error
  }
})
```

Reusing a page the caller already loaded, so the target is fetched once.
`getPage` replaces the context-and-navigate path, so `getBrowserless` is not
consulted on this call:

```js
const { page, response } = await somethingThatAlreadyNavigated(url)

const result = await createFunction(code, {
  getPage: async () => ({ page, response })
})(url)

await page.close()
```

The snippet runs in an isolate connected over `browserWSEndpoint`, so
`page.browser()` reaches every page on that browser, not only the one it was
handed. `strictTarget` decides which page that is, not what it can reach. This
was already true of the navigating path, and it matters more once one context is
shared across tasks: treat sharing as a trust boundary this package cannot
enforce for you.

`timeout` rejects the call and leaves the page open. The snippet and its
isolate subprocess keep running, so treat the page as busy: leave it alone
until that work finishes, or close it. Closing the page ends the snippet.

Retaining a page from `browserless` requires `keepPage`, since `evaluate`
closes its page as soon as it resolves:

```js
let page
await context.evaluate(
  currentPage => {
    page = currentPage
    return currentPage.content()
  },
  { keepPage: true }
)(url)
```

Retaining a page restarts its close watchdog. The new window is the
`evaluate` / `withPage` timeout, measured from handover. Finish or close the
page before that window ends. A later `getPage` call has its own timeout; the
watchdog still closes the page when the evaluate window ends, including while
that call is in progress. Set the evaluate timeout long enough to cover the
follow-up work. An evaluate timeout above `2 ** 31 - 1` sets no window: the
watchdog is skipped and the retained page stays open until you close it or its
browser context closes.

### Examples

#### Interact with page elements

```js
const createFunction = require('@browserless/function')()

const code = async ({ page }) => {
  await page.waitForSelector('button.submit')
  await page.type('input', 'test@test.com', { delay: 200 })
  await page.click('button.submit')
  await page.waitForNavigation()
  return page.title()
}

const clickAndGetTitle = createFunction(code)
const result = await clickAndGetTitle('https://example.com')
```

#### Inject external scripts

```js
const createFunction = require('@browserless/function')()

const code = ({ page }) => page.evaluate('jQuery.fn.jquery')

const getjQueryVersion = createFunction(code, {
  gotoOpts: {
    scripts: ['https://code.jquery.com/jquery-3.6.0.min.js']
  }
})

const result = await getjQueryVersion('https://example.com')
// => { isFulfilled: true, value: '3.6.0', ... }
```

#### Use npm modules in sandbox

```js
const createFunction = require('@browserless/function')()

const code = async ({ page }) => {
  const _ = require('lodash')
  const text = await page.evaluate(() => document.body.innerText)
  return _.words(text).length
}

const countWords = createFunction(code)
const result = await countWords('https://example.com')
```

#### Handle errors

```js
const createFunction = require('@browserless/function')()

const code = () => {
  throw new Error('Something went wrong')
}

const myFn = createFunction(code)
const result = await myFn('https://example.com')

console.log(result.isFulfilled) // => false
console.log(result.value.message) // => 'Something went wrong'
```

### How it fits in the monorepo

This is an **extended functionality package**. It is not wired into `browserless` core — install it when you need a sandbox that can touch a page.

### Dependencies

`browserless` is an optional peer dependency: install it when you rely on the default `getBrowserless`.

| Package | Purpose |
|---------|---------|
| `@browserless/errors` | Error normalization and typed errors |
| `isolated-function` | Secure sandboxed execution via child processes |
| `require-one-of` | Resolves the `browserless` peer dependency when `getBrowserless` is omitted |
| `acorn` / `acorn-walk` | AST parsing to detect page usage in code |

## License

**@browserless/function** © [Microlink](https://microlink.io), released under the [MIT](https://github.com/microlinkhq/browserless/blob/master/LICENSE.md) License.<br>
Authored and maintained by [Microlink](https://microlink.io) with help from [contributors](https://github.com/microlinkhq/browserless/contributors).

The [logo](https://thenounproject.com/term/browser/288309/) has been designed by [xinh studio](https://xinh.studio).

> [microlink.io](https://microlink.io) · GitHub [microlinkhq](https://github.com/microlinkhq) · X [@microlinkhq](https://x.com/microlinkhq)
