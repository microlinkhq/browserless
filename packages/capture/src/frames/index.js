'use strict'

const { readFileSync } = require('fs')
const fs = require('fs/promises')
const { performance } = require('perf_hooks')
const { setTimeout: delay } = require('timers/promises')
const debug = require('debug-logfmt')('browserless:capture')

const createCapture = require('../create-capture')
const { even, createFrameMuxer } = require('../recorder')
const { writeHeader } = require('../recorder/ebml')
const { getOutputArgs, spawnFfmpeg } = require('../recorder/ffmpeg')
const { DEFAULT, NOOP } = require('../constants')

const FRAME_TIMEOUT = 5000
const CLOCK_INTERVAL = 16
const MAX_CLOCK_STEP = 1000 / 30
const DOCUMENT_MARK = 'browserless-frames'

const TIMEWEB = readFileSync(require.resolve('timeweb/dist/timeweb.js'), 'utf8')

const frameCount = ({ duration, fps }) => Math.max(1, Math.round((duration * fps) / 1000))

const frameTime = (frame, fps) => (frame * 1000) / fps

const goToVirtualTime = (frame, ms) =>
  frame.evaluate(ms => {
    if (!window.timeweb) return false
    return window.timeweb.goTo(ms).then(() => true)
  }, ms)

const frameIsGone = error => {
  const message = String(error && error.message)
  return (
    message.includes('Execution context was destroyed') || message.includes('Frame was detached')
  )
}

const advanceTime = async (page, ms) => {
  const mainFrame = page.mainFrame()
  const childFrames = page.frames().filter(frame => frame !== mainFrame)
  const [hasTimeweb] = await Promise.all([
    goToVirtualTime(mainFrame, ms),
    ...childFrames.map(frame =>
      goToVirtualTime(frame, ms).catch(error => {
        if (!frameIsGone(error)) throw error
      })
    )
  ])
  if (!hasTimeweb) {
    throw new Error('The frames mode needs the page loaded by `goto`, so timeweb runs first.')
  }
}

const clockNotReady = error =>
  frameIsGone(error) || String(error && error.message).includes('timeweb runs first')

const settleStep = (stepDone, signal, frameTimeout) => {
  const timer = new AbortController()
  const expired = delay(frameTimeout, undefined, { signal: timer.signal }).then(() => {
    throw new Error(`The clock did not advance within ${frameTimeout}ms.`)
  })
  let onAbort
  const aborted = new Promise((_resolve, reject) => {
    if (!signal) return
    if (signal.aborted) {
      reject(signal.reason)
      return
    }
    onAbort = () => reject(signal.reason)
    signal.addEventListener('abort', onAbort, { once: true })
  })
  aborted.catch(NOOP)
  expired.catch(NOOP)
  return Promise.race([stepDone, aborted, expired]).finally(() => {
    timer.abort()
    if (onAbort) signal.removeEventListener('abort', onAbort)
  })
}

const readyOrNextTick = ready => {
  const timer = new AbortController()
  const tick = delay(CLOCK_INTERVAL, 'tick', { signal: timer.signal })
  return Promise.race([ready, tick]).finally(() => timer.abort())
}

// Goto can wait on a selector the page reveals from a timer timeweb freezes, so
// the clock moves until navigation settles, and the clip starts there. It never
// outruns real time, and a slow step is not caught up: when timers cost more
// than they advance, catching up makes every step longer than the last.
const pumpVirtualTime = async (page, navigation, signal, frameTimeout) => {
  const ready = navigation.then(() => 'ready')
  if ((await Promise.race([ready, delay(0).then(() => 'tick')])) === 'ready') return 0

  let steppedAt
  let virtual = 0
  for (;;) {
    signal?.throwIfAborted()
    const stepDone = advanceTime(page, virtual).then(
      () => 'step',
      error => {
        if (!clockNotReady(error)) throw error
        return 'pending'
      }
    )
    stepDone.catch(NOOP)
    const winner = await Promise.race([ready, stepDone])
    if (winner === 'ready') {
      await settleStep(stepDone, signal, frameTimeout)
      return virtual
    }
    if (winner === 'pending') steppedAt = undefined
    else steppedAt ??= performance.now()
    if ((await readyOrNextTick(ready)) === 'ready') return virtual
    if (steppedAt !== undefined) {
      const now = performance.now()
      virtual += Math.min(now - steppedAt, MAX_CLOCK_STEP)
      steppedAt = now
    }
  }
}

const markDocument = async frame => {
  await frame.evaluate(mark => {
    window.__browserlessFrames = mark
  }, DOCUMENT_MARK)
  return DOCUMENT_MARK
}

