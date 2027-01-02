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

> @browserless/screenshot: Take a clean screenshot of any website.

See the [screenshot section](https://browserless.js.org/#/?id=screenshoturl-options) on our website for more information.

## Install

Using npm:

```sh
npm install @browserless/screenshot --save
```

## About

This package provides **advanced screenshot capture** with smart defaults, browser frame overlays, gradient backgrounds, and automatic code syntax highlighting. It wraps Puppeteer's `page.screenshot()` with features optimized for production use.

### What this package does

The `@browserless/screenshot` package allows you to:

- **Capture screenshots** with device emulation and smart waiting
- **Add browser frame overlays** (dark or light theme)
- **Apply gradient or image backgrounds** for social media-ready images
- **Auto-detect blank screenshots** and retry until content renders
- **Syntax highlight code** (JSON, text) with Prism.js themes
- **Capture specific elements** using CSS selectors
- **Take full-page screenshots** with lazy-loaded content support

### Usage

```js
const createScreenshot = require('@browserless/screenshot')
const createGoto = require('@browserless/goto')

const goto = createGoto({ timeout: 30000 })
const screenshot = createScreenshot({ goto })

// With browserless
const browserless = await browser.createContext()
const buffer = await browserless.screenshot('https://example.com')

// With overlay
const buffer = await browserless.screenshot('https://example.com', {
  overlay: {
    browser: 'dark',
    background: 'linear-gradient(45deg, #FF057C 0%, #8D0B93 50%, #321575 100%)'
  }
})
```

### Options

| Option        | Type       | Default                     | Description                                                                   |
| ------------- | ---------- | --------------------------- | ----------------------------------------------------------------------------- |
| `type`        | `string`   | `'png'`                     | Image format: `'png'`, `'jpeg'`, `'webp'`                                     |
| `quality`     | `number`   | —                           | Quality (0-100) for JPEG/WebP                                                 |
| `fullPage`    | `boolean`  | `false`                     | Capture full scrollable page                                                  |
| `element`     | `string`   | —                           | CSS selector for element screenshot                                           |
| `codeScheme`  | `string`   | `'atom-dark'`               | Prism.js theme for code highlighting                                          |
| `waitUntil`   | `string`   | `'auto'`                    | When to consider navigation done                                              |
| `isPageReady` | `function` | `({ isWhite }) => !isWhite` | Custom readiness predicate for retry loop                                     |
| `beforeScroll` | `function` | —                          | Called before a `fullPage` capture scrolls the page; throw to stop it (see below) |
| `onScrollStep` | `function` | —                          | Called after each step of a `fullPage` scroll with the pace measured so far; throw to stop it (see below) |
| `lockScrollRoot` | `boolean` | `false`                   | Keep scrolling what the `fullPage` scroll started on, instead of looking for an inner scroller at every step (see below) |
| `lowResScroll` | `boolean` | `false`                     | Draw the page at a tenth of its size while the `fullPage` scroll runs, so a slow scroll takes less CPU (see below) |
| `scrollStepMs` | `number` | `50`                         | Milliseconds the `fullPage` scroll waits after each step (see below) |
| `overlay`     | `object`   | `{}`                        | Browser overlay options (`browser`, `background`, `gotOpts`, `margin`, `url`) |

All [Puppeteer page.screenshot() options](https://pptr.dev/api/puppeteer.screenshotoptions) are supported.

A WebP image cannot be wider or taller than 16383 pixels, and a JPEG cannot be wider or taller than 65535 pixels. The JPEG side drops to 65500 when the capture is decoded again before it is returned: with `overlay`, when `waitUntil: 'auto'`, the default, reads the capture itself to tell if the page is ready (any capture but a full page), and when a full page has cross-origin iframes below the viewport. A `'webp'` or `'jpeg'` capture whose output would pass that side, after `deviceScaleFactor` and any full-page scaling, fails at once with `EIMAGESIZE` instead of retrying a capture that cannot be encoded. PNG has no such guard. With `waitUntil: 'auto'` the check that reads the capture cannot take more than 268402689 pixels, so a larger viewport or clip also fails with `EIMAGESIZE`; another `waitUntil` returns it. An overlay that draws its canvas, one with a `browser` frame or without an image `background`, also fails with `EIMAGESIZE` when that canvas, the capture plus its margins and frame, passes 32767 pixels a side or 268402689 pixels in total, whatever the type. An image `background` with no frame has no canvas limit, but the capture itself cannot pass 268402689 pixels.

### Stopping before the full-page scroll

A `fullPage` capture scrolls the whole page, so content that loads on scroll is drawn. On a very tall page that scroll can take most of the time a capture has. `beforeScroll` is called after the page height is measured and before a scroll starts, with:

- `height`: the height in pixels to be scrolled: of the document, or of the inner scroller that is scrolled in its place.
- `minDuration`: the least time in milliseconds a full scroll of that height can take. The scroll moves 95% of the viewport every 50ms, and never runs past its timeout. It holds while the page keeps that size: one that shrinks while it is scrolled can finish sooner.

Throw from it, or return a rejected promise, to stop the capture: it rejects with that error. The capture waits for the function, so keep it quick. Without it, captures behave as before.

A capture can call it twice. A page that is not ready at first gets a short scroll, of at most 5 seconds, while its readiness is checked, and is scrolled again once it is ready, unless the short scroll already reached the end of an inner scroller. It is not called when nothing is scrolled. If the height cannot be read, because the page navigates while it is measured, the page is scrolled without the call.

```js
const buffer = await browserless.screenshot(url, {
  fullPage: true,
  beforeScroll: ({ height, minDuration }) => {
    if (minDuration > 10000) throw new Error(`a ${height}px page takes too long to scroll`)
  }
})
```

### Stopping a scroll that is too slow

`minDuration` assumes the fastest scroll. A page that works while it is scrolled, such as one that loads and decodes images, makes each step take longer than 50ms, so a page that passed `beforeScroll` can still scroll for most of the time the capture has. `onScrollStep` is called after each step of the scroll, with:

- `height`: the height in pixels being scrolled, measured at that step.
- `scrolled`: the pixels scrolled so far, never more than `height`. It starts again from 0 if the scroll [moves to another element](#keeping-the-scroll-on-the-document).
- `duration`: the time in milliseconds the scroll has taken so far.
- `remainingDuration`: the time in milliseconds the rest of the scroll takes at the pace measured so far. The pace counts from the first step, so a wait for the scroller to appear is not charged to every step. It never runs past the scroll's timeout, and it is `0` once the scroll reached the end.

Throw from it, or return a rejected promise, to stop the capture: it rejects with that error the rest of the page is not scrolled and the page goes back to the top. The wait counts against the scroll's timeout: a promise still pending when it runs out is not waited for, so what it settles to later is ignored, and the capture goes on as it does for any scroll that ran out of time. The scroll waits for the function before each next step, so keep it quick: the wait adds about 2ms a step. It is called for every scroll `beforeScroll` is asked about, the short one of a page that is not ready included. Without it, the scroll does not pause and captures behave as before.

```js
const buffer = await browserless.screenshot(url, {
  fullPage: true,
  onScrollStep: ({ height, remainingDuration }) => {
    if (remainingDuration > 10000) throw new Error(`a ${height}px page scrolls too slowly`)
  }
})
```

### Images that arrive after the scroll

A `fullPage` scroll moves every 50ms. A page that adds its content while it is scrolled, such as a document viewer, can add an image to a place the scroll already passed, and an image that loads once it is seen is then never asked for.

After the scroll, the capture waits for the scripts and requests the scroll started, goes back to the images still without a source, and waits for what they load. It leaves each image as soon as it has a source, about 35ms each on a 129-page document. A page whose images all loaded is not scrolled again, and a page that is visited is left where its scroll was.

Each wait is for the requests open when it starts, so a page that polls does not extend it. It goes on while they keep being answered, and ends after 2 seconds without an answer. A visit of the page ends after 3 shown places which load nothing, and each image it loads allows one more. Another visit follows while the last one loaded an image or brought a script or request answer. A place the scroll cannot bring on screen, such as a slide of a carousel, is tried once and does not count. Everything ends at seven eighths of `timeout`, counted from the start of the navigation. The capture is then made with what loaded. When content was still arriving at that moment, or an image had not been reached, what `prepare` returns has `isContentCut: true`, so a caller can refuse a page with missing content. Content is still arriving when a script, request or image is pending and one was answered in the last 2 seconds, so a request that never answers is not.

### Keeping the scroll on the document

A `fullPage` capture scrolls one thing: the document, or its tallest inner scroller when that one is taller or the document itself barely scrolls (200px or less), as in an app shell. The same rule picks the element that is expanded before the capture. When that answer changes during the scroll, because the document or the inner scroller became longer or the page removed the scroller, the scroll starts again at the top of the one it moves to, unless `lockScrollRoot` is set. A sidebar with its own scroll does not take the place of a longer document next to it.

Until it finds an inner scroller, the `fullPage` scroll looks for one before every step, reading the style of every element on the page. On a page of thousands of elements that scrolls as a whole, that search makes each step take longer than its 50ms wait: on a 14,700-element document it took 6ms a step, and 30ms with the CPU slowed down 4 times.

With `lockScrollRoot: true`, the scroll looks for an inner scroller until its first step and then keeps scrolling what it started on. It still scrolls by the same steps and waits the same time between them, so content that loads on scroll still loads. An inner scroller that appears only after the scroll started is then not scrolled.

The choice lasts for one scroll. With `waitUntil: 'auto'`, a page that is not ready yet can get a short scroll and later the full one. The full one looks again before its first step, so it scrolls an inner scroller the page added in between.

### Scrolling without drawing every step in full

Chromium draws every step of the `fullPage` scroll, although nothing captures those frames. On a server without a GPU the CPU does that work, and on a long page with many images it takes most of the scroll: on a 53,000px document viewer it was 9.9 of the 14.2 seconds of CPU the scroll used.

With `lowResScroll: true`, the page is drawn at a tenth of its size while it scrolls, and at its full size again once the scroll ends, fails or is stopped. Only the drawing changes. The page keeps its layout, `innerWidth`, `devicePixelRatio` and styles, and gets no `resize` event, so lazy images and every kind of `IntersectionObserver` load the same content.

### Waiting less between the steps of a scroll

The `fullPage` scroll moves by 95% of the viewport and waits 50ms after each step. On a server with CPU to spare that wait is most of a long scroll: at an 800px viewport it is 6.6 seconds on a 100,000px page.

`scrollStepMs` sets that wait. A shorter one is only safe on a page you have tested. Content that loads with an `IntersectionObserver`, `loading="lazy"` or a listener that handles every scroll event still loads, and an image the scroll passes before it loads is visited again at the end. A page that limits how often its scroll listener runs loads less. Of 100 sections of 400px, with the listener limited to once every 100ms, 50ms loads 79 and 25ms loads 42.

The `minDuration` that `beforeScroll` gets follows this option.

### Browser Overlay

Add a browser frame around your screenshot for a polished look:

```js
const buffer = await browserless.screenshot(url, {
  overlay: {
    // Browser frame theme: 'dark' or 'light'
    browser: 'dark',

    // Background: color, gradient, or image URL
    background: 'linear-gradient(225deg, #FF057C 0%, #8D0B93 50%, #321575 100%)',

    // Margin around the framed screenshot (default: 0.2)
    margin: 0.2,

    // Text in the address bar: true for the loaded page's hostname, or any string
    url: true
  }
})
```

The frame is drawn at runtime to fit the capture, so it works at any viewport, `deviceScaleFactor`, `fullPage` or `element` screenshot. The title bar keeps its CSS size (38px tall) and is scaled to the capture's pixel density: `deviceScaleFactor` times any `clip.scale`, including the scale a full page past the pixel budget is captured at. A clip with `captureBeyondViewport: false` is captured without its scale, as Puppeteer does, and so is its frame. An `element` capture replaces `clip` with the element's box, so a `clip.scale` passed with it applies to neither the capture nor the frame. Below 560 CSS pixels wide, the toolbar buttons are dropped and the address bar fills the space next to the window controls.

`url: true` writes the hostname of the page that was captured, after redirects, without `www.` and in Unicode (`https://www.apple.com/mac` shows `apple.com`, `https://xn--mnchen-3ya.de` shows `münchen.de`). A string is written as given, so `url: 'microlink.io/docs'` shows exactly that; a tab is drawn as a space, and other control characters are dropped. Without `url` the address bar stays empty. Text that does not fit is cut between whole characters and ends with an ellipsis (only the ellipsis when not even one character fits); the cut is found by rendering the text with the fonts installed where the screenshot is taken, at the capture's pixel density. Only the first 2048 characters are drawn: a longer `url` always ends with an ellipsis.

`margin` is a ratio of the framed screenshot's size (`0.2` or `'20%'`): it adds `margin / 4` of the width on each side and `margin / 2` of the height above and below. An image `background` is resized to cover the whole canvas. Without a `background`, or with an empty one, the margin is transparent.

#### Background Options

```js
// Solid color
overlay: { background: '#c1c1c1' }

// CSS gradient
overlay: { background: 'linear-gradient(45deg, #12c2e9, #c471ed, #f64f59)' }

// Image URL
overlay: { background: 'https://picsum.photos/1920/1080' }
```

An image URL is downloaded with [got](https://github.com/sindresorhus/got). Pass `gotOpts` to set its [options](https://github.com/sindresorhus/got/blob/main/documentation/2-options.md), such as a timeout, headers or hooks:

```js
overlay: {
  background: 'https://picsum.photos/1920/1080',
  gotOpts: { timeout: { request: 5000 } }
}
```

### Element Screenshots

Capture a specific DOM element:

```js
const buffer = await browserless.screenshot(url, {
  element: '.hero-section'
})

// The package waits for the element to be visible
const buffer = await browserless.screenshot(url, {
  element: '#main-content'
})
```

If the element never becomes visible within the timeout, or it is removed from the page before it can be measured, `screenshot` throws instead of capturing the viewport.

### Full Page Screenshots

Capture the entire scrollable page with lazy-loaded content:

```js
const buffer = await browserless.screenshot(url, {
  fullPage: true
})
```

The package automatically:
1. Waits for DOM stability
2. Scrolls through the page to trigger lazy-loaded images
3. Scrolls back to top
4. Takes the screenshot

### Code Syntax Highlighting

When the response is JSON or plain text, the package automatically renders it with syntax highlighting:

```js
// Screenshot of a JSON API response
const buffer = await browserless.screenshot('https://api.example.com/data', {
  codeScheme: 'atom-dark'  // or any Prism.js theme
})
```

The theme gets the time the navigation left of two thirds of `timeout`, and never less than one step (`timeout / 11`). A theme already being written when that time ends is waited for, and the capture fails if it fails, because the raw page is gone by then. When it does not arrive, because the time runs out, the `codeScheme` is unknown or Chrome dropped the response body (above about 20 MB), the page is captured without it.

Available themes from [automad-prism-themes](https://github.com/automadcms/automad-prism-themes) and [prism-themes](https://github.com/PrismJS/prism-themes). When a theme exists in both, the automad version is used.

| Theme                             | Source       |
| --------------------------------- | ------------ |
| `a11y-dark`                       | prism-themes |
| `atom-dark`                       | automad      |
| `atom-one-dark`                   | automad      |
| `atom-one-light`                  | automad      |
| `aura-dark`                       | automad      |
| `automad-dark`                    | automad      |
| `automad-light`                   | automad      |
| `ayu-dark`                        | automad      |
| `ayu-light`                       | automad      |
| `ayu-mirage`                      | automad      |
| `base`                            | automad      |
| `base16-ateliersulphurpool.light` | prism-themes |
| `bearded-arc-blueberry`           | automad      |
| `bearded-vivid-light`             | automad      |
| `boola-dark`                      | automad      |
| `boola-light`                     | automad      |
| `catppuccin-frappe`               | automad      |
| `catppuccin-latte`                | automad      |
| `catppuccin-macchiato`            | automad      |
| `catppuccin-mocha`                | automad      |
| `cb`                              | prism-themes |
| `coldark-cold`                    | automad      |
| `coldark-dark`                    | automad      |
| `coy-without-shadows`             | prism-themes |
| `darcula`                         | prism-themes |
| `dark-frost`                      | automad      |
| `dark-space`                      | automad      |
| `dracula`                         | automad      |
| `duotone-dark`                    | automad      |
| `duotone-earth`                   | automad      |
| `duotone-forest`                  | automad      |
| `duotone-light`                   | automad      |
| `duotone-sea`                     | automad      |
| `duotone-space`                   | automad      |
| `ghcolors`                        | prism-themes |
| `github-dark`                     | automad      |
| `github-light`                    | automad      |
| `gruvbox-dark`                    | automad      |
| `gruvbox-light`                   | automad      |
| `holi-theme`                      | prism-themes |
| `hopscotch`                       | prism-themes |
| `laserwave`                       | automad      |
| `lucario`                         | prism-themes |
| `material-dark`                   | prism-themes |
| `material-light`                  | prism-themes |
| `material-oceanic`                | prism-themes |
| `night-owl`                       | automad      |
| `night-owl-light`                 | automad      |
| `nightfall`                       | automad      |
| `nord`                            | automad      |
| `one-dark`                        | prism-themes |
| `one-light`                       | prism-themes |
| `panda`                           | automad      |
| `poimandres`                      | automad      |
| `pojoaque`                        | prism-themes |
| `rose-pine`                       | automad      |
| `rose-pine-dawn`                  | automad      |
| `sakura-sun`                      | automad      |
| `sea-shells-dark`                 | automad      |
| `serendipity-midnight`            | automad      |
| `serendipity-morning`             | automad      |
| `serendipity-sunset`              | automad      |
| `shades-of-purple`                | automad      |
| `solarized-dark-atom`             | automad      |
| `synthwave84`                     | automad      |
| `tailwind-ice`                    | automad      |
| `tailwind-moon-blue`              | automad      |
| `tokyo-night`                     | automad      |
| `tokyo-night-light`               | automad      |
| `tokyo-night-storm`               | automad      |
| `verdandi`                        | automad      |
| `verdandi-alter`                  | automad      |
| `violet-dream`                    | automad      |
| `vs`                              | prism-themes |
| `vsc-dark-plus`                   | automad      |
| `xonokai`                         | prism-themes |
| `z-touch`                         | prism-themes |

Some themes also offer light/dark combo variants that bundle both modes in a single CSS file, switching automatically based on the page's dark mode class. Since screenshots render without a dark mode context, the light variant will always be used — prefer explicit themes like `github-light` or `github-dark` instead.

Available combo themes:

| Combo theme                        | Light                 | Dark                    |
| ---------------------------------- | --------------------- | ----------------------- |
| `atom-one.light-dark`              | `atom-one-light`      | `atom-one-dark`         |
| `automad.light-dark`               | `automad-light`       | `automad-dark`          |
| `ayu.light-dark`                   | `ayu-light`           | `ayu-dark`              |
| `ayu-mirage.light-dark`            | `ayu-light`           | `ayu-mirage`            |
| `bearded-arc-blueberry.light-dark` | `bearded-vivid-light` | `bearded-arc-blueberry` |
| `boola.light-dark`                 | `boola-light`         | `boola-dark`            |
| `catppuccin-frappe.light-dark`     | `catppuccin-latte`    | `catppuccin-frappe`     |
| `catppuccin-macchiato.light-dark`  | `catppuccin-latte`    | `catppuccin-macchiato`  |
| `catppuccin-mocha.light-dark`      | `catppuccin-latte`    | `catppuccin-mocha`      |
| `coldark.light-dark`               | `coldark-cold`        | `coldark-dark`          |
| `github.light-dark`                | `github-light`        | `github-dark`           |
| `gruvbox.light-dark`               | `gruvbox-light`       | `gruvbox-dark`          |
| `night-owl.light-dark`             | `night-owl-light`     | `night-owl`             |
| `rose-pine.light-dark`             | `rose-pine-dawn`      | `rose-pine`             |
| `serendipity-midnight.light-dark`  | `serendipity-morning` | `serendipity-midnight`  |
| `serendipity-sunset.light-dark`    | `serendipity-morning` | `serendipity-sunset`    |
| `tailwind-moon-blue.light-dark`    | `tailwind-ice`        | `tailwind-moon-blue`    |
| `tokyo-night-storm.light-dark`     | `tokyo-night-light`   | `tokyo-night-storm`     |
| `tokyo-night.light-dark`           | `tokyo-night-light`   | `tokyo-night`           |
| `verdandi.light-dark`              | `verdandi`            | `verdandi-alter`        |

### Smart Content Detection

When `waitUntil: 'auto'` (the default), the package:

1. Navigates to the page
2. Waits for the viewport to settle (loaders, skeletons, fading text, pending images)
3. Waits for fonts to load and for rendered images in the viewport to decode
4. Takes a screenshot
5. If the screenshot is blank/white, retries with additional waiting
6. For `fullPage`, scrolls the whole document so lazy content below the fold loads, paints the cross-origin iframes Chromium leaves blank outside the viewport, then captures it

This ensures JavaScript-rendered content is fully loaded.

### Capturing a page that navigates

Chrome never answers a `Page.captureScreenshot` that is pending when the page's main frame navigates, and puppeteer's `page.screenshot` holds a browser-wide lock until that answer comes, so every other `page.screenshot` in the same browser waits too. The package never calls `page.screenshot`. It exports the two pieces it captures with instead:

```js
const { takeScreenshot, captureUnlessNavigated } = require('@browserless/screenshot')

const buffer = await takeScreenshot(page, { type: 'jpeg', quality: 80 })
const base64 = await captureUnlessNavigated(page, cdpSession, { format: 'png' })
```

- `takeScreenshot(page, options)` takes the options of `page.screenshot` (except `path` and `encoding`), refuses the same invalid ones with the same messages, and returns a `Buffer`. Captures of the same page run one at a time, and captures of different pages never wait for each other.
- `captureUnlessNavigated(page, session, params)` sends `Page.captureScreenshot` with `params` on `session` and resolves its base64 `data`.

Both reject with an `Execution context was destroyed` error when the main frame navigates while the capture is pending. `isContextDestroyed` from `@browserless/errors` matches it, and the screenshot pipeline takes the shot again. A capture lost this way stays pending on its CDP session until the session detaches or its page closes.

### Examples

#### Social media card

```js
const buffer = await browserless.screenshot('https://example.com', {
  device: 'iPhone 13',
  overlay: {
    browser: 'light',
    background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)'
  }
})
```

#### API documentation screenshot

```js
const buffer = await browserless.screenshot('https://api.example.com/docs', {
  fullPage: true,
  type: 'jpeg',
  quality: 85
})
```

#### Specific component

```js
const buffer = await browserless.screenshot('https://example.com', {
  element: '[data-testid="pricing-table"]',
  type: 'png'
})
```

### Architecture

```
@browserless/screenshot
├── src/
│   ├── index.js            → createCapture pipeline and the screenshot entry point
│   ├── settle.js           → Waits for the viewport to stop changing
│   ├── viewport-images.js  → In-page rules for on-screen images that are still loading
│   ├── prepare-full-document.js → Full-page scroll, overflow expansion and consent wait
│   ├── take-screenshot.js  → `page.screenshot` without the browser-wide lock
│   ├── capture-unless-navigated.js → Rejects a capture the main frame navigates away from
│   ├── is-transient-context-loss.js → Tells a navigation apart from a closed page
│   ├── evaluate-isolated.js → Runs page functions in the isolated world
│   ├── is-white-screenshot.js → Blank screenshot detection using sharp
│   ├── time-span.js        → Elapsed-time timer
│   ├── overlay/
│   │   ├── index.js        → Browser frame and background composition
│   │   ├── dark.png        → Dark browser frame
│   │   └── light.png       → Light browser frame
│   └── pretty/
│       ├── index.js        → Code content detection and rendering
│       ├── html.js         → HTML template for code display
│       ├── prism.js        → Prism.js syntax highlighter
│       └── theme.js        → Prism theme loader
└── test/
    ├── fixtures/           → Images shared by the tests
    └── *.js                → Tests
```

### How it fits in the monorepo

This is a **core functionality package** for screenshot capture:

| Consumer             | Purpose                                        |
| -------------------- | ---------------------------------------------- |
| `browserless` (core) | Provides the `.screenshot()` method            |
| `@browserless/cli`   | Powers the `browserless screenshot` command    |
| `@browserless/pdf`   | Prints through `createCapture`, the same pipeline a screenshot runs |

### Dependencies

| Package                | Purpose                                                          |
| ---------------------- | ---------------------------------------------------------------- |
| `@browserless/goto`    | Page navigation with ad blocking                                 |
| `sharp`                | Image composition for overlays; White/blank screenshot detection |
| `automad-prism-themes` | Syntax highlighting themes                                       |
| `svg-gradient`         | Generate gradient backgrounds                                    |
| `got`                  | Fetch remote background images                                   |
| `is-html-content`      | Detect if content is HTML vs code                                |

## License

**@browserless/screenshot** © [Microlink](https://microlink.io), released under the [MIT](https://github.com/microlinkhq/browserless/blob/master/LICENSE.md) License.<br>
Authored and maintained by [Microlink](https://microlink.io) with help from [contributors](https://github.com/microlinkhq/browserless/contributors).

The [logo](https://thenounproject.com/term/browser/288309/) has been designed by [xinh studio](https://xinh.studio).

> [microlink.io](https://microlink.io) · GitHub [microlinkhq](https://github.com/microlinkhq) · X [@microlinkhq](https://x.com/microlinkhq)
