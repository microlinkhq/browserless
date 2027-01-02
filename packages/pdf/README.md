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

> @browserless/pdf: Sensible good defaults for exporting a website as PDF.

See the [pdf section](https://browserless.js.org/#/?id=pdfurl-options) on our website for more information.

## Install

Using npm:

```sh
npm install @browserless/pdf --save
```

## About

This package provides **PDF generation** from web pages with sensible defaults and smart content detection. It wraps Puppeteer's `page.pdf()` with optimized settings and a retry mechanism to ensure the page is fully rendered before generating the PDF.

### What this package does

The `@browserless/pdf` package allows you to:

- **Generate PDFs** from any URL with production-ready defaults
- **Wait until the page is ready** before printing, including blank-screen checks
- **Customize margins** with a simple string or per-side configuration
- **Scale content** to fit pages optimally
- **Use all Puppeteer PDF options** for advanced customization

### Usage

```js
const createPdf = require('@browserless/pdf')
const createGoto = require('@browserless/goto')

const goto = createGoto({ timeout: 30000 })
const pdf = createPdf({ goto })

// With browserless
const browserless = await browser.createContext()
const pdfBuffer = await browserless.pdf('https://example.com')

// Or directly with a page
const page = await browser.newPage()
const pdfFn = pdf(page)
const pdfBuffer = await pdfFn('https://example.com')
```

### Default settings

The package applies these optimized defaults:

| Option | Default | Description |
|--------|---------|-------------|
| `margin` | `'0.35cm'` | Page margins (applied to all sides) |
| `scale` | `0.65` | Content scale factor for optimal fit |
| `printBackground` | `true` | Include background colors/images |
| `waitUntil` | `'auto'` | Smart waiting with content detection |

### Options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `margin` | `string \| object` | `'0.35cm'` | Page margins |
| `scale` | `number` | `0.65` | Scale of the webpage rendering (0.1 - 2) |
| `printBackground` | `boolean` | `true` | Print background graphics |
| `waitUntil` | `string` | `'auto'` | When to consider navigation done |
| `format` | `string` | `'Letter'` | Paper format (A4, Letter, etc.) |
| `landscape` | `boolean` | `false` | Paper orientation |
| `width` | `string \| number` | — | Paper width (overrides format) |
| `height` | `string \| number` | — | Paper height (overrides format) |
| `pageRanges` | `string` | — | Paper ranges to print, e.g., '1-5, 8' |
| `headerTemplate` | `string` | — | HTML template for header |
| `footerTemplate` | `string` | — | HTML template for footer |
| `displayHeaderFooter` | `boolean` | `false` | Display header and footer |
| `preferCSSPageSize` | `boolean` | `false` | Give priority to CSS @page size |
| `beforeScroll` | `function` | — | Called before the full document scroll with `{ height, minDuration }`; throw to stop the PDF before it scrolls. See [`@browserless/screenshot`](https://github.com/microlinkhq/browserless/tree/master/packages/screenshot#stopping-before-the-full-page-scroll) |
| `onScrollStep` | `function` | — | Called after each step of the full document scroll with `{ height, scrolled, duration, remainingDuration }`; throw to stop the PDF while it scrolls. See [`@browserless/screenshot`](https://github.com/microlinkhq/browserless/tree/master/packages/screenshot#stopping-a-scroll-that-is-too-slow) |
| `lockScrollRoot` | `boolean` | `false` | Keep scrolling what the full document scroll started on, instead of looking for an inner scroller at every step. See [`@browserless/screenshot`](https://github.com/microlinkhq/browserless/tree/master/packages/screenshot#keeping-the-scroll-on-the-document) |
| `lowResScroll` | `boolean` | `false` | Draw the page at a tenth of its size while the full document scroll runs, so a slow scroll takes less CPU. The PDF is the same. See [`@browserless/screenshot`](https://github.com/microlinkhq/browserless/tree/master/packages/screenshot#scrolling-without-drawing-every-step-in-full) |
| `scrollStepMs` | `number` | `50` | Milliseconds the full document scroll waits after each step. See [`@browserless/screenshot`](https://github.com/microlinkhq/browserless/tree/master/packages/screenshot#waiting-less-between-the-steps-of-a-scroll) |
| `releaseBlankCanvases` | `boolean` | `false` | Free the memory of large 2D canvases with nothing drawn on them before printing. See [Pages with many canvases](#pages-with-many-canvases) |

All [Puppeteer page.pdf() options](https://pptr.dev/api/puppeteer.pdfoptions) are supported.

### Pages with many canvases

Chromium copies the pixels of every canvas while it prints, blank ones included. A document viewer that lays a transparent canvas over each page can hold several gigabytes that way. With `releaseBlankCanvases`, each 2D canvas of the top document with at least 512 x 512 pixels is checked before the print, and its memory is freed when every pixel is transparent:

```js
const buffer = await browserless.pdf('https://example.com', { releaseBlankCanvases: true })
```

The canvas keeps its size, so the layout stays the same. Its 2D context goes back to the default state, as it does when a page sets `width`, so a page that draws on it later has to set its transform and styles again. A canvas that has anything drawn on it, uses WebGL or cannot be read (an image from another origin) is left as it is. Canvases inside iframes and shadow roots are not checked.

Reading a canvas that has no context yet gives it a 2D one, so the page cannot ask that canvas for WebGL after the print. A canvas the browser has not painted yet prints as a bitmap instead of as vector shapes.

### Margin configuration

Set margins as a single value (applied to all sides) or per-side:

```js
// Single value for all sides
await browserless.pdf(url, { margin: '1cm' })

// Per-side configuration
await browserless.pdf(url, {
  margin: {
    top: '2cm',
    right: '1cm',
    bottom: '2cm',
    left: '1cm'
  }
})
```

Supported units: `px`, `in`, `cm`, `mm`

### Smart content detection

A PDF is prepared exactly like a full-page screenshot: both run `createCapture` from `@browserless/screenshot`, and only the output differs. When `waitUntil: 'auto'` (the default), the package:

1. Navigates to the page and closes cookie banners
2. Waits for the viewport to settle (loaders, skeletons, fading text, pending images)
3. Waits for fonts and on-screen images, then captures a cheap viewport probe until `isPageReady` accepts it. A page not ready at first gets a short scroll here, and `beforeScroll` runs before it
4. Once the page is ready, scrolls the full document so lazy content below the fold loads (`prepareFullDocument`). `beforeScroll`, when given, runs first and can stop the PDF there, and `onScrollStep`, when given, runs after each step and can stop it while it scrolls. A page that `isPageReady` still rejects when the budget runs out is printed as it is, without the scroll
5. Prints the PDF

The default `isPageReady` accepts any probe that is not blank. A custom predicate can accept a blank probe, and that page is scrolled. Two budgets apply:

- Settling and re-waiting a page that is not ready yet use the load timeout `goto` passes to `waitUntilAuto`, and never less than the action timeout. With `goto`'s [`idleWaitInBudget`](https://github.com/microlinkhq/browserless/tree/master/packages/goto#idle-wait-budget), that load timeout is only what is left of the navigation budget.
- Fonts, image decodes and pending on-screen images use the action timeout, as they do for a screenshot.

```js
// Use auto detection (default)
await browserless.pdf(url, { waitUntil: 'auto' })

// Or use standard Puppeteer wait conditions
await browserless.pdf(url, { waitUntil: 'networkidle0' })
await browserless.pdf(url, { waitUntil: 'domcontentloaded' })
```

### Examples

#### Basic PDF generation

```js
const pdfBuffer = await browserless.pdf('https://example.com')
await fs.writeFile('output.pdf', pdfBuffer)
```

#### A4 format with custom margins

```js
const pdfBuffer = await browserless.pdf('https://example.com', {
  format: 'A4',
  margin: '2cm',
  scale: 0.8
})
```

#### Landscape with header/footer

```js
const pdfBuffer = await browserless.pdf('https://example.com', {
  landscape: true,
  displayHeaderFooter: true,
  headerTemplate: '<div style="font-size:10px; text-align:center; width:100%;">Header</div>',
  footerTemplate: '<div style="font-size:10px; text-align:center; width:100%;"><span class="pageNumber"></span>/<span class="totalPages"></span></div>'
})
```

#### Print specific pages

```js
const pdfBuffer = await browserless.pdf('https://example.com', {
  pageRanges: '1-3, 5'
})
```

### How it fits in the monorepo

This is a **core functionality package** for PDF generation:

| Consumer | Purpose |
|----------|---------|
| `browserless` (core) | Provides the `.pdf()` method |
| `@browserless/cli` | Powers the `browserless pdf` command |

### Dependencies

| Package | Purpose |
|---------|---------|
| `@browserless/goto` | Page navigation with ad blocking |
| `@browserless/screenshot` | The capture pipeline: readiness, blank-screen checks and the navigation retry |

## License

**@browserless/pdf** © [Microlink](https://microlink.io), released under the [MIT](https://github.com/microlinkhq/browserless/blob/master/LICENSE.md) License.<br>
Authored and maintained by [Microlink](https://microlink.io) with help from [contributors](https://github.com/microlinkhq/browserless/contributors).

The [logo](https://thenounproject.com/term/browser/288309/) has been designed by [xinh studio](https://xinh.studio).

> [microlink.io](https://microlink.io) · GitHub [microlinkhq](https://github.com/microlinkhq) · X [@microlinkhq](https://x.com/microlinkhq)