const sameDocument = (frame, mark) =>
  frame.evaluate(expected => window.__browserlessFrames === expected.mark, { mark })

const withFrameTimeout = (work, { frame, frameTimeout }) => {
  let timer
  const expired = new Promise((resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error(`Frame ${frame} did not render within ${frameTimeout}ms.`)),
      frameTimeout
    )
  })
  return Promise.race([work, expired]).finally(() => clearTimeout(timer))
}

const captureScreenshot = async (client, quality) => {
  const { data } = await client.send('Page.captureScreenshot', {
    format: 'jpeg',
    quality,
    optimizeForSpeed: true
  })
  return Buffer.from(data, 'base64')
}

const renderFrame = async ({ page, client, quality, timing }, ms) => {
  const startedAt = performance.now()
  await advanceTime(page, ms)
  const advancedAt = performance.now()
  const screenshot = await captureScreenshot(client, quality)
  timing.advanceMs += advancedAt - startedAt
  timing.captureMs += performance.now() - advancedAt
  timing.bytes += screenshot.length
  return screenshot
}

const getScreenshotSize = ({ width, height, deviceScaleFactor }) => {
  const scale = deviceScaleFactor > 0 ? deviceScaleFactor : 1
  return { width: even(width * scale), height: even(height * scale) }
}

const averagePerFrame = (timing, frames) => ({
  advanceMs: Math.round(timing.advanceMs / frames),
  captureMs: Math.round(timing.captureMs / frames),
  frameKb: Math.round(timing.bytes / frames / 1024)
})

const stepFrames = async ({
  page,
  muxer,
  frames,
  fps,
  quality,
  frameTimeout,
  signal,
  origin,
  assertSameDocument,
  encoderFailed
}) => {
  const client = page._client()
  const timing = { advanceMs: 0, captureMs: 0, bytes: 0 }
  for (let frame = 0; frame < frames; frame++) {
    signal?.throwIfAborted()
    const screenshot = await Promise.race([
      withFrameTimeout(
        renderFrame({ page, client, quality, timing }, origin + frameTime(frame, fps)),
        { frame, frameTimeout }
      ),
      encoderFailed
    ])
    signal?.throwIfAborted()
    await assertSameDocument()
    await muxer.writeFrame(screenshot, frame)
  }
  signal?.throwIfAborted()
  return averagePerFrame(timing, frames)
}

const runFrames = async (page, opts, viewport, { onStarted } = {}) => {
  if (opts.video === false) {
    throw new TypeError('The frames mode captures video; `video` cannot be disabled.')
  }

  const {
    path: outputPath,
    duration = DEFAULT.duration,
    fps = DEFAULT.fps,
    type = DEFAULT.type,
    encoder,
    quality = 90,
    ffmpegPath,
    timeout,
    frameTimeout = FRAME_TIMEOUT,
    signal
  } = opts

  const { identifier } = await page.evaluateOnNewDocument(TIMEWEB)
  try {
    const navigation = Promise.resolve(onStarted?.())
    const origin = await pumpVirtualTime(page, navigation, signal, frameTimeout)
    const mark = await markDocument(page.mainFrame())
    const assertSameDocument = async () => {
      if (await sameDocument(page.mainFrame(), mark)) return
      throw new Error('The page navigated away mid-capture.')
    }

    const { width, height } = getScreenshotSize(viewport)
    const { stdin, output } = spawnFfmpeg({
      ffmpegPath,
      args: getOutputArgs({ type, width, height, fps, encoder, pageColors: true }),
      timeout
    })
    const encoderFailed = new Promise((_resolve, reject) => {
      output.catch(reject)
    })
    encoderFailed.catch(NOOP)
    const muxer = createFrameMuxer({ stdin, fps, durationMs: duration })
    stdin.write(writeHeader(width, height))

    const frames = frameCount({ duration, fps })
    const startedAt = Date.now()
    let perFrame
    try {
      perFrame = await stepFrames({
        page,
        muxer,
        frames,
        fps,
        quality,
        frameTimeout,
        signal,
        origin,
        assertSameDocument,
        encoderFailed
      })
    } catch (error) {
      stdin.end()
      await output.catch(NOOP)
      throw error
    }
    stdin.end()
    const buffer = await output
    debug('frames', { frames, frameMs: Math.round((Date.now() - startedAt) / frames), ...perFrame })

    if (outputPath) {
      await fs.writeFile(outputPath, buffer)
      debug('frames.writeFile', { outputPath, bytes: buffer.length })
    }

    return buffer
  } finally {
    await page.removeScriptToEvaluateOnNewDocument(identifier).catch(NOOP)
  }
}

module.exports = createCapture(runFrames, 'frames')
module.exports.frameCount = frameCount
