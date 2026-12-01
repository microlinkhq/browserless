<div align="center">
  <img style="width: 500px; margin:3rem 0 1.5rem;" src="https://github.com/microlinkhq/browserless/raw/master/static/logo-banner.png#gh-light-mode-only" alt="browserless">
  <img style="width: 500px; margin:3rem 0 1.5rem;" src="https://github.com/microlinkhq/browserless/raw/master/static/logo-banner-light.png#gh-dark-mode-only" alt="browserless">
  <br><br>
  <a href="https://microlink.io"><img src="https://img.shields.io/badge/powered_by-microlink.io-blue?style=flat-square&color=%23EA407B" alt="Powered by microlink.io"></a>
  <img src="https://img.shields.io/github/tag/microlinkhq/browserless.svg?style=flat-square" alt="Last version">
  <a href="https://coveralls.io/github/microlinkhq/browserless"><img src="https://img.shields.io/coveralls/microlinkhq/browserless.svg?style=flat-square" alt="Coverage Status"></a>
  <a href="https://www.npmjs.org/package/@browserless/capture"><img src="https://img.shields.io/npm/dm/@browserless/capture.svg?style=flat-square" alt="NPM Status"></a>
  <br><br>
</div>

> @browserless/capture: Record a Puppeteer page using tabCapture API.

## Install

```sh
npm install @browserless/capture --save
```

## Usage

```js
const createBrowser = require('browserless')
const createCapture = require('@browserless/capture')

const withCaptureExtension = (launchOpts = {}) => {
  const ignoreDefaultArgs = launchOpts.ignoreDefaultArgs

  return {
    ...launchOpts,
    args: [
      ...(launchOpts.args || []),
      `--allowlisted-extension-id=${createCapture.extensionId}`,
      `--disable-extensions-except=${createCapture.extensionPath}`,
      `--load-extension=${createCapture.extensionPath}`
    ],
    ignoreDefaultArgs:
      ignoreDefaultArgs === true
        ? true
        : [
            ...new Set([
              ...(Array.isArray(ignoreDefaultArgs) ? ignoreDefaultArgs : []),
              '--disable-extensions'
            ])
          ]
  }
}

const browser = createBrowser(withCaptureExtension({ headless: 'new' }))

const browserless = await browser.createContext()
const puppeteerBrowser = await browserless.browser()
const page = await puppeteerBrowser.defaultBrowserContext().newPage()
const capture = createCapture({ goto: browserless.goto })

const video = await capture(page)('https://example.com', {
  duration: 5000,
  type: 'mp4',
  codec: 'avc1.4D401F',
  path: '/tmp/demo.mp4'
})

await page.close()
await browserless.destroyContext()
await browser.close()
```

`browserless` core does not inject capture extension flags automatically.
`@browserless/capture` requires:

- Loading the bundled extension using `--allowlisted-extension-id`, `--disable-extensions-except`, and `--load-extension`.
- Ensuring Chromium default arg `--disable-extensions` is ignored.
- Creating the captured page from `defaultBrowserContext()` (not an incognito context).

API shape is intentionally simple, similar to `page.screenshot()`/`page.pdf()`:

```js
const capture = createCapture({ goto })
await capture(page)(url, opts)
```

Returns a `Buffer` and writes to `opts.path` when provided.

## Options

