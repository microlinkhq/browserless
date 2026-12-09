'use strict'

const { defaultArgs } = require('browserless').driver
const capture = require('@browserless/capture')
const prettyBytes = require('pretty-bytes')

const DEFAULT_MODE = 'extension'

const resolveMode = (mode = DEFAULT_MODE) => {
  if (!capture.MODES.includes(mode)) {
    throw new TypeError(
      `Unknown capture mode "${mode}". Expected one of: ${capture.MODES.join(', ')}.`
    )
  }
  return mode
}

const launchOptions = ({ headless, mode: requestedMode }) => {
  const mode = resolveMode(requestedMode)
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

const suggestedType = type => {
  const normalized = capture.normalizeType(type)
  return capture.TYPES.includes(normalized) ? normalized : capture.DEFAULT.type
}

module.exports = async ({ url, browserless, opts }) => {
  const { path: outputPath, mode: requestedMode, ...captureOpts } = opts
  const mode = resolveMode(requestedMode)
  const suggestion = suggestedType(captureOpts.type)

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
    : `captured ${prettyBytes(video.length)} (use --path=./capture.${suggestion} to persist)`

  return [video, preview]
}

module.exports.launchOptions = launchOptions
module.exports.suggestedType = suggestedType
