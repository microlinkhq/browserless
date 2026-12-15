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
| `codec` | `string` | Depends on `type` | MediaRecorder codec override. Defaults: `webm -> vp9`, `mp4 -> avc1.640028`. Extension mode only. |
| `path` | `string` | `undefined` | Write the captured media to disk. |
| `duration` | `number` | `5000` | Capture duration in milliseconds. |
| `fps` | `number` | `60` | Frames per second of the output. |
| `timeout` | `number` | `undefined` | Navigation timeout, passed to `goto`. It never stops ffmpeg: the ffmpeg modes kill it 1s after the capture fails or is aborted if it has not exited by then, and otherwise after `duration × 2 + 10s` (`screencast`, `screenshot`) or `(frames + 20) × max(frameTimeout, 5000) + 10s` (`frames`, where `frames` is `duration × fps / 1000`, rounded, and at least 1). |
| `encoder` | `string` | `'h264-veryfast'` for `mp4`, `'vp8'` for `webm` | ffmpeg modes only. One of `capture.ENCODERS`. An unknown encoder, or one that cannot mux into `type`, falls back to the default for `type`. |
| `quality` | `number` | `90` | ffmpeg modes only. JPEG quality of each frame fed to ffmpeg. |
| `ffmpegPath` | `string` | `process.env.FFMPEG_PATH \|\| 'ffmpeg'` | ffmpeg modes only. Path to the `ffmpeg` binary. |
| `videoBitsPerSecond` | `number` | Scales with the viewport and `fps`, between 2 and 12 Mbps | Extension mode only. MediaRecorder bitrate. |
| `frameTimeout` | `number` | `5000` | `frames` mode only. How long one frame can take to advance and capture. Past it, the rest of the clip keeps its last frame, or the capture rejects if there is none yet. |
| `signal` | `AbortSignal` | `undefined` | `frames` mode only. Stop stepping and reject with the signal's reason. |
| `untilLoaded` | `boolean` | `false` | `record` mode only. Keep recording past `duration` until `goto` settles, so a page that loads slower than `duration` still ends on its loaded state. The recording is then longer than `duration`. |
| `audio` | `boolean \| object` | `false` | Capture audio. When object, it is used as audio track constraints. |
| `video` | `boolean \| object` | `true` | Capture video. When object, it is used as video track constraints. |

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
| `@browserless/capture/screenshot` | Polled CDP `Page.captureScreenshot` frames muxed into ffmpeg. | Video-only. Captures accelerated layers (WebGL/canvas/video). Device-pixel output, bounded by screenshot latency. A frame lost to a navigation is skipped, and so is one that takes longer than 1s or four frame intervals, whichever is longer; the clip holds the last frame meanwhile. Any other screenshot error rejects. Requires `ffmpeg`. |
| `@browserless/capture/record` | Puppeteer `page.record()` (`Page.startScreenRecording`). | Video-only. MP4 only (`type: 'webm'` throws). CSS-pixel output. Requires Chrome M153+; no ffmpeg. |
| `@browserless/capture/frames` | [timeweb](https://github.com/tungs/timeweb) puts the page on a virtual clock; each frame advances it `1000 / fps` ms and takes a JPEG with `Page.captureScreenshot`, muxed into ffmpeg. | Video-only. Captures accelerated layers (WebGL/canvas/video). Every frame is a distinct frame however slow the page renders, so the capture takes as long as the frames do, not `duration`. Frames are always exactly `1000 / fps` ms of virtual time apart. Starts on the loaded page (navigation is not in the clip). While `goto` is still waiting, virtual time keeps moving, at most 1/30s per step and never ahead of real time, so a timer-driven `waitForSelector` can appear (later on a slow page). The clip starts at that virtual time, so its starting point varies with how long the page takes to load. Time advances in the main frame and in every iframe that can be scripted. An iframe that fails, or does not answer within 1s, never stops the capture. A video that plays keeps playing on the clock, which seeks it for each frame, so it stays still if its server does not support range requests. `play()` answers a promise. A `pause()` before `playing`, or a new source, rejects it, and a seek gets 500ms. An error in a page timer or animation frame goes to the page's `error` event, as in a browser, and one in an animation, video or SVG only affects that element. An animation follows the scroll while scroll drives it. Dialogs are dismissed unless the caller listens to them. A page that navigates mid-capture goes on with the next page, whose clock starts at zero, up to 10 times. If the page stops rendering for `frameTimeout`, or navigates more than that, the rest of the clip keeps its last frame; with no frame yet, it rejects. Device-pixel output. H.264 is full-range bt709, like `record`, so it plays with the page's colors. Requires `ffmpeg`. |

## Exports

- `capture.extensionPath`: Absolute path to the bundled extension.
- `capture.extensionId`: Extension ID used by the package. It is derived from the `key` in the extension manifest.
- `capture.MODES`: Names of the available capture modes (entry points).
- `capture.TYPES`: Supported values for `type`.
- `capture.ENCODERS`: Names accepted by the `encoder` option.
- `capture.DEFAULT`: Default `duration`, `type` and `fps`.
- `capture.DEFAULT_CODEC_BY_TYPE`: Default MediaRecorder codec for each `type`.

`capture` uses `goto(...).device.viewport` as the capture viewport. When `video` is `true` or omitted, video constraints are inferred from that viewport so framing matches screenshot and PDF. Pass an object for `video` or `audio` to set those constraints yourself.

Inferred constraints include `deviceScaleFactor`, so output pixels match screenshot density.

`type` maps to a MediaRecorder mime type. `codec` is appended as `;codecs=...`. Defaults are `vp9` for `webm` and `avc1.640028` for `mp4`. Override per request with `opts.codec`:

```js
await capture(page)(url, { type: 'webm', codec: 'vp8' })
await capture(page)(url, { type: 'mp4', codec: 'avc1.640033' })
```

When `type` is `'mp4'`, Chromium must support MP4 MediaRecorder output. For screenshot/poster parity in headless mode, launch Chrome with matching `--screen-info`.

## Development

`timeweb` is pinned to an exact version in `@browserless/goto`, which patches its source in `packages/goto/src/timeweb.js` for the `frames` mode here and for the clock of `@browserless/brand`, which patches it further in `packages/brand/src/clock.js`. Reading `timeweb` from `@browserless/goto` throws when a patch no longer matches exactly once, and so does requiring `@browserless/brand`. Upgrade `timeweb` together with both files.

## License

**@browserless/capture** © [Microlink](https://microlink.io), released under the [MIT](https://github.com/microlinkhq/browserless/blob/master/LICENSE.md) License.<br>
Authored and maintained by [Microlink](https://microlink.io) with help from [contributors](https://github.com/microlinkhq/browserless/contributors).

The [logo](https://thenounproject.com/term/browser/288309/) has been designed by [xinh studio](https://xinh.studio).

> [microlink.io](https://microlink.io) · GitHub [microlinkhq](https://github.com/microlinkhq) · X [@microlinkhq](https://x.com/microlinkhq)
