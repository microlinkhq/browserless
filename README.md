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

> The headless Chrome/Chromium driver on top of [Puppeteer](https://github.com/GoogleChrome/puppeteer).
- [Highlights](#highlights)
- [Installation](#installation)
- [Usage](#usage)
- [The cloud API solution](#the-cloud-api-solution)
- [CLI](#cli)
- [Initializing a browser](#initializing-a-browser)
  - [.constructor(options)](#constructoroptions)
  - [.createContext(options)](#createcontextoptions)
  - [.browser()](#browser)
  - [.respawn()](#respawn)
  - [.warmup()](#warmup)
  - [.close()](#close)
- [Built-in](#built-in)
  - [.html(url, options)](#htmlurl-options)
  - [.text(url, options)](#texturl-options)
  - [.pdf(url, options)](#pdfurl-options)
  - [.screenshot(url, options)](#screenshoturl-options)
  - [.destroyContext()](#destroycontext)
  - [.getDevice(options)](#getdeviceoptions)
  - [.evaluate(fn, gotoOpts)](#evaluatefn-gotoopts)
  - [.goto(page, options)](#gotopage-options)
  - [.context()](#context)
  - [.withPage(fn, \[options\])](#withpagefn-options)
  - [.page(\[name\])](#pagename)
- [Extended](#extended)
  - [ai](#ai)
  - [brand](#brand)
  - [function](#function)
  - [lighthouse](#lighthouse)
  - [screencast](#screencast)
- [Packages](#packages)
- [FAQ](#faq)
- [License](#license)

---

## Highlights

- Compatible with Puppeteer API ([text](#texturl-options), [screenshot](#screenshoturl-options), [html](#htmlurl-options), [pdf](#pdfurl-options)).
- Built-in [adblocker](#adblock) for canceling unnecessary requests.
- Shell interaction via [Browserless CLI](#cli).
- Easy [Google Lighthouse](#lighthouse) integration.
- Automatic retry & error handling.
- Sensible good defaults.

## Installation

You can install it via npm:

```bash
npm install browserless puppeteer --save
```

**Browserless** runs on top of [Puppeteer](https://github.com/GoogleChrome/puppeteer), so you need that installed to get started.

You can choose between [`puppeteer`](https://www.npmjs.com/package/puppeteer) and [`puppeteer-core`](https://www.npmjs.com/package/puppeteer-core) depending on your use case.

## Usage

Here is a complete example showcasing some **Browserless** capabilities:

```js
const createBrowser = require('browserless')
const termImg = require('term-img')

// First, create a browserless factory
// This is similar to opening a browser for the first time
const browser = createBrowser()

// Browser contexts are like browser tabs
// You can create as many as your resources can support
// Cookies/caches are limited to their respective browser contexts, just like browser tabs
const browserless = await browser.createContext()

// Perform your required browser actions.
// e.g., taking screenshots or fetching HTML markup
const buffer = await browserless.screenshot('http://example.com', {
  device: 'iPhone 6'
})

console.log(termImg(buffer))

// After your task is done, destroy your browser context
await browserless.destroyContext()

// At the end, gracefully shutdown the browser process
await browser.close()
```

As you can see, **Browserless** uses a single browser process, allowing you to create and destroy multiple browser contexts within that same process.

If you're already using Puppeteer in your project, you can layer **Browserless** on top simply by installing it.

You can also include additional **Browserless** [packages](#packages) to suit your specific needs, all of which work well with Puppeteer.

## The cloud API solution

If you don’t want to manage that infrastructure, you can use the fully managed
[Microlink API](https://microlink.io/docs/api/getting-started/overview) to [take screenshots](https://microlink.io/screenshot), [generate PDFs](https://microlink.io/pdf) or [run your own browser code](https://microlink.io/function).

It covers every **browserless** use case but automatically handles proxy rotation, paywalls, bot detection, and restricted platforms such as major social networks, while scaling on demand.

It [starts for free](https://microlink.io/free).

## CLI

Using the **Browserless** command-line tool, you can interact with Browserless through a terminal window, or use it as part of an automated process:

<div style="margin: auto;">
  <video poster="/static/cli.png" loop="" controls="" src="https://github.com/microlinkhq/browserless/assets/2096101/5200b2c5-d930-40e7-b128-6d23a6974c28" style="width: 100%;border-radius: 4px;" autoplay=""></video>
</div>

Install [`@browserless/cli`](https://npm.im/@browserless/cli) globally using your favorite package manager:

```
npm install -g @browserless/cli
```

Then run `browserless` in your terminal to see the list of available commands.

## Initializing a browser

Initializing **Browserless** creates a headless browser instance.

```js
const createBrowser = require('browserless')

const browser = createBrowser({
  timeout: 25000,
  lossyDeviceName: true
})
```

This instance provides several high-level methods. 

For example:

```js
// Call `createContext` to create a browser tab
const browserless = await browser.createContext({ retry: 2 })

const buffer = await browserless.screenshot('https://example.com')

// Call `destroyContext` to close the browser tab.
await browserless.destroyContext()
```

The browser keeps running until you explicitly close it:

```js
// At the end, gracefully shutdown the browser process
await browser.close()
```

### .constructor(options)

The `createBrowser` method supports [puppeteer.launch#options](https://github.com/puppeteer/puppeteer/blob/main/docs/api/puppeteer.launchoptions.md).

**Browserless** provides additional options for creating a browser instance:

##### defaultDevice

Sets your browser viewport to that of the specified device. A desktop device supplies the viewport only; the platform token inside the user agent follows the host operating system.

type: `string`<br/>
default: `'Macbook Pro 13'`

##### lossyDeviceName

type: `boolean`<br/>
default: `false`

Allows for a margin of error when setting the device name.

```js

// Initialize browser instance
const browser = require('browserless')({ lossyDeviceName: true });

(async () => {
    // Create context/tab
    const tabInstance = await browser.createContext();

    // Even if the device name is misspelled, the property will default to 'MacBook Pro'
    console.log(tabInstance.getDevice({ device: 'MacBook Pro' }))
    console.log(tabInstance.getDevice({ device: 'macbook pro 13' }))
    console.log(tabInstance.getDevice({ device: 'MACBOOK PRO 13' }))
    console.log(tabInstance.getDevice({ device: 'macbook pro' }))
    console.log(tabInstance.getDevice({ device: 'macboo pro' }))
})()
```

The provided name will be resolved to closest matching device.

This comes in handy in situations where the device name is set by a third-party.

##### mode

type: `string`<br/>
default: `launch`<br/>
values: `'launch'` | `'connect'`

Use [Puppeteer launch](https://pptr.dev/api/puppeteer.puppeteernode.launch) to start Chromium, or [Puppeteer connect](https://pptr.dev/api/puppeteer.puppeteer.connect) to attach to a Chromium you already run. In connect mode, pass its full browser-level WebSocket URL as `browserWSEndpoint`:

```js
const createBrowser = require('browserless')

const browser = createBrowser({
  mode: 'connect',
  browserWSEndpoint: process.env.BROWSER_WS_ENDPOINT
})

;(async () => {
  const context = await browser.createContext()
  try {
    const png = await context.screenshot('data:text/html,<h1>Remote Chrome</h1>')
    console.log(png.length)
  } finally {
    await context.destroyContext()
    await browser.close() // disconnects; the external browser keeps running
  }
})()
```

The context is isolated, so existing tabs are left untouched. A `proxyServer` with credentials needs `mode: 'launch'`, since a connected browser cannot reach the local proxy forwarder.

##### timeout

type: `number`<br/>
default: `30000`

Changes the default maximum navigation time.

##### puppeteer

type: `Puppeteer`<br/>
default: `puppeteer`|`puppeteer-core`

By default, it automatically detects which library is installed — [puppeteer](https://www.npmjs.com/package/puppeteer) or [puppeteer-core](https://www.npmjs.com/package/puppeteer-core) — based on your installed dependencies.

### .createContext(options)

After initializing the browser, you can create a browser context which is equivalent to opening a tab:

```js
const browserless = await browser.createContext({
  retry: 2
})
```

Each browser context is isolated, thus cookies/cache stay within its corresponding browser contexts, just like browser tabs. Each context can be initialized with its own set of options.

#### options

All of Puppeteer's [browser.createBrowserContext#options](https://pptr.dev/next/api/puppeteer.browsercontextoptions) are supported.

Browserless provides additional browser context options:

##### retry

type: `number`<br/>
default: `2`

The number of retries that can be performed before considering a navigation as failed.

A retry runs in a new browser context. The old one closes once nothing is using it: a call still running, a [.page()](#pagename) page or a kept page. The context returned by `.context()` is not tracked, so it can close while you still hold it.

##### proxyServer

type: `string`<br/>

The proxy the context sends its traffic through. When it carries credentials, browserless keeps them out of the browser:

```js
const browserless = await browser.createContext({
  proxyServer: 'http://username:password@proxy.example.com:8080'
})
```

A local forwarder on loopback adds the credentials on the way to the proxy and closes with [.destroyContext()](#destroycontext) or [.close()](#close). Chromium only sees the forwarder, so a site that asks for a login never receives the proxy's username and password. Encode reserved characters in them (`@`, `:`, `/`) with `encodeURIComponent`.

A `proxyServer` without credentials is passed to Chromium as it is. A `proxyServer` with credentials needs [mode](#mode) `'launch'`: a connected browser runs on another host and cannot reach the forwarder, so the context fails with a `TypeError`.

### .browser()

Returns the internal [Browser](https://github.com/puppeteer/puppeteer/blob/v10.0.0/docs/api.md#class-browser) instance.

```js
const headlessBrowser = await browser.browser()

console.log('My headless browser PID is', headlessBrowser.process().pid)
console.log('My headless browser version is', await headlessBrowser.version())
```

### .respawn()

Respawns the internal browser.

```js
const getPID = promise => (await promise).process().pid

console.log('Process PID:', await getPID(browser.browser()))

await browser.respawn()

console.log('Process PID:', await getPID(browser.browser()))
```

This method is an implementation detail, normally you don't need to call it.

### .warmup()

Loads the ad blocker and the cookie consent rules before the first navigation needs them. They are loaded once per Node.js process.

```js
await browser.warmup()

server.listen(3000)
```

Without it, the first navigation of the process loads them within its own step budget. If that budget runs out first, the navigation goes on, and the ads it requests until the engine is ready are not blocked. Call it before a server takes traffic.

It rejects when the files cannot be read or decoded. The next call, or the next navigation, tries again.

### .close()

Closes a browser started in launch mode. In connect mode, it only disconnects and leaves the external browser running, so call `destroyContext()` on each context you created first.

A call whose function has not returned yet rejects with an `AbortError` instead of retrying, and its `cause` is the error that ended the attempt. If the attempt lost its context and `.close()` had run by then, the `cause` is an `EBRWSRCONTEXTCONNRESET` error that says `The browser was closed.`, and the error of the attempt is its own `cause`. An error that would not have been retried reaches the caller unchanged. Afterwards, `.page()` and `.context()` reject with `EBRWSRCONTEXTCONNRESET`.

Browserless does not listen for signals, so close the browser when your process gets one, and wait for it. Otherwise Chrome can keep running after Node.js ends.

```js
const shutdown = async () => {
  await browser.close()
  process.exit()
}

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, shutdown)
```

## Built-in

### .html(url, options)

Serializes the content of a target `url` into HTML.

```js
const html = await browserless.html('https://example.com')

console.log(html)
// => "<!DOCTYPE html><html><head>…"
```

#### options

See [browserless.goto](/#gotopage-options) for all the options and supported values.

### .text(url, options)

Serializes the content from the target `url` into plain text.

```js
const text = await browserless.text('https://example.com')

console.log(text)
// => "Example Domain\nThis domain is for use in illustrative…"
```

#### options

See [browserless.goto](/#gotopage-options) for all the options and supported values.

### .pdf(url, options)

Generates the PDF version of a website behind a `url`.

```js
const buffer = await browserless.pdf('https://example.com')

console.log(`PDF generated in ${buffer.byteLength()} bytes`)
```

#### options

This method uses the following options by default:

```js
{
  margin: '0.35cm',
  printBackground: true,
  scale: 0.65
}
```

See [browserless.goto](/#gotopage-options) for all the options and supported values.

Also, all of Puppeteer's [page.pdf](https://github.com/puppeteer/puppeteer/blob/master/docs/api.md#pagepdfoptions) options are supported.

Additionally, you can setup:

##### margin

type: `string` | `string[]`<br/>
default: `'0.35cm'`

Sets screen margins. Supported units include:

- `px` for pixel.
- `in` for inches.
- `cm` for centimeters.
- `mm` for millimeters.

You can set the margin properties by passing them in as an `object`:

```js
const buffer = await browserless.pdf(url.toString(), {
  margin: {
    top: '0.35cm',
    bottom: '0.35cm',
    left: '0.35cm',
    right: '0.35cm'
  }
})
```

In case a single margin value is provided, this will be used for all sides:

```js
const buffer = await browserless.pdf(url.toString(), {
  margin: '0.35cm'
})
```

### .screenshot(url, options)

Generates screenshots based on a specified `url`.

```js
const buffer = await browserless.screenshot('https://example.com')

console.log(`Screenshot taken in ${buffer.byteLength()} bytes`)
```

#### options

This method uses the following options by default:

```js
{
  device: 'macbook pro 13'
}
```

See [browserless.goto](/#gotopage-options) for all the options and supported values.

Also, all of Puppeteer's [page.screenshot](https://github.com/puppeteer/puppeteer/blob/master/docs/api.md#pagescreenshotoptions) options are supported.

Additionally, **Browserless** provides the following options:

##### codeScheme

type: `string`<br/>
default: `'atom-dark'`

Whenever the incoming response `'Content-Type'` is set to `'json'`, the JSON payload will be presented as a formatted JSON string, beautified using the provided `codeScheme` theme or by default `atom-dark`. 

The color scheme is based on the [Prism library](https://prismjs.com).

![](https://i.imgur.com/uFfviX7.png)

The [automad-prism-themes repository](https://github.com/automadcms/automad-prism-themes) offers a wide range of themes to choose from as well as a [CDN option](https://unpkg.com/browse/automad-prism-themes@latest/dist/).

##### element

type: `string` <br/>

Returns the first instance of a matching DOM element based on a [CSS selector](https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_Selectors). This operation remains unresolved until the element is displayed on screen or the specified maximum [timeout](#timeout) is reached.

##### overlay

type: `object`

Once the screenshot has been taken, this option allows you to apply an overlay (backdrop).

![Overlay example](/static/ml-landing.jpeg)

You can configure the overlay by specifying the following:

- **browser**: Specifies the color of the browser stencil to use, thus either `light` or `dark` for light and dark mode respectively.
- **background**: Specifies the background to use. A number of value types are supported:
  - Hexadecimal/RGB/RGBA color codes, eg. `#c1c1c1`.
  - [CSS gradients](https://developer.mozilla.org/en-US/docs/Web/CSS/gradient), eg. `linear-gradient(225deg, #FF057C 0%, #8D0B93 50%, #321575 100%)`
  - Image URLs, eg. `https://picsum.photos/1920/1080`.
- **url**: Text in the browser stencil's address bar: `true` for the hostname of the loaded page, or any string. Without it the address bar stays empty.

```js
const buffer = await browserless.screenshot(url.toString(), {
  styles: ['.crisp-client, #cookies-policy { display: none; }'],
  overlay: {
    browser: 'dark',
    background:
      'linear-gradient(45deg, rgba(255,18,223,1) 0%, rgba(69,59,128,1) 66%, rgba(69,59,128,1) 100%)'
  }
})
```

### .destroyContext()

Destroys the current browser context.

```js
const browserless = await browser.createContext({ retry: 0 })

const content = await browserless.html('https://example.com')

await browserless.destroyContext()
```

A call whose function has not returned yet rejects with an `AbortError` instead of retrying in a new context, and its `cause` is the error that ended the attempt. If the attempt lost its context and `.destroyContext()` had run by then, the `cause` is an `EBRWSRCONTEXTCONNRESET` error that says `The browser context was destroyed.`, and the error of the attempt is its own `cause`. An error that would not have been retried reaches the caller unchanged. `.destroyContext()` is final: every later call that needs the browser context rejects without opening a new one or a new proxy forwarder. Methods that load a page (`.html()`, `.screenshot()`, `.withPage()`, …) reject with an `AbortError`; `.page()` and `.context()` reject with `EBRWSRCONTEXTCONNRESET`. Call `browser.createContext()` for a new one.

The `force` option is deprecated and has no effect: every destroyed context behaves as `force` did.

### .getDevice(options)

Used to set a specific device type, this method sets the device properties.

```js
browserless.getDevice({ device: 'Macbook Pro 15' })

// => {
//   userAgent: 'Mozilla/5.0 (<host platform>) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/<chromium> Safari/537.36',
//   viewport: {
//     width: 1440,
//     height: 900,
//     deviceScaleFactor: 2,
//     isMobile: false,
//     hasTouch: false,
//     isLandscape: false
//   }
// }
```

A desktop device supplies the viewport, while the platform token inside the user agent comes from the host: `Macintosh; Intel Mac OS X 10_15_7` on macOS, `X11; Linux x86_64` on Linux, `Windows NT 10.0; Win64; x64` on Windows. That keeps `navigator.platform` and the client hints consistent with the worker scopes, which always report the real host. Devices that carry their own user agent, such as `Galaxy S8`, are returned untouched.

This method extends the [Puppeteer.KnownDevices](https://pptr.dev/api/puppeteer.knowndevices/) list by adding some missing devices.

#### options

##### device

type: `string` <br/>

The device descriptor name. It's used to fetch preset values associated with a device.

When [lossyDeviceName](#lossydevicename) is enabled, a fuzzy search is performed instead of a strict search to maximize the likelihood of finding a match.

##### viewport

type: `object` </br>

Sets extra viewport settings. These settings will be merged with the preset settings.

```js
browserless.getDevice({
  device: 'iPad',
  viewport: {
    isLandscape: true
  }
})
```

##### headers

type: `object` </br>

Extra headers that will be merged with the device presets.

```js
browserless.getDevice({
  device: 'iPad',
  headers: {
    'user-agent': 'googlebot'
  }
})
```

### .evaluate(fn, gotoOpts)

It exposes an interface for creating your own `evaluate` function, providing access to `page` and `response`.

The `fn` will receive `page` and `response` as arguments:

```js
const ping = browserless.evaluate((page, response) => ({
  statusCode: response.status(),
  url: response.url(),
  redirectUrls: response.request().redirectChain()
}))

await ping('https://example.com')
// {
//   "statusCode": 200,
//   "url": "https://example.com/",
//   "redirectUrls": []
// }
```

You don't need to close the page, it will be closed automatically.

Internally, the method performs a [browserless.goto](#gotopage-options), making it possible to pass extra arguments as a second parameter:

```js
const serialize = browserless.evaluate(page => page.evaluate(() => document.body.innerText), {
  waitUntil: 'domcontentloaded'
})

await serialize('https://example.com')
// => '<!DOCTYPE html><html><div>…'
```

### .goto(page, options)

Performs a [page.goto](https://github.com/puppeteer/puppeteer/blob/main/docs/api/puppeteer.gotooptions.md) with a lot of extra capabilities:

```js
const page = await browserless.page()
const { response, device } = await browserless.goto(page, { url: 'http://example.com' })
```

#### options

Any option passed here will bypass to [page.goto](https://github.com/GoogleChrome/puppeteer/blob/master/docs/api.md#pagegotourl-options).

Additionally, you can setup:

##### abortTypes

type: `array`<br/>
default: `[]`

Sets the ability to abort requests based on the [ResourceType](https://github.com/puppeteer/puppeteer/blob/3db7d55d261b1e1fead7228a7ebf9825a0bcbe72/packages/puppeteer-core/src/common/HTTPRequest.ts#L68).

It owns request interception for the call: when the call ends, interception is turned off unless adblock or an [onPageRequest](#onpagerequest) handler still uses it, including interception you enabled with `page.setRequestInterception(true)`. See [request interception](https://github.com/microlinkhq/browserless/tree/master/packages/goto#request-interception).

##### adblock

type: `boolean`<br/>
default: `true`

Enables the built-in [Ghostery adblocker](https://github.com/ghostery/adblocker), loaded with Ghostery's full filter set and [HaGeZi Multi PRO](https://hagezi-mirror.dnsbunker.org), that aborts unnecessary third-party requests associated with ads and tracking services.

##### hideBlockedFrames

type: `boolean`<br/>
default: `false`

Hides the iframes the [adblocker](#adblock) blocks instead of removing them, and aborts the request for their document. A page script that messages one of those iframes keeps a window to talk to, so it stops on its own retry limit. See [blocked iframes](https://github.com/microlinkhq/browserless/tree/master/packages/goto#blocked-iframes).

##### animations

type: `boolean`<br/>
default: `false`

Disables CSS [animations](https://developer.mozilla.org/en-US/docs/Web/CSS/animation) and [transitions](https://developer.mozilla.org/en-US/docs/Web/CSS/transition), also it sets [prefers-reduced-motion](https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion) consequently.

##### authenticate

type: `object`<br/>

It will be passed down to [page.authenticate](https://pptr.dev/api/puppeteer.page.authenticate), which answers every login a request asks for, from a site or from a proxy, with these credentials. For proxy credentials use [proxyServer](#proxyserver) instead, so a site never receives them.

##### brandedClientHints

type: `boolean`<br/>
default: `false`

Sends client hints for a Microsoft Edge (`Edg/`, `EdgA/`) or Opera (`OPR/`) user agent, naming its brand instead of Google Chrome, both as `sec-ch-ua*` request headers and as `navigator.userAgentData`. Without it, such an agent gets none.

##### click

type: `string` | `string[]`<br/>

Clicks the DOM element matching the [CSS selector](https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_Selectors).

##### colorScheme

type: `string`<br/>
default: `'no-preference'`

Sets [prefers-color-scheme](https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-color-scheme) CSS media feature, used to detect if the user has requested the system use a `'light'` or `'dark'` color theme.

##### device

type: `string`<br/>
default: `'macbook pro 13'`

It specifies the [device](#devices) descriptor used to retrieve `userAgent` and `viewport`.

##### headers

type: `object`

An object containing additional HTTP headers to send.

A header that can hold a secret, such as `authorization` or a custom `x-session-token`, is sent only to the exact origin of `url`. The others, such as `accept-language`, are sent with every request.

```js
const browserless = require('browserless')

const page = await browserless.page()
await browserless.goto(page, {
  url: 'http://example.com',
  headers: {
    'user-agent': 'googlebot',
    cookie: 'foo=bar; hello=world'
  }
})
```

This sets [`visibility: hidden`](https://stackoverflow.com/a/133064/64949) on the matched elements.

##### html

type: `string` <br/>

In case you provide HTML markup, a [page.setContent](https://github.com/puppeteer/puppeteer/blob/v5.2.1/docs/api.md#pagesetcontenthtml-options) avoiding fetch the content from the target URL.

##### idleWaitInBudget

type: `boolean`<br/>
default: `false`

When it's `true`, the network idle wait of `waitUntil: 'auto'` gets only the time left of the navigation budget instead of the navigation timeout again. See [idle wait budget](https://github.com/microlinkhq/browserless/tree/master/packages/goto#idle-wait-budget).

##### javascript

type: `boolean`<br/>
default: `true`

When it's `false`, it disables JavaScript on the current page.

##### keepLateResponse

type: `boolean`<br/>
default: `false`

When it's `true` and the navigation doesn't finish in time, such as with a late `load` event, `response` is the main document's response instead of `undefined`, as long as that document reached `DOMContentLoaded`. See [late load](https://github.com/microlinkhq/browserless/tree/master/packages/goto#late-load).

##### mediaType

type: `string`<br/>
default: `'screen'`

Changes the CSS media type of the page using [page.emulateMediaType](https://github.com/GoogleChrome/puppeteer/blob/master/docs/api.md#pageemulatemediamediatype).

##### modules

type: `string` | `string[]`</br>

Injects [&lt;script type="module"&gt;](https://v8.dev/features/modules) into the browser page.

It can accept:

- Absolute URLs (e.g., `'https://cdn.jsdelivr.net/npm/@microlink/mql@0.3.12/src/browser.js'`).
- Local file (e.g., `'local-file.js').
- Inline code (e.g., `"document.body.style.backgroundColor = 'red'"`).

```js
const buffer = await browserless.screenshot(url.toString(), {
  modules: [
    'https://cdn.jsdelivr.net/npm/@microlink/mql@0.3.12/src/browser.js',
    'local-file.js',
    "document.body.style.backgroundColor = 'red'"
  ]
})
```

##### onPageRequest

type:`function`

Associates a handler for every request in the page. The handler must resolve every request it gets, with a priority so [abortTypes](#aborttypes) and [adblock](#adblock) still apply, and skip requests already resolved. See [request interception](https://github.com/microlinkhq/browserless/tree/master/packages/goto#request-interception).

##### postLoadInBudget

type: `boolean`<br/>
default: `false`

When it's `true`, the steps after the navigation end with the navigation budget: each gets what is left of it, a step with nothing left is skipped, and the network idle wait of `waitUntil: 'auto'` leaves `flattenShadowDOM` its time. See [post-load budget](https://github.com/microlinkhq/browserless/tree/master/packages/goto#post-load-budget).

##### scripts

type: `string` | `string[]`</br>

Injects [&lt;script&gt;](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/script) into the browser page.

It can accept:

- Absolute URLs (e.g., `'https://cdn.jsdelivr.net/npm/@microlink/mql@0.3.12/src/browser.js'`).
- Local files (e.g., `'local-file.js').
- Inline code (e.g., `"document.body.style.backgroundColor = 'red'"`).

```js
const buffer = await browserless.screenshot(url.toString(), {
  scripts: [
    'https://cdn.jsdelivr.net/npm/jquery@3.4.1/dist/jquery.min.js',
    'local-file.js',
    "document.body.style.backgroundColor = 'red'"
  ]
})
```

Use [modules](#modules) whenever possible.

##### scroll

type: `string`

Scrolls to the DOM element matching the [CSS selector](https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_Selectors).

##### stubImages

type: `boolean`<br/>
default: `false`

Answers the images listed in [abortTypes](#aborttypes) with a 1x1 transparent GIF instead of aborting them. No image is downloaded, but the page gets a `load` event instead of an `error` one. Use it for pages that fail as a whole when an image does, such as WebGL scenes that load textures.

The response carries CORS headers, so images requested with `crossorigin` load too.

The stub is 1x1, so a layout that relies on the intrinsic size of an image collapses it. An image the [adblocker](#adblock) blocks is not stubbed: the adblocker resolves it its own way.

##### stubStylesheets

type: `boolean`<br/>
default: `false`

Answers the stylesheets listed in [abortTypes](#aborttypes) with an empty `200` instead of aborting them. Nothing is downloaded, but the page gets a `load` event instead of an `error` one. Use it for pages that wait for their CSS before rendering, such as Vite apps with lazy routes.

A stylesheet with an `integrity` attribute still fails, because the empty body does not match its hash.

##### styles

type: `string` | `string[]`</br>

Injects [&lt;style&gt;](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/style) into the browser page.

It can accept:

- Absolute URLs (e.g., `'https://cdn.jsdelivr.net/npm/hack@0.8.1/dist/dark.css'`).
- Local file (e.g., `'local-file.css').
- Inline code (e.g., `"body { background: red; }"`).

```js
const buffer = await browserless.screenshot(url.toString(), {
  styles: [
    'https://cdn.jsdelivr.net/npm/hack@0.8.1/dist/dark.css',
    'local-file.css',
    'body { background: red; }'
  ]
})
```

##### timezone

type: `string`

Changes the [timezone](https://source.chromium.org/chromium/chromium/deps/icu.git/+/faee8bc70570192d82d2978a71e2a615788597d1:source/data/misc/metaZones.txt?originalUrl=https:%2F%2Fcs.chromium.org%2Fchromium%2Fsrc%2Fthird_party%2Ficu%2Fsource%2Fdata%2Fmisc%2FmetaZones.txt) of the page.

##### url

type: `string`

The target URL.

##### viewport

Setups a custom viewport, using [page.setViewport](https://github.com/GoogleChrome/puppeteer/blob/master/docs/api.md#pagesetviewportviewport) method.

##### waitForSelector

type:`string`

Waits a quantity of time, selector or function using [page.waitForSelector](https://github.com/puppeteer/puppeteer/blob/main/docs/api.md#pagewaitforselectorselector-options).

##### waitForTimeout

type:`number`

Waits a quantity time in milliseconds.

##### waitOutsideBudget

type: `boolean`<br/>
default: `false`

When it's `true`, [waitForTimeout](#waitfortimeout) is set aside from the `timeout` before the navigation and the other steps share it, and it's skipped when the navigation to a `url` fails or doesn't finish in time, so there is no response. See [wait outside the budget](https://github.com/microlinkhq/browserless/tree/master/packages/goto#wait-outside-the-budget).

##### waitUntil

type: `string` | `string[]`<br/>
default: `'auto'`<br/>
values: `'auto'` | `'load'` | `'domcontentloaded'` | `'networkidle0'` | `'networkidle2'`

Determines when the navigation is considered successful.

If an array of event strings is provided, navigation is considered successful once all events have fired.

Events can be either:

- `'auto'`: A combination of `'load'` and `'networkidle2'` in a smart way to wait the minimum time necessary. For screenshots, the viewport is checked once right after the page loads for signs of unfinished work: little visible content, images or videos still loading, a short animation running, a skeleton (a `skeleton` or `shimmer` class, `aria-busy`, or a grid of identical grey boxes), a recent layout shift, text still fading in or hidden by an inline style, or a WebGL canvas that is unsized, blank or still changing. A page that shows none is captured at once. Otherwise the viewport is checked every 50ms until the signs clear and it stops changing, for at most 3 seconds.
- `'load'`: Consider navigation to be finished when the load event is fired.
- `'domcontentloaded'`: Consider navigation to be finished when the DOMContentLoaded event is fired.
- `'networkidle0'`: Consider navigation to be finished when there are no more than 0 network connections for at least 500 ms.
- `'networkidle2'`: Consider navigation to be finished when there are no more than 2 network connections for at least 500 ms.

### .context()

Returns the [BrowserContext](https://github.com/puppeteer/puppeteer/blob/main/docs/api.md#class-browsercontext) associated with your instance.

```js
const browserContext = await browserless.context()

console.log(browserContext.id)
// => 'D2CD28FDECB1859772B9C5919E563C84'
```

### .withPage(fn, [options])

Returns a higher-order function as a convenient way to interact with a page:

```js
const getTitle = browserless.withPage((page, goto) => async opts => {
  const result = await goto(page, opts)
  return page.title()
})
```

The function will be invoked in the following way:

```js
const title = getTitle({ url: 'https://example.com' })
```

#### fn

type: `function`

The function to be executed. It receives `page, goto` as arguments.

#### options

##### timeout

type: `number`</br>
default: `browserless.timeout`

This setting will change the default maximum navigation time.

### .page([name])

Returns a standalone [Page](https://github.com/puppeteer/puppeteer/blob/ddc59b247282774ccc53e3cc925efc30d4e25675/docs/api.md#class-page) associated with the current browser context.

```js
const page = await browserless.page()
await page.content()
// => '<html><head></head><body></body></html>'
```

#### name

type: `string`</br>
default: `undefined`

Optional name for the page, used in debug logs.

## Extended

### ai

The [`@browserless/ai`](https://npm.im/@browserless/ai) package runs [Chrome Built-in AI](https://developer.chrome.com/docs/ai/built-in-apis) APIs from Node.js:

```js
const createAi = require('@browserless/ai')
const createBrowser = require('browserless')

const browser = createBrowser(createAi.launch({ dir: process.env.BROWSERLESS_AI_DIR }))

const ai = createAi(async teardown => {
  const browserless = await browser.createContext()
  teardown(() => browserless.destroyContext())
  return browserless
})

await ai.capabilities()
await ai.summarize('https://example.com', { type: 'tldr' })
await ai.prompt('https://example.com', { prompt: 'What is this page about?' })
await ai.extract('https://example.com', { schema: { type: 'object', properties: { title: { type: 'string' } } } })
await ai.translate('https://example.com', { sourceLanguage: 'en', targetLanguage: 'es' })
await ai.detectLanguage('https://example.com')
```

Each method is `(url, options)`. Input text is `options.text` when provided, otherwise `document.body.innerText` after navigation. Create options are allow-listed per method (`temperature` / `topK` for prompt, `type` / `length` for summarize, languages for translate and detect).

| Method | Chrome API |
|--------|------------|
| `capabilities` | feature detect |
| `prompt` | `LanguageModel` |
| `extract` | `LanguageModel` + schema |
| `summarize` | `Summarizer` |
| `translate` | `Translator` |
| `detectLanguage` | `LanguageDetector` |

`extract` requires `schema`. `translate` requires `sourceLanguage` and `targetLanguage`.

### brand

The [`@browserless/brand`](https://npm.im/@browserless/brand) package reads the design of any website: the color roles, the type scale and its fonts, spacing, radius, shadows, breakpoints, motion, and the buttons, links and inputs with their hover and focus states. It is what an agent needs to rebuild a page in the same style.

```js
const createBrand = require('@browserless/brand')
const createBrowser = require('browserless')

const browser = createBrowser()
const browserless = await browser.createContext()
const brand = createBrand({ goto: browserless.goto })

const page = await browserless.page()
const design = await brand(page)('https://stripe.com')

console.log(design.colors.primary) // '#533AFD'
console.log(design.typography.scale.body) // { font: 'sohne-var', size: 16, weight: 300, lineHeight: 22.4, letterSpacing: 0 }
```

The page loads like a screenshot does, with its stylesheets and fonts. Every value comes from what the page paints, not from its source:

- `colors.primary` is the saturated color with the most evidence of use (call-to-action fills, links, painted area, a declared `--brand` / `--primary` variable), and the browser's default link blue never counts. A page with no saturated brand color gets its logo's color when `logoColors` is given, then a repeated control fill that stands out from the background (black on notion.so), otherwise null.
- `colors.background`, `surface`, `inverse` and the `palette` come from sampling what is painted across the page, translucent layers composited, and are checked against screenshots of it: what the DOM declares but the screen never shows does not count.
- `colors.text` is the color of the paragraphs, when it reads against the background, never the computed color of `<body>`. A page with no paragraphs takes a declared text variable it paints, then the text paint covering the most characters.
- `typography.scale.body` is the font and size covering the most characters of the paragraphs, so a long menu or a list of links does not win. A page with little prose takes the style covering the most characters.
- `layout.breakpoints` and `layout.motion` are read from the stylesheet text through the DevTools protocol, so cross-origin stylesheets count.
- Hover and focus states are forced with `CSS.forcePseudoState`, without moving a mouse.

A value the page does not show is `null`, never guessed. Pass `groups` to skip what you don't need:

```js
const design = await brand(page)(url, { groups: { components: false } })
```

`brand.extract(page)` reads a page you already loaded, for example after a screenshot of the same page. The extraction runs under a deadline, 10 seconds by default (`extractTimeout` when loading a URL, `timeout` in `brand.extract`), and leaves the page's DOM untouched. It scrolls the page one screen at a time to check what is actually painted, and scrolls it back when it is done.

### function

The [`@browserless/function`](https://npm.im/@browserless/function) package provides a secure sandbox to run arbitrary JavaScript code with runtime access to a browser page:

```js
const createFunction = require('@browserless/function')()

const code = async ({ page }) => page.evaluate('jQuery.fn.jquery')

const version = createFunction(code)

const { isFulfilled, value } = await version('https://jquery.com')

// => {
//   isFulfilled: true,
//   value: '1.13.1'
// }
```

#### options

Besides the following properties, any other argument provided will be available during the code execution.

##### vmOpts

The hosted code runs inside a secure sandbox created via [isolated-function](https://npm.im/isolated-function).

##### gotoOpts

Any [goto#options](/#options-6) can be passed for tuning the internal URL resolution.

### lighthouse

The [`@browserless/lighthouse`](https://npm.im/@browserless/lighthouse) package provides you the setup for running [Lighthouse](https://developers.google.com/web/tools/lighthouse) reports backed by browserless.

```js
const createLighthouse = require('@browserless/lighthouse')
const createBrowser = require('browserless')
const { writeFile } = require('fs/promises')

const browser = createBrowser()

const lighthouse = createLighthouse(async teardown => {
  const browserless = await browser.createContext()
  teardown(() => browserless.destroyContext())
  return browserless
})

const report = await lighthouse('https://microlink.io')
await writeFile('report.json', JSON.stringify(report, null, 2))
await browser.close()
```

The report will be generated for the provided URL. This extends the `lighthouse:default` settings. These settings are similar to the Google Chrome Audits reports on Developer Tools.

#### options

The [Lighthouse configuration](https://github.com/GoogleChrome/lighthouse/blob/main/docs/configuration.md) that will extend `'lighthouse:default'` settings:

```js
const report = await lighthouse(url, {
  onlyCategories: ['accessibility']
})
```

Also, you can extend from a different preset of settings:

```js
const report = await lighthouse(url, {
  preset: 'desktop',
  onlyCategories: ['accessibility']
})
```

The preset must be one Lighthouse ships, such as `desktop`, `lr-desktop` or `lr-mobile`. An unknown name rejects with a `TypeError` that lists the valid presets, before a browser is started.

The first run of a process loads Lighthouse on the main thread. Call `await createLighthouse.warmup()` before a server takes traffic to load it earlier. See [`@browserless/lighthouse`](https://github.com/microlinkhq/browserless/tree/master/packages/lighthouse#loading-lighthouse-before-the-first-run).

To compute the report on a [worker thread](https://nodejs.org/api/worker_threads.html) instead of the main one, use `createLighthouse(getBrowserless, { auditWorker: true })`. See [`@browserless/lighthouse`](https://github.com/microlinkhq/browserless/tree/master/packages/lighthouse#keeping-the-main-thread-free).

Additionally, you can setup:

##### logLevel

type: `string`<br/>
default: `'error'`<br/>
values: `'silent'` | `'error'` | `'info'` | `'verbose'` </br>

The level of logging to enable.

##### output

type: `string` | `string[]`<br/>
default: `'json'`<br/>
values: `'json'` | `'csv'` | `'html'`

The type(s) of report output to be produced.

##### timeout

type: `number`</br>
default: `browserless.timeout`

Changes the default maximum navigation time.

### screencast

The [`@browserless/screencast`](https://npm.im/@browserless/screencast) package allows you to capture each frame of a browser navigation using puppeteer.

<div style="margin: auto;">
  <video poster="/static/screencast.png" loop="" controls="" src="https://github.com/microlinkhq/browserless/assets/2096101/a1753a2f-d4bb-47f1-a457-a0b73bb9d65d" style="width: 100%;border-radius: 4px;" autoplay=""></video>
</div>

This API is similar to [screenshots](#screenshoturl-options), but you have a more granular control over the frame and the output:

```js
const createScreencast = require('@browserless/screencast')
const createBrowser = require('browserless')

const browser = createBrowser()
const browserless = await browser.createContext()
const page = await browserless.page()

const screencast = createScreencast(page, { 
  maxWidth: 1280, 
  maxHeight: 800 
})

const frames = []
screencast.onFrame(data => frames.push(data))

screencast.start()
await browserless.goto(page, { url, waitForTimeout: 300 })
await screencast.stop()

console.log(frames)
```

See a [full example](/blob/master/packages/screencast/examples/server.js) that generates a GIF.

#### page

type: `object`

The [Page](https://pptr.dev/api/puppeteer.page) object.

#### options

See [Page.startScreencast](https://chromedevtools.github.io/devtools-protocol/tot/Page/#method-startScreencast) to know all the options and values supported.

## Packages

**browserless** is internally divided into multiple packages, this way you only use code you need.

| Package                                                                                               | Version                                                                                                                                     |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| [browserless](https://github.com/microlinkhq/browserless/tree/master/packages/browserless)            | [![npm](https://img.shields.io/npm/v/browserless.svg?style=flat-square)](https://www.npmjs.com/package/browserless)                         |
| [@browserless/ai](https://github.com/microlinkhq/browserless/tree/master/packages/ai)                 | [![npm](https://img.shields.io/npm/v/@browserless/ai.svg?style=flat-square)](https://www.npmjs.com/package/@browserless/ai)                 |
| [@browserless/brand](https://github.com/microlinkhq/browserless/tree/master/packages/brand)           | [![npm](https://img.shields.io/npm/v/@browserless/brand.svg?style=flat-square)](https://www.npmjs.com/package/@browserless/brand)           |
| [@browserless/capture](https://github.com/microlinkhq/browserless/tree/master/packages/capture)       | [![npm](https://img.shields.io/npm/v/@browserless/capture.svg?style=flat-square)](https://www.npmjs.com/package/@browserless/capture)       |
| [@browserless/cli](https://github.com/microlinkhq/browserless/tree/master/packages/cli)               | [![npm](https://img.shields.io/npm/v/@browserless/cli.svg?style=flat-square)](https://www.npmjs.com/package/@browserless/cli)               |
| [@browserless/devices](https://github.com/microlinkhq/browserless/tree/master/packages/devices)       | [![npm](https://img.shields.io/npm/v/@browserless/devices.svg?style=flat-square)](https://www.npmjs.com/package/@browserless/devices)       |
| [@browserless/errors](https://github.com/microlinkhq/browserless/tree/master/packages/errors)         | [![npm](https://img.shields.io/npm/v/@browserless/errors.svg?style=flat-square)](https://www.npmjs.com/package/@browserless/errors)         |
| [@browserless/examples](https://github.com/microlinkhq/browserless/tree/master/packages/examples)     | [![npm](https://img.shields.io/npm/v/@browserless/examples.svg?style=flat-square)](https://www.npmjs.com/package/@browserless/examples)     |
| [@browserless/function](https://github.com/microlinkhq/browserless/tree/master/packages/function)     | [![npm](https://img.shields.io/npm/v/@browserless/function.svg?style=flat-square)](https://www.npmjs.com/package/@browserless/function)     |
| [@browserless/goto](https://github.com/microlinkhq/browserless/tree/master/packages/goto)             | [![npm](https://img.shields.io/npm/v/@browserless/goto.svg?style=flat-square)](https://www.npmjs.com/package/@browserless/goto)             |
| [@browserless/lighthouse](https://github.com/microlinkhq/browserless/tree/master/packages/lighthouse) | [![npm](https://img.shields.io/npm/v/@browserless/lighthouse.svg?style=flat-square)](https://www.npmjs.com/package/@browserless/lighthouse) |
| [@browserless/pdf](https://github.com/microlinkhq/browserless/tree/master/packages/pdf)               | [![npm](https://img.shields.io/npm/v/@browserless/pdf.svg?style=flat-square)](https://www.npmjs.com/package/@browserless/pdf)               |
| [@browserless/screencast](https://github.com/microlinkhq/browserless/tree/master/packages/screencast) | [![npm](https://img.shields.io/npm/v/@browserless/screencast.svg?style=flat-square)](https://www.npmjs.com/package/@browserless/screencast) |
| [@browserless/screenshot](https://github.com/microlinkhq/browserless/tree/master/packages/screenshot) | [![npm](https://img.shields.io/npm/v/@browserless/screenshot.svg?style=flat-square)](https://www.npmjs.com/package/@browserless/screenshot) |

## FAQ

**Q: Why use `browserless` over `puppeteer`?**

**browserless** does not replace Puppeteer; it complements it. It acts as a syntactic sugar layer over official Headless Chrome, optimized for production scenarios.

**Q: Is there a hosted cloud solution?**

Yes. If you don't want to manage the infrastructure of headless browsers, proxies, and antibot workarounds, use the [Microlink API](https://microlink.io) we've built.

It scales on demand and [starts for free](https://microlink.io/free).

**Q: Why do you block ads scripts by default?**

Headless navigation is expensive compared to just fetching the content from a website.

To speed up the process, we block ad scripts by default because most of them are resource-intensive.

**Q: My output is different from what I expected**

**Browserless** might have been too smart and blocked a request that you need.

You can activate debug mode using `DEBUG=browserless` environment variable in order to see what is happening under the hood:

Consider opening an [issue](https://github.com/microlinkhq/browserless/issues/new) with the debug trace.

**Q: I want to use `browserless` on AWS Lambda**

Yes, check [chrome-aws-lambda](https://github.com/alixaxel/chrome-aws-lambda) to setup AWS Lambda with a binary compatible.

## License

**browserless** © [Microlink](https://microlink.io), released under the [MIT](https://github.com/microlinkhq/browserless/blob/master/LICENSE.md) License.<br>
Authored and maintained by [Microlink](https://microlink.io) with help from [contributors](https://github.com/microlinkhq/browserless/contributors).

The [logo](https://thenounproject.com/term/browser/288309/) has been designed by [xinh studio](https://xinh.studio).

> [microlink.io](https://microlink.io) · GitHub [microlinkhq](https://github.com/microlinkhq) · X [@microlinkhq](https://x.com/microlinkhq)
