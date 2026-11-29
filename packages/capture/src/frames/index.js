'use strict'

const fs = require('fs/promises')
const { performance } = require('perf_hooks')
const { setTimeout: delay } = require('timers/promises')
const debug = require('debug-logfmt')('browserless:capture')

const createCapture = require('../create-capture')
const { even, createFrameMuxer } = require('../recorder')
const { writeHeader } = require('../recorder/ebml')
const { getOutputArgs, spawnFfmpeg } = require('../recorder/ffmpeg')
const { DEFAULT, NOOP } = require('../constants')
const { TIMEWEB } = require('./timeweb')

const FRAME_TIMEOUT = 5000
const CHILD_FRAME_TIMEOUT = 1000
const MAX_NAVIGATIONS = 10
const NAVIGATED = Symbol('navigated')
const CLOCK_INTERVAL = 16
const MAX_CLOCK_STEP = 1000 / 30
const DOCUMENT_MARK = 'browserless-frames'

const frameCount = ({ duration, fps }) => Math.max(1, Math.round((duration * fps) / 1000))

const frameTime = (frame, fps) => (frame * 1000) / fps

const goToVirtualTime = (frame, ms, mark) =>
  frame.evaluate(
    ({ ms, mark }) => {
      if (mark && window.__browserlessFrames !== mark) return 'navigated'
      if (!window.timeweb) return false
      return window.timeweb.goTo(ms).then(() => true)
    },
    { ms, mark }
  )

const frameIsGone = error => {
  const message = String(error && error.message)
  return (
    message.includes('Execution context was destroyed') ||
    message.includes('Execution context is not available in detached frame') ||
    message.includes('Frame was detached') ||
    message.includes('Attempted to use detached Frame')
  )
}

const settledWithin = (work, ms) => {
  let timer
  const expired = new Promise(resolve => {
    timer = setTimeout(resolve, ms)
  })
  return Promise.race([work, expired]).finally(() => clearTimeout(timer))
}

const advanceChildFrame = (frame, ms, busyFrames) => {
  if (busyFrames.has(frame)) return
  busyFrames.add(frame)
  const step = goToVirtualTime(frame, ms)
    .catch(error => {
      if (!frameIsGone(error)) throw error
    })
    .finally(() => busyFrames.delete(frame))
  step.catch(NOOP)
  return settledWithin(step, CHILD_FRAME_TIMEOUT)
}

const advanceTime = async (page, ms, { busyFrames, mark }) => {
  const mainFrame = page.mainFrame()
  const childFrames = page.frames().filter(frame => frame !== mainFrame)
  const advanced = await goToVirtualTime(mainFrame, ms, mark)
  if (advanced === 'navigated') return false
  if (!advanced) {
    throw new Error('The frames mode needs the page loaded by `goto`, so timeweb runs first.')
  }
  await Promise.all(childFrames.map(frame => advanceChildFrame(frame, ms, busyFrames)))
  return true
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
const pumpVirtualTime = async (page, navigation, { signal, frameTimeout, busyFrames }) => {
  const ready = navigation.then(() => 'ready')
  if ((await Promise.race([ready, delay(0).then(() => 'tick')])) === 'ready') return 0

  let steppedAt
  let virtual = 0
  for (;;) {
    signal?.throwIfAborted()
    const stepDone = advanceTime(page, virtual, { busyFrames }).then(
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

const markNextDocument = async (page, signal) => {
  while (!signal.aborted) {
    try {
      return await markDocument(page.mainFrame())
    } catch (error) {
      if (!frameIsGone(error)) throw error
      await delay(CLOCK_INTERVAL)
    }
  }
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

const renderFrame = async ({ page, client, quality, timing, busyFrames, mark }, ms) => {
  const startedAt = performance.now()
  if (!(await advanceTime(page, ms, { busyFrames, mark }))) return NAVIGATED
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

const watchNavigation = client => {
  let onNavigated
  const navigated = new Promise(resolve => {
    onNavigated = ({ frame }) => {
      if (!frame.parentId) resolve(NAVIGATED)
    }
  })
  client.on('Page.frameNavigated', onNavigated)
  return { navigated, stop: () => client.off('Page.frameNavigated', onNavigated) }
}

const renderUnlessNavigated = async (context, ms) => {
  const { client, page, mark } = context
  const { navigated, stop } = watchNavigation(client)
  const render = async () => {
    const screenshot = await renderFrame(context, ms)
    return (await sameDocument(page.mainFrame(), mark)) ? screenshot : NAVIGATED
  }
  const rendered = render().catch(error => {
    if (frameIsGone(error)) return NAVIGATED
    throw error
  })
  rendered.catch(NOOP)
  return Promise.race([rendered, navigated]).finally(stop)
}

const stepFrames = async ({
  page,
  muxer,
  frames,
  fps,
  quality,
  frameTimeout,
  signal,
  origin,
  mark,
  busyFrames,
  encoderFailed
}) => {
  const timing = { advanceMs: 0, captureMs: 0, bytes: 0 }
  let clockStart = origin
  let navigations = 0

  for (let frame = 0; frame < frames; frame++) {
    let screenshot
    do {
      signal?.throwIfAborted()
      const context = { page, client: page._client(), quality, timing, mark, busyFrames }
      const render = () => renderUnlessNavigated(context, clockStart + frameTime(frame, fps))
      screenshot = await Promise.race([
        withFrameTimeout(render(), { frame, frameTimeout }),
        encoderFailed
      ])
      if (screenshot === NAVIGATED) {
        if (++navigations > MAX_NAVIGATIONS) {
          throw new Error(`The page navigated away more than ${MAX_NAVIGATIONS} times.`)
        }
        const waiting = new AbortController()
        const onAbort = signal ? () => waiting.abort(signal.reason) : undefined
        if (onAbort) {
          if (signal.aborted) onAbort()
          else signal.addEventListener('abort', onAbort)
        }
        const aborted = new Promise((_resolve, reject) => {
          waiting.signal.addEventListener('abort', () => reject(waiting.signal.reason), {
            once: true
          })
        })
        aborted.catch(NOOP)
        try {
          await Promise.race([
            withFrameTimeout(markNextDocument(page, waiting.signal), { frame, frameTimeout }),
            encoderFailed,
            aborted
          ])
        } finally {
          if (onAbort) signal.removeEventListener('abort', onAbort)
          waiting.abort()
        }
        clockStart = -frameTime(frame, fps)
      }
    } while (screenshot === NAVIGATED)
    signal?.throwIfAborted()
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
    const busyFrames = new Set()
    const origin = await pumpVirtualTime(page, navigation, { signal, frameTimeout, busyFrames })
    const mark = await markDocument(page.mainFrame())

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
        mark,
        busyFrames,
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
