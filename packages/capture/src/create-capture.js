'use strict'

const fs = require('fs/promises')
const debug = require('debug-logfmt')('browserless:capture')
const createGoto = require('@browserless/goto')

// Resolve the device viewport and apply it before recording starts. The
// viewport is derived from the `device`/`viewport` opts (known ahead of
// navigation), so the recorder can be sized and started before `goto` runs.
// Applying it up front matters for tab capture: `getUserMedia` pins exact
// width/height from the target device, so the page must already match it —
// otherwise a custom `device` overconstrains against the browser's default
// viewport and fails before navigation begins.
const prepareViewport = async (goto, page, opts) => {
  const { viewport } = goto.getDevice({
    device: opts.device ?? goto.defaultDevice,
    viewport: opts.viewport
  })
  if (!viewport) return page.viewport()
  await page.setViewport(viewport)
  return viewport
}

const assertVideoEnabled = (mode, opts) => {
  if (opts.video === false) {
    throw new TypeError(`The ${mode} mode captures video; \`video\` cannot be disabled.`)
  }
}

const writeOutput = async (mode, outputPath, buffer) => {
  await fs.writeFile(outputPath, buffer)
  debug('writeFile', { mode, outputPath, bytes: buffer.length })
}

module.exports =
  ({ mode, run, videoOnly, emptyBufferMessage }) =>
    ({ goto, ...gotoOpts } = {}) => {
      goto = goto || createGoto(gotoOpts)
      return function capture (page) {
        return async (url, opts = {}) => {
          if (videoOnly) assertVideoEnabled(mode, opts)
          const duration = debug.duration({ url })
          const viewport = await prepareViewport(goto, page, opts)
          const buffer = await run(page, opts, viewport, {
            onStarted: () => goto(page, { ...opts, url, animations: true })
          })
          if (emptyBufferMessage && buffer.length === 0) throw new Error(emptyBufferMessage)
          if (opts.path) await writeOutput(mode, opts.path, buffer)
          duration.info({ mode })
          return buffer
        }
      }
    }
