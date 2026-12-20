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

> @browserless/test: Shared helpers for the browserless test suite.

## Install

Using npm:

```sh
npm install @browserless/test --save-dev
```

## About

Internal helpers used by the monorepo tests: spin up a browserless instance, serve a fixture page, and compare screenshot or PDF output.

This package is not a public product API.

## Offline by default

The browser these helpers launch resolves only `127.0.0.1`, `localhost` and `*.localhost`. Any other host fails with `ERR_NAME_NOT_RESOLVED`, so a test that reaches the public internet fails on every run instead of flaking when a site is slow. Serve fixtures with `runServer`.

A test that launches its own browser passes its launch options through `withOfflineArgs`, which appends the same rule to the `args` it gets, or to the browserless default args when it gets none:

```js
const { withOfflineArgs } = require('@browserless/test/offline')

const browser = await puppeteer.launch(withOfflineArgs({ args: ['--no-sandbox'] }))
```

`test/offline.js` scans every package's tests and fails on a launch that skips it.

A test that really needs the internet runs with `BROWSERLESS_TEST_ONLINE=1`, as `pnpm --filter browserless test:e2e` does. Nothing else turns the rule off.

## Chrome never outlives the test process

A browser these helpers launch is killed when its test process ends, however it ends: a normal exit, an `ava` timeout, `Ctrl+C` or `kill -9`. A small `/bin/sh` watcher per browser holds a pipe from the test process and kills Chrome's process group when that pipe closes.

It does not cover Windows, `mode: 'connect'`, a browser the test launches itself, or a process that dies while Chrome is still starting. It follows the test process, not the `ava` command: killing only the `ava` main process leaves a hung worker, and its Chrome, running.

## License

**@browserless/test** © [Microlink](https://microlink.io), released under the [MIT](https://github.com/microlinkhq/browserless/blob/master/LICENSE.md) License.<br>
Authored and maintained by [Microlink](https://microlink.io) with help from [contributors](https://github.com/microlinkhq/browserless/contributors).

The [logo](https://thenounproject.com/term/browser/288309/) has been designed by [xinh studio](https://xinh.studio).

> [microlink.io](https://microlink.io) · GitHub [microlinkhq](https://github.com/microlinkhq) · X [@microlinkhq](https://x.com/microlinkhq)
