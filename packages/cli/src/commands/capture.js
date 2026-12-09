'use strict'

const { defaultArgs } = require('browserless').driver
const capture = require('@browserless/capture')
const prettyBytes = require('pretty-bytes')

const DEFAULT_MODE = 'extension'

const assertMode = mode => {
  if (!capture.MODES.includes(mode)) {
    throw new TypeError(
      `Unknown capture mode "${mode}". Expected one of: ${capture.MODES.join(', ')}.`
    )
  }
}

const launchOptions = ({ headless, mode = DEFAULT_MODE }) => {
  assertMode(mode)
  if (mode !== 'extension') return {}
  return {
    headless: headless === false ? false : 'new',
    args: [
      ...defaultArgs,
      `--allowlisted-extension-id=${capture.extensionId}`,
      `--disable-extensions-except=${capture.extensionPath}`,
      `--load-extension=${capture.extensionPath}`
    ],
    ignoreDefaultArgs: ['--disable-extensions']
  }
}

module.exports = async ({ url, browserless, opts }) => {
  const { path: outputPath, mode = DEFAULT_MODE, ...captureOpts } = opts
  assertMode(mode)

  const type = captureOpts.type && String(captureOpts.type).toLowerCase()
  const suggestedType = capture.TYPES.includes(type) ? type : capture.DEFAULT.type

  const browser = await browserless.browser()
  const page = await browser.defaultBrowserContext().newPage()
  const createCapture = require(`@browserless/capture/${mode}`)
  const capturer = createCapture({ goto: browserless.goto })
  let video
  try {
    video = await capturer(page)(url, {
      ...captureOpts,
      path: outputPath
    })
  } finally {
    if (!page.isClosed()) await page.close()
  }

  const preview = outputPath
    ? `saved at ${process.cwd()}/${outputPath}`
    : `captured ${prettyBytes(video.length)} (use --path=./capture.${suggestedType} to persist)`

  return [video, preview]
}

module.exports.launchOptions = launchOptions
