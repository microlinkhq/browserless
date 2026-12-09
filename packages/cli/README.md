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

> @browserless/cli: CLI to interact with Browserless capabilities.

See the [CLI section](https://browserless.js.org/#/?id=cli) on our website for more information.

## Install

Using npm:

```sh
npm install @browserless/cli -g
```

## About

This package provides a **command-line interface** for interacting with browserless capabilities directly from your terminal. It exposes the `browserless` binary that wraps the core browserless API into easy-to-use shell commands.

### What this package does

The `@browserless/cli` package allows you to:

- **Take screenshots** from URLs with gradient backgrounds, browser overlays, and device emulation
- **Record captures** as video/audio using the `tabCapture` extension flow
- **Generate PDFs** from web pages
- **Extract content** as HTML or plain text
- **Run Lighthouse audits** for performance analysis
- **Analyze page weight** (network requests, transfer size, resource size)
- **Check URL status** and response information (redirects, headers, status codes)

### Available commands

| Command | Description |
|---------|-------------|
| `capture <url>` | Record a page and return video buffer (use `--path` to save file) |
| `screenshot <url>` | Capture a screenshot with optional overlay and background |
| `pdf <url>` | Generate a PDF document from a web page |
| `html <url>` | Serialize the page content to HTML |
| `text <url>` | Extract plain text content from the page |
| `lighthouse <url>` | Run a Google Lighthouse audit and output JSON report |
| `page-weight <url>` | Analyze network requests, resource sizes, and basic load timings |
| `ping <url>` | Get response info: status code, redirects, headers |
| `status <url>` | Get the HTTP status code |
| `goto <url>` | Navigate to a URL and return page/response info |
| `exec <file>` | Run a script file against a new page and print what it returns |

### Exec examples

`exec` takes a file instead of a URL. The file exports a function (CommonJS
`module.exports` or ES module `export default`). The CLI opens a page and calls
the function with `{ page, browserless, opts }`:

- `page`: a new Puppeteer page in a fresh browser context.
- `browserless`: the browserless context, for `browserless.goto(page, { url })` and the rest of the API.
- `opts`: the command-line flags, plus the CLI default `codeScheme`. `--headless` and `--verbose` are consumed by the CLI and not passed. `--timeout` is passed and also sets the browser timeout.

```js
// title.js
module.exports = async ({ page, browserless, opts }) => {
  await browserless.goto(page, { url: opts.url })
  return { title: await page.title() }
}
```

```sh
browserless exec title.js --url=https://example.com
```

The file path resolves from the current directory. A returned string is printed
as is and any other value as indented JSON. `undefined` and binary values
(buffers and typed arrays, such as the result of `page.screenshot()`) print
nothing, so write binary output to a file from the script. The file is checked
before the browser starts. A thrown error is
printed and the process exits with code 1.

### Capture examples

```sh
# mp4 (default)
browserless capture https://example.com --path=./capture.mp4

# webm output type
browserless capture https://example.com --type=webm --path=./capture.webm

# pick the capture mode (extension is the default)
browserless capture https://example.com --mode=frames --path=./capture.mp4
```

`--mode` is one of the [modes of @browserless/capture](https://github.com/microlinkhq/browserless/tree/master/packages/capture#modes): `extension`, `screencast`, `screenshot`, `record` or `frames`. An unknown mode exits with code 1 before the browser starts. Only the `extension` mode launches the browser with the capture extension loaded.

> **Note:** The `lighthouse` command needs `@browserless/lighthouse`, an optional peer dependency.  
> 
> Please make sure to install the standalone package by running:<br>
> <kbd>npm install -g @browserless/lighthouse</kbd>

### How it fits in the monorepo

This package depends on:

| Dependency                | Purpose                                                 |
|---------------------------|---------------------------------------------------------|
| @browserless/capture      | Video recording for the capture command, in any of its modes |
| browserless               | Core API for all browser automation operations          |
| @browserless/lighthouse   | Lighthouse audit integration (optional peer dependency, used by lighthouse command) |

The CLI acts as a thin wrapper that parses command-line arguments, initializes a browserless instance, and delegates to the appropriate command handler.

## License

**@browserless/cli** © [Microlink](https://microlink.io), released under the [MIT](https://github.com/microlinkhq/browserless/blob/master/LICENSE.md) License.<br>
Authored and maintained by [Microlink](https://microlink.io) with help from [contributors](https://github.com/microlinkhq/browserless/contributors).

The [logo](https://thenounproject.com/term/browser/288309/) has been designed by [xinh studio](https://xinh.studio).

> [microlink.io](https://microlink.io) · GitHub [microlinkhq](https://github.com/microlinkhq) · X [@microlinkhq](https://x.com/microlinkhq)
