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

> @browserless/lighthouse: Browserless Lighthouse integration using puppeteer.

See the [lighthouse section](https://browserless.js.org/#/?id=lighthouse) on our website for more information.

## Install

Using npm:

```sh
npm install @browserless/lighthouse --save
```

## About

This package provides **Google Lighthouse integration** for browserless, allowing you to run performance, accessibility, SEO, and best practices audits on any URL using your existing browserless setup.

### What this package does

The `@browserless/lighthouse` package allows you to:

- **Run Lighthouse audits** with full performance, accessibility, SEO, and PWA analysis
- **Generate reports** in JSON, HTML, or CSV formats
- **Use Lighthouse presets** for desktop or mobile configurations
- **Customize audits** by selecting specific categories or skipping certain checks
- **Reuse your existing browserless instance** for the audit

### Usage

```js
const createLighthouse = require('@browserless/lighthouse')
const createBrowser = require('browserless')

// Create a browserless instance
const browser = createBrowser()

// Create the lighthouse function with teardown support
const lighthouse = createLighthouse(async teardown => {
  const browserless = await browser.createContext()
  teardown(() => browserless.destroyContext())
  return browserless
})

// Run an audit
const report = await lighthouse('https://example.com')
console.log(report.categories.performance.score)
```

### Options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `output` | `string` | `'json'` | Report format: `'json'`, `'html'`, or `'csv'` |
| `timeout` | `number` | — | Audit timeout in milliseconds, including the wait for [its turn](#one-audit-at-a-time) |
| `preset` | `string` | — | Lighthouse preset: `'lr-desktop'`, `'lr-mobile'`, etc. An unknown name throws a `TypeError`. |
| `flags` | `object` | — | [Lighthouse flags](https://github.com/GoogleChrome/lighthouse/blob/main/docs/configuration.md) |
| `onlyAudits` | `string[]` | — | Run only specific audits |
| `skipAudits` | `string[]` | — | Skip specific audits |
| `onlyCategories` | `string[]` | — | Run only specific categories |

### One audit at a time

Lighthouse shares its timing marks across the whole process, so only one audit runs at a time: concurrent calls wait for their turn. That wait counts against each call's `timeout`, so size it for the audits ahead of it, or spread the load across processes.

A call that times out while waiting never starts. An audit that is already running when its call times out, or its page closes, holds the next one until it settles, for 5 seconds at most.

With [`auditWorker`](#keeping-the-main-thread-free), only the part that needs the page takes a turn: the next call starts while the report of the previous one is still being computed.

### Keeping the main thread free

A Lighthouse run first gathers data from the page, then computes the report from it. It analyzes the trace in the first phase, to know which elements to describe, and uses that analysis again in the second. Both steps are synchronous and can block the main thread for seconds on a heavy page. Pass `auditWorker` in the second argument of `createLighthouse` to run them on a [worker thread](https://nodejs.org/api/worker_threads.html):

```js
const lighthouse = createLighthouse(getBrowserless, { auditWorker: true })
```

It is off by default. The report is the same, except for a few `lh:computed:` entries of `timing`.

Each run starts its own worker, which ends with the report, so no memory is held between runs. A run takes about half a second longer, more on heavy pages. The main thread still receives the trace from the browser and copies the gathered data to the worker, a few ms per MB.

When the call times out or its page closes, the worker is stopped. When the worker crashes, only its call rejects, with the error of the worker. When it runs out of memory, its call rejects with the code `ERR_WORKER_OUT_OF_MEMORY`.

A worker is stopped when it uses more than 1024 MB of heap. Pass an object with `heapLimitMb`, a positive number, instead of `true` to change it:

```js
const lighthouse = createLighthouse(getBrowserless, {
  auditWorker: { heapLimitMb: 2048 }
})
```

The heap counts garbage that V8 has not collected yet, so leave some room above what an audit needs. When the process runs with a `--max-old-space-size` below `heapLimitMb` plus 1024 MB, the worker is stopped earlier: 1024 MB below that size or at half of it, whichever is higher. With a size of 64 MB, a worker that fills its heap can still abort the process.

### Loading Lighthouse before the first run

Lighthouse is loaded by the first run of the process, in one synchronous block on the main thread, whatever `auditWorker` is. On a server, every other request waits for it. Call `warmup` before the server takes traffic to load it then:

```js
const createLighthouse = require('@browserless/lighthouse')

await createLighthouse.warmup()

server.listen(3000)
```

It needs no browser, and loads the same modules a run with the default configuration does.

### Output formats

```js
// JSON (default) - returns the Lighthouse Result object (lhr)
const jsonReport = await lighthouse(url, { output: 'json' })
console.log(jsonReport.categories.performance) // 0.95

// HTML - returns the full HTML report as a string
const htmlReport = await lighthouse(url, { output: 'html' })
await fs.writeFile('report.html', htmlReport)

// CSV - returns CSV-formatted data
const csvReport = await lighthouse(url, { output: 'csv' })
```

### Lighthouse presets

Use built-in Lighthouse presets for common configurations:

```js
// Desktop configuration (higher viewport, no throttling)
const report = await lighthouse(url, { preset: 'lr-desktop' })

// Mobile configuration (smaller viewport, CPU/network throttling)
const report = await lighthouse(url, { preset: 'lr-mobile' })
```

The preset must be one Lighthouse ships: `agentic-browsing`, `default`, `desktop`, `experimental`, `full`, `lr-desktop`, `lr-mobile` or `perf`. Any other name rejects with `Unknown Lighthouse preset`, and the error lists the valid names, before a browser is started.

### Customizing audits

```js
// Run only specific audits
const report = await lighthouse(url, {
  onlyAudits: ['first-contentful-paint', 'largest-contentful-paint']
})

// Run only specific categories
const report = await lighthouse(url, {
  onlyCategories: ['performance', 'accessibility']
})

// Skip specific audits
const report = await lighthouse(url, {
  skipAudits: ['uses-http2', 'bf-cache']
})
```

### Report structure (JSON)

When using JSON output, the report includes:

```js
const report = await lighthouse(url)

// Categories with scores (0-1)
report.categories.performance.score      // Performance score
report.categories.accessibility.score    // Accessibility score
report.categories.seo.score              // SEO score
report.categories['best-practices'].score // Best practices score
report.categories.pwa.score              // PWA score (if applicable)

// Individual audits
report.audits['first-contentful-paint'].numericValue  // FCP in ms
report.audits['largest-contentful-paint'].numericValue // LCP in ms
report.audits['cumulative-layout-shift'].numericValue  // CLS score
report.audits['total-blocking-time'].numericValue      // TBT in ms

// Configuration used
report.configSettings
```

### How it fits in the monorepo

This is an **extended functionality package** for performance auditing:

| Consumer | Purpose |
|----------|---------|
| `@browserless/cli` | Powers the `browserless lighthouse` command |

### Dependencies

| Package | Purpose |
|---------|---------|
| `lighthouse` | Google Lighthouse core library |

## License

**@browserless/lighthouse** © [Microlink](https://microlink.io), released under the [MIT](https://github.com/microlinkhq/browserless/blob/master/LICENSE.md) License.<br>
Authored and maintained by [Microlink](https://microlink.io) with help from [contributors](https://github.com/microlinkhq/browserless/contributors).

The [logo](https://thenounproject.com/term/browser/288309/) has been designed by [xinh studio](https://xinh.studio).

> [microlink.io](https://microlink.io) · GitHub [microlinkhq](https://github.com/microlinkhq) · X [@microlinkhq](https://x.com/microlinkhq)