The capture mode is selected by [entry point](#modes), not by an option.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `type` | `'webm' \| 'mp4'` | `'mp4'` | Output type selector mapped to MediaRecorder mime type. |
| `codec` | `string` | Depends on `type` | MediaRecorder codec override. Defaults: `webm -> vp9`, `mp4 -> avc1.4D401F`. |
| `path` | `string` | `undefined` | Write the captured media to disk. |
| `duration` | `number` | `5000` | Capture duration in milliseconds. |
| `fps` | `number` | `60` | Frames per second of the output. |
| `timeout` | `number` | `undefined` | `frames` mode only. Kill ffmpeg after this many milliseconds. |
| `frameTimeout` | `number` | `5000` | `frames` mode only. How long one frame can take to advance and capture. Past it, the rest of the clip keeps its last frame, or the capture rejects if there is none yet. `budget` can stop a draw earlier, with the same result. |
| `budget` | `number` | `undefined` | `frames` mode only. Time limit in milliseconds for the whole capture. See [Budget](#budget). |
| `signal` | `AbortSignal` | `undefined` | `frames` mode only. Stop stepping and reject with the signal's reason. |
| `untilLoaded` | `boolean` | `false` | `record` mode only. Keep recording past `duration` until `goto` settles, so a page that loads slower than `duration` still ends on its loaded state. The recording is then longer than `duration`. |
| `audio` | `boolean \| object` | `false` | Capture audio. When object, it is used as audio track constraints. |
| `video` | `boolean \| object` | `true` | Capture video. When object, it is used as video track constraints. |

### Budget

`budget` covers the whole `frames` capture: setting the viewport, `goto`, drawing and encoding. The capture resolves with a full-length clip, or rejects when the budget ends. A busy event loop can delay the result. Other errors can reject earlier. Anything but a positive number rejects with a `TypeError`.

When not every frame fits, it draws fewer and repeats each one until the next. Each drawn frame shows its own moment.

- **First draw:** it must also finish within `frameTimeout` (5s by default), even if the budget has more time. On a slow machine, raise `frameTimeout`. That also lets a stuck draw run longer.
- **Uneven gaps:** the gaps depend on the time left and the cost of recent draws. A page whose cost changes can repeat some frames for longer, and can leave part of the budget unused.
- **Still clips:** after the first draw, if no other is expected to fit, the clip is one still frame. A slow first draw can cause this even when a later draw would fit. It doesn't try a draw that isn't expected to fit: a cut-off draw keeps Chrome busy during encoding and can lose the clip.
- **Slower draws:** a draw that takes much longer than the recent ones is cut off at `frameTimeout`, or when the drawing time left runs out, whichever comes first, and the clip keeps its last frame to the end. Chrome can't cancel the draw. Until it ends, it can leave ffmpeg so little CPU that the clip is lost, even after most frames were drawn.
- **Planned draws:** a planned draw can be cut off too. Writing repeated frames takes time, so it can start too late.
- **Lost clips:** it plans to keep 10% to 50% of the budget for encoding, but `goto` and the first draw can use some of it. The plan is a fixed estimate from the clip's size and repeated frames, not from the encoder's speed. Detail, distinct frames, a slower `encoder` or a busy machine can need more, and then the capture rejects, even when fewer draws would have left time for a clip. A higher budget can help. A fast encoder can leave part of the budget unused.
- **After a budget rejection, close the page, but limit how long you wait for `page.close()`.** If Chrome has not yet confirmed the script that controls the clock, the script can't be removed yet, so the next page can have a frozen clock. If the budget ended while navigation was starting, `page.close()` can stay pending with the page still open. Call it again, or close its browser context (Puppeteer can't close the default one).
- **`path`:** if the budget ends while the file is being written, it can still appear after the capture rejects.
- **`signal`:** with a budget, it also stops the encoder. Above 2147483647 (about 24.8 days) there is no deadline, and `signal` works as it does without `budget`.

## Modes

Each capture mode is a separate entry point, so you pull in only what you use
(e.g. the `extension` mode doesn't load the ffmpeg-based deps):

```js
const createCapture = require('@browserless/capture') // extension (default)
const createCapture = require('@browserless/capture/screencast')
const createCapture = require('@browserless/capture/screenshot')
const createCapture = require('@browserless/capture/record')
const createCapture = require('@browserless/capture/frames')
```

All five share the same factory signature — `createCapture({ goto })(page)(url, opts)`.

| Entry point | How | Notes |
| --- | --- | --- |
| `@browserless/capture` (`/extension`) | In-browser MediaRecorder via the bundled extension (`tabCapture`). | Default. Device-pixel (retina) output. Captures `audio`. |
| `@browserless/capture/screencast` | CDP `Page.startScreencast` frames muxed into ffmpeg. | Video-only (`video: false` throws). CSS-pixel output. Requires `ffmpeg`. |
| `@browserless/capture/screenshot` | Polled `page.screenshot` frames muxed into ffmpeg. | Video-only. Captures accelerated layers (WebGL/canvas/video). Device-pixel output, bounded by screenshot latency. Requires `ffmpeg`. |
| `@browserless/capture/record` | Puppeteer `page.record()` (`Page.startScreenRecording`). | Video-only. MP4 only (`type: 'webm'` throws). CSS-pixel output. Requires Chrome M153+; no ffmpeg. |
| `@browserless/capture/frames` | [timeweb](https://github.com/tungs/timeweb) puts the page on a virtual clock; each frame advances it `1000 / fps` ms and takes a JPEG with `Page.captureScreenshot`, muxed into ffmpeg. | Video-only. Captures accelerated layers (WebGL/canvas/video). Without `budget`, every frame is a distinct frame however slow the page renders, so the capture takes as long as the frames do, not `duration`. With it, a page too slow to draw every frame in time gets fewer distinct frames. Frames are always exactly `1000 / fps` ms of virtual time apart. Starts on the loaded page (navigation is not in the clip). While `goto` is still waiting, virtual time keeps moving, at most 1/30s per step and never ahead of real time, so a timer-driven `waitForSelector` can appear (later on a slow page). The clip starts at that virtual time, so its starting point varies with how long the page takes to load. Time advances in the main frame and in every iframe that can be scripted. An iframe that fails, or does not answer within 1s, never stops the capture. A video that plays keeps playing on the clock, which seeks it for each frame, so it stays still if its server does not support range requests. `play()` answers a promise. A `pause()` before `playing`, or a new source, rejects it, and a seek gets 500ms. An error in a page timer or animation frame goes to the page's `error` event, as in a browser, and one in an animation, video or SVG only affects that element. An animation follows the scroll while scroll drives it. Dialogs are dismissed unless the caller listens to them. A page that navigates mid-capture goes on with the next page, whose clock starts at zero, up to 10 times. If the page stops rendering for `frameTimeout`, or navigates more than that, the rest of the clip keeps its last frame; with no frame yet, it rejects. Device-pixel output. H.264 is full-range bt709, like `record`, so it plays with the page's colors. Requires `ffmpeg`. |

## Exports

- `capture.extensionPath`: Absolute path to the bundled extension.
- `capture.extensionId`: Extension ID used by the package.
- `capture.MODES`: Names of the available capture modes (entry points).
- `capture.types`: Supported values for `type`.

`capture` uses `goto(...).device.viewport` as the capture viewport. When `video` is `true` or omitted, video constraints are inferred from that viewport so framing matches screenshot and PDF. Pass an object for `video` or `audio` to set those constraints yourself.

Inferred constraints include `deviceScaleFactor`, so output pixels match screenshot density.

`type` maps to a MediaRecorder mime type. `codec` is appended as `;codecs=...`. Defaults are `vp9` for `webm` and `avc1.4D401F` for `mp4`. Override per request with `opts.codec`:

```js
await capture(page)(url, { type: 'webm', codec: 'vp8' })
await capture(page)(url, { type: 'mp4', codec: 'avc1.640033' })
```

When `type` is `'mp4'`, Chromium must support MP4 MediaRecorder output. For screenshot/poster parity in headless mode, launch Chrome with matching `--screen-info`.

## License

**@browserless/capture** © [Microlink](https://microlink.io), released under the [MIT](https://github.com/microlinkhq/browserless/blob/master/LICENSE.md) License.<br>
Authored and maintained by [Microlink](https://microlink.io) with help from [contributors](https://github.com/microlinkhq/browserless/contributors).

The [logo](https://thenounproject.com/term/browser/288309/) has been designed by [xinh studio](https://xinh.studio).

> [microlink.io](https://microlink.io) · GitHub [microlinkhq](https://github.com/microlinkhq) · X [@microlinkhq](https://x.com/microlinkhq)
