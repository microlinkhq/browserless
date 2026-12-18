'use strict'

const { EventEmitter, getEventListeners } = require('events')
const fs = require('fs/promises')
const path = require('path')
const os = require('os')
const { getBrowserContext, runServer } = require('@browserless/test')
const { default: test } = require('ava')

const createFramesCapture = require('../src/frames')
const { createFrameMuxer } = require('../src/recorder')
const { EMPTY_VIDEO_MESSAGE, ENCODE_FLUSH_MS, MAX_TIMER_MS } = require('../src/constants')
const { writeHeader, writeClusterHeader } = require('../src/recorder/ebml')
const { speedUpTimersLongerThan } = require('./helpers/capture')

const VIEWPORT = { width: 640, height: 400, deviceScaleFactor: 1 }

const pendingTimeouts = () =>
  process.getActiveResourcesInfo().filter(name => name === 'Timeout').length

const rejectIfRunning = (work, ms) => {
  let watchdog
  const expired = new Promise((_resolve, reject) => {
    watchdog = setTimeout(() => reject(new Error('still running')), ms)
  })
  return Promise.race([work, expired]).finally(() => clearTimeout(watchdog))
}

const writeEncoder = async (name, script) => {
  const encoderPath = path.join(path.dirname(test.ffmpegPath), name)
  await fs.writeFile(encoderPath, `#!/bin/sh\n${script}\n`, { mode: 0o755 })
  return encoderPath
}

const writeHangingEncoder = name => writeEncoder(name, 'exec sleep 30')

const createGoto = (onCall, fallback = VIEWPORT) => {
  const goto = async (page, opts) => {
    await onCall?.(page, opts)
    return { device: { viewport: opts.viewport || fallback } }
  }
  goto.getDevice = ({ viewport } = {}) => ({ viewport: viewport || fallback })
  return goto
}

const createPage = ({
  hasTimeweb = true,
  timewebAt,
  onFrame,
  onDocumentCheck,
  childFrames = [],
  renders = () => true,
  removeFails = false,
  goToError = null
} = {}) => {
  const events = []
  const virtualTimes = []
  const clockMoves = []
  let screenshots = 0
  let mark
  const mainFrame = {
    evaluate: async (fn, arg) => {
      if (typeof arg === 'string') {
        const previous = global.window
        global.window = {}
        try {
          await fn(arg)
          mark = global.window.__browserlessFrames
          return mark
        } finally {
          if (previous === undefined) delete global.window
          else global.window = previous
        }
      }
      if (arg && typeof arg === 'object' && !('ms' in arg)) {
        const previous = global.window
        global.window = { __browserlessFrames: mark }
        try {
          await onDocumentCheck?.(arg)
          return await fn(arg)
        } finally {
          if (previous === undefined) delete global.window
          else global.window = previous
        }
      }
      const ms = typeof arg === 'object' ? arg.ms : arg
      virtualTimes.push(ms)
      await onFrame?.(virtualTimes.length - 1)
      const previous = global.window
      const armed = timewebAt === undefined || virtualTimes.length >= timewebAt
      global.window =
        hasTimeweb && armed
          ? {
              __browserlessFrames: mark,
              timeweb: {
                goTo: ms => {
                  clockMoves.push({ ms, isMarked: mark !== undefined })
                  return goToError ? Promise.reject(goToError) : Promise.resolve()
                }
              }
            }
          : { __browserlessFrames: mark }
      try {
        return await fn(arg)
      } finally {
        if (previous === undefined) delete global.window
        else global.window = previous
      }
    }
  }
  const client = {
    on: () => {},
    off: () => {},
    send: async (method, params) => {
      events.push([method, params])
      const verdict = renders(screenshots)
      if (verdict && typeof verdict.then === 'function') return verdict
      if (!verdict) return new Promise(() => {})
      return { data: Buffer.from(`frame-${screenshots++}`).toString('base64') }
    },
    detach: async () => {
      events.push(['detach'])
    }
  }
  const page = {
    events,
    virtualTimes,
    clockMoves,
    setViewport: async viewport => events.push(['setViewport', viewport]),
    viewport: () => VIEWPORT,
    evaluateOnNewDocument: async source => {
      events.push(['inject', source.includes('timeweb')])
      return { identifier: 'timeweb-script' }
    },
    removeScriptToEvaluateOnNewDocument: async identifier => {
      events.push(['remove', identifier])
      if (removeFails) throw new Error('remove failed')
    },
    mainFrame: () => mainFrame,
    frames: () => [mainFrame, ...childFrames],
    _client: () => client,
    on: () => {},
    off: () => {},
    dropDocument: () => {
      mark = undefined
    }
  }
  return page
}

const createChildFrame = ({ fails = false, error } = {}) => {
  const virtualTimes = []
  return {
    virtualTimes,
    get advances () {
      return virtualTimes.length
    },
    evaluate: async (fn, arg) => {
      if (fails) throw error || new Error('Execution context was destroyed')
      virtualTimes.push(arg && typeof arg === 'object' ? arg.ms : arg)
      return true
    }
  }
}

const expectedStream = ({ frames, fps }) =>
  Buffer.concat([
    writeHeader(VIEWPORT.width, VIEWPORT.height),
    ...Array.from({ length: frames }, (_, frame) => {
      const payload = Buffer.from(`frame-${frame}`)
      return Buffer.concat([
        writeClusterHeader(Math.round((frame * 1000) / fps), payload.length),
        payload
      ])
    })
  ])

const startsWithHeader = (buffer, width, height) => {
  const header = writeHeader(width, height)
  return buffer.subarray(0, header.length).equals(header)
}

test.before(async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'capture-frames-'))
  const ffmpegPath = path.join(dir, 'ffmpeg')
  const argsFile = path.join(dir, 'args')
  const stdinFile = path.join(dir, 'stdin')
  await fs.writeFile(
    ffmpegPath,
    `#!/bin/sh\nprintf '%s\\n' "$@" > '${argsFile}'\nexec tee '${stdinFile}'\n`,
    { mode: 0o755 }
  )
  test.ffmpegPath = ffmpegPath
  test.argsFile = argsFile
  test.stdinFile = stdinFile
})

test('steps virtual time one frame at a time and muxes every frame on its slot', async t => {
  const page = createPage()
  const capture = createFramesCapture({ goto: createGoto() })
  const result = await capture(page)('https://example.com', {
    duration: 100,
    fps: 30,
    ffmpegPath: test.ffmpegPath
  })
  t.deepEqual(page.virtualTimes, [0, 1000 / 30, 2000 / 30])
  t.deepEqual(result, expectedStream({ frames: 3, fps: 30 }))
})

test('injects timeweb before navigation and removes it after the capture', async t => {
  const page = createPage()
  const capture = createFramesCapture({
    goto: createGoto(page => page.events.push(['goto']))
  })
  await capture(page)('https://example.com', { duration: 40, fps: 50, ffmpegPath: test.ffmpegPath })
  const names = page.events.map(([name]) => name)
  t.deepEqual(names.slice(0, 3), ['setViewport', 'inject', 'goto'])
  t.is(names.at(-1), 'remove')
  t.deepEqual(page.events[1], ['inject', true])
})

test('takes each frame as a fast jpeg at the given quality', async t => {
  const page = createPage()
  const capture = createFramesCapture({ goto: createGoto() })
  await capture(page)('https://example.com', {
    duration: 20,
    fps: 50,
    quality: 70,
    ffmpegPath: test.ffmpegPath
  })
  t.deepEqual(
    page.events.find(([name]) => name === 'Page.captureScreenshot'),
    ['Page.captureScreenshot', { format: 'jpeg', quality: 70, optimizeForSpeed: true }]
  )
})

test('a frame rate that does not divide a second keeps every frame on its own slot', async t => {
  const page = createPage()
  const capture = createFramesCapture({ goto: createGoto() })
  const result = await capture(page)('https://example.com', {
    duration: 1000,
    fps: 49,
    ffmpegPath: test.ffmpegPath
  })
  t.is(page.virtualTimes.length, 49)
  t.deepEqual(result, expectedStream({ frames: 49, fps: 49 }))
})

for (const [duration, fps, frames] of [
  [50, 30, 2],
  [1, 30, 1]
]) {
  test(`a ${duration}ms capture at ${fps}fps takes ${frames} ${
    frames === 1 ? 'frame' : 'frames'
  }`, async t => {
    const page = createPage()
    const capture = createFramesCapture({ goto: createGoto() })
    const result = await capture(page)('https://example.com', {
      duration,
      fps,
      ffmpegPath: test.ffmpegPath
    })
    t.is(page.virtualTimes.length, frames)
    t.deepEqual(result, expectedStream({ frames, fps }))
  })
}

test('rejects when the page has no timeweb, and still removes the script', async t => {
  const page = createPage({ hasTimeweb: false })
  const capture = createFramesCapture({ goto: createGoto() })
  await t.throwsAsync(
    () =>
      capture(page)('https://example.com', { duration: 100, fps: 30, ffmpegPath: test.ffmpegPath }),
    { message: /needs the page loaded by `goto`/ }
  )
  t.deepEqual(page.events.at(-1), ['remove', 'timeweb-script'])
})

test('an aborted signal stops stepping and rejects with its reason', async t => {
  const controller = new AbortController()
  const reason = new Error('over budget')
  const page = createPage({ onFrame: frame => frame === 2 && controller.abort(reason) })
  const capture = createFramesCapture({ goto: createGoto() })
  const error = await t.throwsAsync(() =>
    capture(page)('https://example.com', {
      duration: 1000,
      fps: 30,
      signal: controller.signal,
      ffmpegPath: test.ffmpegPath
    })
  )
  t.is(error, reason)
  t.is(page.virtualTimes.length, 3)
  t.deepEqual(page.events.at(-1), ['remove', 'timeweb-script'])
})

test('a navigation failure rejects before any frame', async t => {
  const page = createPage()
  const capture = createFramesCapture({
    goto: createGoto(() => {
      throw new Error('navigation failed')
    })
  })
  await t.throwsAsync(
    () => capture(page)('https://example.com', { duration: 100, ffmpegPath: test.ffmpegPath }),
    { message: 'navigation failed' }
  )
  t.deepEqual(page.virtualTimes, [])
  t.deepEqual(page.events.at(-1), ['remove', 'timeweb-script'])
})

test('advances every frame of the page to the same virtual time', async t => {
  const child = createChildFrame()
  const page = createPage({ childFrames: [child] })
  const capture = createFramesCapture({ goto: createGoto() })
  await capture(page)('https://example.com', {
    duration: 100,
    fps: 30,
    ffmpegPath: test.ffmpegPath
  })
  t.deepEqual(child.virtualTimes, [0, 1000 / 30, 2000 / 30])
})

test('a child frame that goes away does not fail the capture', async t => {
  const page = createPage({ childFrames: [createChildFrame({ fails: true })] })
  const capture = createFramesCapture({ goto: createGoto() })
  const result = await capture(page)('https://example.com', {
    duration: 100,
    fps: 30,
    ffmpegPath: test.ffmpegPath
  })
  t.deepEqual(result, expectedStream({ frames: 3, fps: 30 }))
})

test('a frame that never renders rejects after `frameTimeout`', async t => {
  const page = createPage({ renders: () => false })
  const capture = createFramesCapture({ goto: createGoto() })
  await t.throwsAsync(
    () =>
      capture(page)('https://example.com', {
        duration: 100,
        fps: 30,
        frameTimeout: 50,
        ffmpegPath: test.ffmpegPath
      }),
    { message: 'Frame 0 did not render within 50ms.' }
  )
  t.deepEqual(page.events.at(-1), ['remove', 'timeweb-script'])
  t.false(page.events.some(([name]) => name === 'detach'))
})

test('rejects when `video` is disabled', async t => {
  const capture = createFramesCapture({ goto: createGoto() })
  await t.throwsAsync(() => capture(createPage())('https://example.com', { video: false }), {
    instanceOf: TypeError,
    message: /video.*cannot be disabled/
  })
})

test('writes `path` and returns the same buffer', async t => {
  const output = path.join(os.tmpdir(), `capture-frames-${process.pid}.mkv`)
  const capture = createFramesCapture({ goto: createGoto() })
  const result = await capture(createPage())('https://example.com', {
    duration: 40,
    fps: 50,
    path: output,
    ffmpegPath: test.ffmpegPath
  })
  t.deepEqual(await fs.readFile(output), result)
  await fs.rm(output)
})

test('`video: true` captures the same way as leaving video on', async t => {
  const page = createPage()
  const capture = createFramesCapture({ goto: createGoto() })
  const result = await capture(page)('https://example.com', {
    video: true,
    duration: 100,
    fps: 30,
    ffmpegPath: test.ffmpegPath
  })
  t.deepEqual(result, expectedStream({ frames: 3, fps: 30 }))
})

test('an already aborted signal does not leave an encoder failure unhandled', async t => {
  const fail = await writeEncoder('fail-now', 'exit 1')
  const controller = new AbortController()
  const reason = new Error('over budget')
  controller.abort(reason)
  const unhandled = []
  const onUnhandled = error => unhandled.push(error)
  process.on('unhandledRejection', onUnhandled)
  try {
    const page = createPage()
    const capture = createFramesCapture({ goto: createGoto() })
    const error = await t.throwsAsync(() =>
      capture(page)('https://example.com', {
        duration: 100,
        fps: 30,
        signal: controller.signal,
        ffmpegPath: fail
      })
    )
    await new Promise(resolve => setImmediate(resolve))
    t.is(error, reason)
    t.deepEqual(unhandled, [])
  } finally {
    process.off('unhandledRejection', onUnhandled)
  }
})

test('an already aborted signal rejects before any frame', async t => {
  const controller = new AbortController()
  const reason = new Error('over budget')
  controller.abort(reason)
  const page = createPage()
  const capture = createFramesCapture({ goto: createGoto() })
  const error = await t.throwsAsync(() =>
    capture(page)('https://example.com', {
      duration: 1000,
      fps: 30,
      signal: controller.signal,
      ffmpegPath: test.ffmpegPath
    })
  )
  t.is(error, reason)
  t.deepEqual(page.virtualTimes, [])
  t.deepEqual(page.events.at(-1), ['remove', 'timeweb-script'])
})

test('uses the default duration, frame rate, jpeg quality, and mp4 encoder', async t => {
  const page = createPage()
  const capture = createFramesCapture({ goto: createGoto() })
  const timers = pendingTimeouts()
  await capture(page)('https://example.com', { ffmpegPath: test.ffmpegPath })
  t.is(page.virtualTimes.length, 300)
  t.is(page.virtualTimes[1], 1000 / 60)
  t.deepEqual(
    page.events.find(([name]) => name === 'Page.captureScreenshot'),
    ['Page.captureScreenshot', { format: 'jpeg', quality: 90, optimizeForSpeed: true }]
  )
  const args = await fs.readFile(test.argsFile, 'utf8')
  t.true(args.includes('libx264'))
  t.true(args.includes('out_color_matrix=bt709:out_range=pc'))
  t.true(pendingTimeouts() <= timers)
})

test('a frame that never renders rejects after the default frame timeout', async t => {
  const page = createPage({ renders: () => false })
  const capture = createFramesCapture({ goto: createGoto() })
  await t.throwsAsync(
    () =>
      capture(page)('https://example.com', {
        duration: 100,
        fps: 30,
        ffmpegPath: test.ffmpegPath
      }),
    { message: 'Frame 0 did not render within 5000ms.' }
  )
})

test('a virtual-time seek that fails rejects the capture', async t => {
  const reason = new Error('seek failed')
  const page = createPage({ goToError: reason })
  const capture = createFramesCapture({ goto: createGoto() })
  const error = await t.throwsAsync(() =>
    capture(page)('https://example.com', { duration: 100, fps: 30, ffmpegPath: test.ffmpegPath })
  )
  t.is(error, reason)
  t.deepEqual(page.events.at(-1), ['remove', 'timeweb-script'])
})

test('a main frame that goes away rejects and still removes the script', async t => {
  const page = createPage()
  const gone = {
    evaluate: async () => {
      throw new Error('Execution context was destroyed')
    }
  }
  page.mainFrame = () => gone
  const capture = createFramesCapture({ goto: createGoto() })
  await t.throwsAsync(
    () =>
      capture(page)('https://example.com', {
        duration: 100,
        fps: 30,
        frameTimeout: 100,
        ffmpegPath: test.ffmpegPath
      }),
    { message: 'Frame 0 did not render within 100ms.' }
  )
  t.deepEqual(page.events.at(-1), ['remove', 'timeweb-script'])
})

test('removing the injected script can fail without losing the video', async t => {
  const page = createPage({ removeFails: true })
  const capture = createFramesCapture({ goto: createGoto() })
  const result = await capture(page)('https://example.com', {
    duration: 40,
    fps: 50,
    ffmpegPath: test.ffmpegPath
  })
  t.deepEqual(result, expectedStream({ frames: 2, fps: 50 }))
})

test('a capture failure is not replaced when ffmpeg exits with an error', async t => {
  const fail = await writeEncoder('fail', 'cat >/dev/null\nexit 1')
  const page = createPage({ hasTimeweb: false })
  const capture = createFramesCapture({ goto: createGoto() })
  await t.throwsAsync(
    () => capture(page)('https://example.com', { duration: 100, fps: 30, ffmpegPath: fail }),
    { message: /needs the page loaded by `goto`/ }
  )
})

test('a screenshot that fails after the frame timeout does not reject twice', async t => {
  const page = createPage({
    renders: () =>
      new Promise((_resolve, reject) => setTimeout(() => reject(new Error('late')), 80))
  })
  const capture = createFramesCapture({ goto: createGoto() })
  await t.throwsAsync(
    () =>
      capture(page)('https://example.com', {
        duration: 100,
        fps: 30,
        frameTimeout: 20,
        ffmpegPath: test.ffmpegPath
      }),
    { message: 'Frame 0 did not render within 20ms.' }
  )
  await new Promise(resolve => setTimeout(resolve, 120))
})

test('`timeout` bounds navigation, not the encoder', async t => {
  const slow = await writeEncoder('slow', 'sleep 0.2\nexec cat')
  const capture = createFramesCapture({ goto: createGoto() })
  const result = await capture(createPage())('https://example.com', {
    duration: 40,
    fps: 50,
    timeout: 50,
    ffmpegPath: slow
  })
  t.deepEqual(result, expectedStream({ frames: 2, fps: 50 }))
})

for (const [frameTimeout, budget] of [
  [undefined, 115000],
  [10, 115000],
  [6000, 136000]
]) {
  test(`an encoder that does not exit is killed after ${budget}ms with ${
    frameTimeout === undefined ? 'the default' : `a ${frameTimeout}ms`
  } frame timeout`, async t => {
    const hang = await writeHangingEncoder('hang')
    speedUpTimersLongerThan(t, ENCODE_FLUSH_MS)
    const capture = createFramesCapture({ goto: createGoto() })
    await t.throwsAsync(
      () =>
        capture(createPage())('https://example.com', {
          duration: 20,
          fps: 50,
          frameTimeout,
          ffmpegPath: hang
        }),
      { message: `ffmpeg did not finish within ${budget}ms` }
    )
  })
}

test('a frame timeout shorter than the encode does not kill a healthy encoder', async t => {
  const slow = await writeEncoder('slow-encode', 'sleep 0.4\nexec cat')
  speedUpTimersLongerThan(t, ENCODE_FLUSH_MS, 100)
  const capture = createFramesCapture({ goto: createGoto() })
  const result = await capture(createPage())('https://example.com', {
    duration: 20,
    fps: 50,
    frameTimeout: 10,
    ffmpegPath: slow
  })
  t.deepEqual(result, expectedStream({ frames: 1, fps: 50 }))
})

test('an aborted capture does not wait for an encoder that does not exit', async t => {
  const hang = await writeHangingEncoder('hang-abort')
  const controller = new AbortController()
  const page = createPage({
    onFrame: frame => {
      if (frame === 1) controller.abort(new Error('caller gave up'))
    }
  })
  const capture = createFramesCapture({ goto: createGoto() })
  await t.throwsAsync(
    () =>
      rejectIfRunning(
        capture(page)('https://example.com', {
          duration: 100,
          fps: 50,
          signal: controller.signal,
          ffmpegPath: hang
        }),
        2000
      ),
    { message: 'caller gave up' }
  )
})

test('a frame timeout longer than a timer can hold never expires', async t => {
  let release
  const gate = new Promise(resolve => {
    release = resolve
  })
  const page = createPage({
    onFrame: async () => {
      release()
      await new Promise(resolve => setTimeout(resolve, 20))
    }
  })
  const capture = createFramesCapture({ goto: createGoto(() => gate) })
  const result = await capture(page)('https://example.com', {
    duration: 40,
    fps: 50,
    frameTimeout: MAX_TIMER_MS + 1,
    ffmpegPath: test.ffmpegPath
  })
  t.deepEqual(result, expectedStream({ frames: 2, fps: 50 }))
})

test('an abort during a frame write the encoder does not read rejects without waiting for it', async t => {
  const hang = await writeHangingEncoder('hang-write')
  const controller = new AbortController()
  const largeFrame = { data: Buffer.alloc(512 * 1024).toString('base64') }
  const page = createPage({
    renders: () => {
      setTimeout(() => controller.abort(new Error('caller gave up')), 100)
      return Promise.resolve(largeFrame)
    }
  })
  const capture = createFramesCapture({ goto: createGoto() })
  await t.throwsAsync(
    () =>
      rejectIfRunning(
        capture(page)('https://example.com', {
          duration: 100,
          fps: 50,
          signal: controller.signal,
          ffmpegPath: hang
        }),
        2500
      ),
    { message: 'caller gave up' }
  )
})

test('a failed frame does not wait for an encoder that does not exit', async t => {
  const hang = await writeHangingEncoder('hang-failed-frame')
  const page = createPage({ renders: () => Promise.reject(new Error('screenshot failed')) })
  const capture = createFramesCapture({ goto: createGoto() })
  await t.throwsAsync(
    () =>
      rejectIfRunning(
        capture(page)('https://example.com', {
          duration: 100,
          fps: 50,
          ffmpegPath: hang
        }),
        2500
      ),
    { message: 'screenshot failed' }
  )
})

test('an abort while the encoder flushes rejects the capture', async t => {
  const lingering = await writeEncoder('lingering', 'cat\nexec sleep 0.5')
  const controller = new AbortController()
  const page = createPage({
    onFrame: frame => {
      if (frame === 1) setTimeout(() => controller.abort(new Error('caller gave up')), 100)
    }
  })
  const capture = createFramesCapture({ goto: createGoto() })
  await t.throwsAsync(
    () =>
      capture(page)('https://example.com', {
        duration: 40,
        fps: 50,
        signal: controller.signal,
        ffmpegPath: lingering
      }),
    { message: 'caller gave up' }
  )
})

test('an encoder that writes nothing fails the capture', async t => {
  const silent = await writeEncoder('silent', 'cat >/dev/null')
  const capture = createFramesCapture({ goto: createGoto() })
  await t.throwsAsync(
    () =>
      capture(createPage())('https://example.com', {
        duration: 40,
        fps: 50,
        ffmpegPath: silent
      }),
    { message: EMPTY_VIDEO_MESSAGE }
  )
})

test('sizes the video at device pixels', async t => {
  const capture = createFramesCapture({ goto: createGoto() })
  const retina = await capture(createPage())('https://example.com', {
    duration: 40,
    fps: 50,
    ffmpegPath: test.ffmpegPath,
    viewport: { width: 640, height: 400, deviceScaleFactor: 2 }
  })
  t.true(startsWithHeader(retina, 1280, 800))

  const missing = await capture(createPage())('https://example.com', {
    duration: 40,
    fps: 50,
    ffmpegPath: test.ffmpegPath,
    viewport: { width: 640, height: 400 }
  })
  t.true(startsWithHeader(missing, 640, 400))

  const fractional = await capture(createPage())('https://example.com', {
    duration: 40,
    fps: 50,
    ffmpegPath: test.ffmpegPath,
    viewport: { width: 640, height: 400, deviceScaleFactor: 0.5 }
  })
  t.true(startsWithHeader(fractional, 320, 200))
})

test('a document that is still navigating does not fail the clock pump', async t => {
  let attempts = 0
  let navigated
  const navigation = new Promise(resolve => {
    navigated = resolve
  })
  const page = createPage({
    onFrame: () => {
      attempts += 1
      if (attempts < 3) throw new Error('Execution context was destroyed')
      navigated()
    }
  })
  const capture = createFramesCapture({ goto: createGoto(() => navigation) })
  await capture(page)('https://example.com', { duration: 40, fps: 50, ffmpegPath: test.ffmpegPath })
  t.true(attempts >= 3)
})

test('the clock waits until timeweb is on the document', async t => {
  const page = createPage({ timewebAt: 2 })
  const capture = createFramesCapture({
    goto: createGoto(async () => {
      while (!page.released && page.virtualTimes.length < 2) {
        await new Promise(resolve => setImmediate(resolve))
      }
    })
  })
  try {
    await capture(page)('https://example.com', {
      duration: 40,
      fps: 50,
      ffmpegPath: test.ffmpegPath
    })
    t.deepEqual(page.virtualTimes.slice(0, 2), [0, 0])
  } finally {
    page.released = true
  }
})

test('a child error from the step still in flight does not fail the capture', async t => {
  let release
  const gate = new Promise(resolve => {
    release = resolve
  })
  let failed = false
  const page = createPage({
    childFrames: [
      {
        evaluate: async () => {
          release()
          await new Promise(resolve => setImmediate(resolve))
          if (!failed) {
            failed = true
            throw new Error('timer failed')
          }
          return true
        }
      }
    ]
  })
  const capture = createFramesCapture({ goto: createGoto(() => gate) })
  const stream = await capture(page)('https://example.com', {
    duration: 40,
    fps: 50,
    ffmpegPath: test.ffmpegPath
  })
  t.true(failed)
  t.deepEqual(stream, expectedStream({ frames: 2, fps: 50 }))
})

test('a finished clock step clears its timeout and abort listener', async t => {
  const controller = new AbortController()
  let release
  const gate = new Promise(resolve => {
    release = resolve
  })
  const page = createPage({
    childFrames: [
      {
        evaluate: async () => {
          release()
          await new Promise(resolve => setImmediate(resolve))
          return true
        }
      }
    ]
  })
  const capture = createFramesCapture({ goto: createGoto(() => gate) })
  const timers = pendingTimeouts()
  const listeners = getEventListeners(controller.signal, 'abort').length
  await capture(page)('https://example.com', {
    duration: 40,
    fps: 50,
    signal: controller.signal,
    ffmpegPath: test.ffmpegPath
  })
  t.is(pendingTimeouts(), timers)
  t.is(getEventListeners(controller.signal, 'abort').length, listeners)
})

test('an abort during the in-flight step rejects the capture', async t => {
  const controller = new AbortController()
  const reason = new Error('over budget')
  let release
  const gate = new Promise(resolve => {
    release = resolve
  })
  const page = createPage({
    childFrames: [
      {
        evaluate: async () => {
          release()
          controller.abort(reason)
          await new Promise(() => {})
        }
      }
    ]
  })
  const capture = createFramesCapture({ goto: createGoto(() => gate) })
  try {
    const error = await t.throwsAsync(() =>
      rejectIfRunning(
        capture(page)('https://example.com', {
          duration: 40,
          fps: 50,
          signal: controller.signal,
          frameTimeout: 5000,
          ffmpegPath: test.ffmpegPath
        }),
        500
      )
    )
    t.is(error, reason)
  } finally {
    controller.abort()
  }
})

test('a clock step that never finishes rejects after the frame timeout', async t => {
  const controller = new AbortController()
  let release
  const gate = new Promise(resolve => {
    release = resolve
  })
  const page = createPage({
    childFrames: [
      {
        evaluate: async () => {
          release()
          await new Promise(() => {})
        }
      }
    ]
  })
  const capture = createFramesCapture({ goto: createGoto(() => gate) })
  const started = Date.now()
  try {
    const error = await t.throwsAsync(() =>
      rejectIfRunning(
        capture(page)('https://example.com', {
          duration: 40,
          fps: 50,
          frameTimeout: 200,
          signal: controller.signal,
          ffmpegPath: test.ffmpegPath
        }),
        1000
      )
    )
    t.true(Date.now() - started >= 150)
    t.is(error.message, 'The clock did not advance within 200ms.')
  } finally {
    controller.abort()
  }
})

test('an abort while goto is waiting rejects the capture', async t => {
  const controller = new AbortController()
  const reason = new Error('over budget')
  let release
  const gate = new Promise(resolve => {
    release = resolve
  })
  const page = createPage()
  const capture = createFramesCapture({ goto: createGoto(() => gate) })
  try {
    const pending = capture(page)('https://example.com', {
      duration: 40,
      fps: 50,
      signal: controller.signal,
      ffmpegPath: test.ffmpegPath
    })
    await new Promise(resolve => setImmediate(resolve))
    controller.abort(reason)
    const error = await t.throwsAsync(() => rejectIfRunning(pending, 500))
    t.is(error, reason)
  } finally {
    release()
  }
})

test('a child timer error while goto is waiting does not fail the capture', async t => {
  let failures = 0
  let release
  const gate = new Promise(resolve => {
    release = resolve
  })
  const page = createPage({
    childFrames: [
      {
        evaluate: async () => {
          if (++failures === 3) release()
          throw new Error('timer failed')
        }
      }
    ]
  })
  const capture = createFramesCapture({ goto: createGoto(() => gate) })
  const stream = await capture(page)('https://example.com', {
    duration: 40,
    fps: 50,
    ffmpegPath: test.ffmpegPath
  })
  t.true(failures >= 3)
  t.deepEqual(stream, expectedStream({ frames: 2, fps: 50 }))
})

test('virtual time advances while goto is still waiting', async t => {
  const page = createPage()
  const capture = createFramesCapture({
    goto: createGoto(async () => {
      while (!page.released && page.virtualTimes.length < 3) {
        await new Promise(resolve => setImmediate(resolve))
      }
    })
  })
  try {
    await capture(page)('https://example.com', {
      duration: 40,
      fps: 50,
      ffmpegPath: test.ffmpegPath
    })
    t.true(page.virtualTimes.length > 3)
    t.true(page.virtualTimes.at(-1) > page.virtualTimes[2])
  } finally {
    page.released = true
  }
})

test('a goto that settles between clock steps leaves no timer behind', async t => {
  let settle
  const navigation = new Promise(resolve => {
    settle = resolve
  })
  const page = createPage({ onFrame: () => setImmediate(settle) })
  const timers = pendingTimeouts()
  let timersAfterGoto
  page._client = (getClient => () => {
    timersAfterGoto = pendingTimeouts()
    return getClient()
  })(page._client)
  const capture = createFramesCapture({ goto: createGoto(() => navigation) })
  await capture(page)('https://example.com', {
    duration: 40,
    fps: 50,
    ffmpegPath: test.ffmpegPath
  })
  t.is(timersAfterGoto, timers)
})

test('virtual time never runs ahead of real time while goto is waiting', async t => {
  const GOTO_MS = 300
  let firstStepAt
  let gotoSettledAt
  const page = createPage({
    onFrame: () => {
      firstStepAt ??= performance.now()
    }
  })
  const capture = createFramesCapture({
    goto: createGoto(async () => {
      await new Promise(resolve => setTimeout(resolve, GOTO_MS))
      gotoSettledAt = performance.now()
    })
  })
  await capture(page)('https://example.com', {
    duration: 40,
    fps: 50,
    ffmpegPath: test.ffmpegPath
  })
  const elapsed = gotoSettledAt - firstStepAt
  const clipStart = page.virtualTimes.at(-2)
  t.true(clipStart > 0)
  t.true(clipStart <= elapsed)
  t.true(page.virtualTimes.length < elapsed / 8)
})

test('the clock starts when the document accepts its first step', async t => {
  const NAVIGATING_MS = 200
  const startedAt = performance.now()
  const accepted = []
  let navigated
  const navigation = new Promise(resolve => {
    navigated = resolve
  })
  const page = createPage({
    onFrame: index => {
      if (performance.now() - startedAt < NAVIGATING_MS) {
        throw new Error('Execution context was destroyed')
      }
      accepted.push({ virtual: page.virtualTimes[index], at: performance.now() })
      if (accepted.length === 2) navigated()
    }
  })
  const capture = createFramesCapture({ goto: createGoto(() => navigation) })
  await capture(page)('https://example.com', {
    duration: 40,
    fps: 50,
    ffmpegPath: test.ffmpegPath
  })
  const [first, second] = accepted
  t.is(first.virtual, 0)
  t.true(second.virtual > 0)
  t.true(second.virtual <= second.at - first.at)
})

test('a slow clock step is not caught up by a longer one', async t => {
  const STEP_MS = 80
  let settle
  const navigation = new Promise(resolve => {
    settle = resolve
  })
  const page = createPage({
    onFrame: async index => {
      if (index < 4) await new Promise(resolve => setTimeout(resolve, STEP_MS))
      if (index === 4) settle()
    }
  })
  const capture = createFramesCapture({ goto: createGoto(() => navigation) })
  await capture(page)('https://example.com', {
    duration: 40,
    fps: 1,
    ffmpegPath: test.ffmpegPath
  })
  const steps = page.virtualTimes.slice(0, 5)
  for (let index = 1; index < steps.length; index++) {
    const delta = steps[index] - steps[index - 1]
    t.true(delta > 0)
    t.true(delta <= 1000 / 30 + 1e-6)
    if (index > 1) t.true(Math.abs(delta - 1000 / 30) < 1e-6)
  }
})

test('time spent navigating to another document does not count', async t => {
  const REDIRECT_MS = 250
  const accepted = []
  let redirectedAt
  let settle
  const navigation = new Promise(resolve => {
    settle = resolve
  })
  const page = createPage({
    onFrame: index => {
      if (index === 2) redirectedAt = performance.now()
      if (redirectedAt !== undefined && performance.now() - redirectedAt < REDIRECT_MS) {
        throw new Error('Execution context was destroyed')
      }
      accepted.push({ index, virtual: page.virtualTimes[index] })
      if (redirectedAt !== undefined) settle()
    }
  })
  const capture = createFramesCapture({ goto: createGoto(() => navigation) })
  await capture(page)('https://example.com', {
    duration: 40,
    fps: 50,
    ffmpegPath: test.ffmpegPath
  })
  const beforeRedirect = accepted.find(({ index }) => index === 1)
  const afterRedirect = accepted.find(({ index }) => index > 2)
  t.true(afterRedirect.virtual - beforeRedirect.virtual < 40)
})

test('an abort during the only frame rejects before the frame is written', async t => {
  const controller = new AbortController()
  const reason = new Error('over budget')
  const page = createPage({ onFrame: () => controller.abort(reason) })
  const capture = createFramesCapture({ goto: createGoto() })
  const error = await t.throwsAsync(() =>
    capture(page)('https://example.com', {
      duration: 1,
      fps: 30,
      signal: controller.signal,
      ffmpegPath: test.ffmpegPath
    })
  )
  t.is(error, reason)
  const written = await fs.readFile(test.stdinFile)
  t.is(written.length, writeHeader(VIEWPORT.width, VIEWPORT.height).length)
})

test('an abort during the last write rejects', async t => {
  const controller = new AbortController()
  const reason = new Error('over budget')
  let checks = 0
  const page = createPage({
    onDocumentCheck: () => {
      checks += 1
      if (checks === 1) controller.abort(reason)
    }
  })
  const capture = createFramesCapture({ goto: createGoto() })
  const error = await t.throwsAsync(() =>
    capture(page)('https://example.com', {
      duration: 1,
      fps: 30,
      signal: controller.signal,
      ffmpegPath: test.ffmpegPath
    })
  )
  t.is(error, reason)
})

test('a page that navigates mid-capture starts its next document at zero', async t => {
  const page = createPage({
    onFrame: step => {
      if (step === 1) page.dropDocument()
    }
  })
  const capture = createFramesCapture({ goto: createGoto() })
  await capture(page)('https://example.com', {
    duration: 100,
    fps: 30,
    ffmpegPath: test.ffmpegPath
  })
  t.deepEqual(page.virtualTimes.map(Math.round), [0, 33, 0, 33])
  t.deepEqual(page.events.at(-1), ['remove', 'timeweb-script'])
})

test('a screenshot that chrome drops when the page navigates is taken again', async t => {
  let onNavigated
  let dropped = false
  const page = createPage({
    renders: screenshot => {
      if (screenshot !== 1 || dropped) return true
      dropped = true
      page.dropDocument()
      onNavigated({ frame: { id: 'main' } })
      return new Promise(() => {})
    }
  })
  Object.assign(page._client(), {
    on: (event, listener) => {
      if (event === 'Page.frameNavigated') onNavigated = listener
    }
  })
  const capture = createFramesCapture({ goto: createGoto() })
  const stream = await capture(page)('https://example.com', {
    duration: 100,
    fps: 30,
    frameTimeout: 1000,
    ffmpegPath: test.ffmpegPath
  })
  t.true(dropped)
  t.deepEqual(stream, expectedStream({ frames: 3, fps: 30 }))
  t.deepEqual(page.virtualTimes.map(Math.round), [0, 33, 0, 33])
})

test('a screenshot chrome rejects while the page swaps documents is taken again', async t => {
  let rejected = false
  const page = createPage({
    renders: screenshot => {
      if (screenshot !== 1 || rejected) return true
      rejected = true
      page.dropDocument()
      return Promise.reject(
        new Error('Protocol error (Page.captureScreenshot): Not attached to an active page')
      )
    }
  })
  const capture = createFramesCapture({ goto: createGoto() })
  const stream = await capture(page)('https://example.com', {
    duration: 100,
    fps: 30,
    frameTimeout: 1000,
    ffmpegPath: test.ffmpegPath
  })
  t.true(rejected)
  t.deepEqual(stream, expectedStream({ frames: 3, fps: 30 }))
  t.deepEqual(page.virtualTimes.map(Math.round), [0, 33, 0, 33])
})

test('a capture stops listening for navigations once it ends', async t => {
  const page = createPage()
  const listeners = new Set()
  Object.assign(page._client(), {
    on: (event, listener) => listeners.add(listener),
    off: (event, listener) => listeners.delete(listener)
  })
  const capture = createFramesCapture({ goto: createGoto() })
  await capture(page)('https://example.com', {
    duration: 100,
    fps: 30,
    ffmpegPath: test.ffmpegPath
  })
  t.is(listeners.size, 0)
})

test('a document that arrives between frames never moves on the clock of the last one', async t => {
  let dropped = false
  const child = createChildFrame()
  const page = createPage({
    childFrames: [child],
    onFrame: step => {
      if (step !== 1) return
      dropped = true
      page.dropDocument()
    }
  })
  const capture = createFramesCapture({ goto: createGoto() })
  await capture(page)('https://example.com', {
    duration: 100,
    fps: 30,
    ffmpegPath: test.ffmpegPath
  })
  t.true(dropped)
  t.true(page.clockMoves.every(({ isMarked }) => isMarked))
  t.deepEqual(
    page.clockMoves.map(({ ms }) => Math.round(ms)),
    [0, 0, 33]
  )
  t.is(child.advances, 3)
})

test('waiting for the next document ends with the capture', async t => {
  let marks = 0
  const page = createPage({
    onFrame: () => page.dropDocument()
  })
  const mainFrame = page.mainFrame()
  const { evaluate } = mainFrame
  mainFrame.evaluate = async (fn, arg) => {
    if (typeof arg === 'string' && marks++ > 0) {
      throw new Error('Execution context was destroyed')
    }
    return evaluate(fn, arg)
  }
  const capture = createFramesCapture({ goto: createGoto() })
  await t.throwsAsync(
    () =>
      capture(page)('https://example.com', {
        duration: 100,
        fps: 30,
        frameTimeout: 100,
        ffmpegPath: test.ffmpegPath
      }),
    { message: 'Frame 0 did not render within 100ms.' }
  )
  const attempts = marks
  await new Promise(resolve => setTimeout(resolve, 100))
  t.true(attempts > 1)
  t.true(marks - attempts <= 1, String(marks - attempts))
})

test('a page can navigate ten times and still finish', async t => {
  let drops = 0
  const page = createPage({
    onFrame: () => {
      if (drops < 10) {
        drops += 1
        page.dropDocument()
      }
    }
  })
  const capture = createFramesCapture({ goto: createGoto() })
  const stream = await capture(page)('https://example.com', {
    duration: 100,
    fps: 30,
    ffmpegPath: test.ffmpegPath
  })
  t.is(drops, 10)
  t.true(stream.length > 0)
})

test('a frame whose document goes away is taken again', async t => {
  let thrown = false
  const page = createPage({
    onFrame: () => {
      if (thrown) return
      thrown = true
      page.dropDocument()
      throw new Error('Execution context was destroyed')
    }
  })
  const capture = createFramesCapture({ goto: createGoto() })
  await capture(page)('https://example.com', {
    duration: 100,
    fps: 30,
    ffmpegPath: test.ffmpegPath
  })
  t.true(thrown)
  t.deepEqual(page.virtualTimes.map(Math.round), [0, 0, 33, 67])
})

test('an abort while the next document is settling rejects and stops marking', async t => {
  const controller = new AbortController()
  const reason = new Error('over budget')
  let marks = 0
  const page = createPage({
    onFrame: () => page.dropDocument()
  })
  const frame = page.mainFrame()
  const evaluate = frame.evaluate
  frame.evaluate = async (fn, arg) => {
    if (typeof arg === 'string') {
      marks += 1
      if (marks === 1) return evaluate.call(frame, fn, arg)
      controller.abort(reason)
      throw new Error('Execution context was destroyed')
    }
    return evaluate.call(frame, fn, arg)
  }
  const capture = createFramesCapture({ goto: createGoto() })
  const listeners = getEventListeners(controller.signal, 'abort').length
  const error = await t.throwsAsync(() =>
    capture(page)('https://example.com', {
      duration: 100,
      fps: 30,
      signal: controller.signal,
      frameTimeout: 5000,
      ffmpegPath: test.ffmpegPath
    })
  )
  t.is(error, reason)
  t.is(getEventListeners(controller.signal, 'abort').length, listeners)
  await new Promise(resolve => setTimeout(resolve, 50))
  const marked = marks
  await new Promise(resolve => setTimeout(resolve, 200))
  t.is(marks, marked)
})

test('an abort during a document check that never returns rejects with its reason', async t => {
  const controller = new AbortController()
  const reason = new Error('over budget')
  let marks = 0
  const page = createPage({
    onFrame: () => page.dropDocument()
  })
  const frame = page.mainFrame()
  const evaluate = frame.evaluate
  frame.evaluate = async (fn, arg) => {
    if (typeof arg === 'string') {
      marks += 1
      if (marks === 1) return evaluate.call(frame, fn, arg)
      controller.abort(reason)
      return new Promise(() => {})
    }
    return evaluate.call(frame, fn, arg)
  }
  const capture = createFramesCapture({ goto: createGoto() })
  const error = await t.throwsAsync(() =>
    capture(page)('https://example.com', {
      duration: 100,
      fps: 30,
      signal: controller.signal,
      frameTimeout: 5000,
      ffmpegPath: test.ffmpegPath
    })
  )
  t.is(error, reason)
  const marked = marks
  await new Promise(resolve => setTimeout(resolve, 50))
  t.is(marks, marked)
})

test('an abort that lands before a document check that never returns rejects with its reason', async t => {
  const controller = new AbortController()
  const reason = new Error('over budget')
  let marks = 0
  const page = createPage({
    onFrame: () => {
      page.dropDocument()
      controller.abort(reason)
    }
  })
  const frame = page.mainFrame()
  const evaluate = frame.evaluate
  frame.evaluate = async (fn, arg) => {
    if (typeof arg === 'string') {
      marks += 1
      if (marks === 1) return evaluate.call(frame, fn, arg)
      return new Promise(() => {})
    }
    return evaluate.call(frame, fn, arg)
  }
  const capture = createFramesCapture({ goto: createGoto() })
  const error = await t.throwsAsync(() =>
    capture(page)('https://example.com', {
      duration: 100,
      fps: 30,
      signal: controller.signal,
      frameTimeout: 5000,
      ffmpegPath: test.ffmpegPath
    })
  )
  t.is(error, reason)
  const marked = marks
  await new Promise(resolve => setTimeout(resolve, 50))
  t.is(marks, marked)
})

test('an abort that lands while the page is navigating rejects and stops marking', async t => {
  const controller = new AbortController()
  const reason = new Error('over budget')
  let marks = 0
  const page = createPage({
    onFrame: () => {
      page.dropDocument()
      controller.abort(reason)
    }
  })
  const frame = page.mainFrame()
  const evaluate = frame.evaluate
  frame.evaluate = async (fn, arg) => {
    if (typeof arg === 'string') {
      marks += 1
      if (marks === 1) return evaluate.call(frame, fn, arg)
      throw new Error('Execution context was destroyed')
    }
    return evaluate.call(frame, fn, arg)
  }
  const capture = createFramesCapture({ goto: createGoto() })
  const listeners = getEventListeners(controller.signal, 'abort').length
  const error = await t.throwsAsync(() =>
    capture(page)('https://example.com', {
      duration: 100,
      fps: 30,
      signal: controller.signal,
      frameTimeout: 5000,
      ffmpegPath: test.ffmpegPath
    })
  )
  t.is(error, reason)
  t.is(getEventListeners(controller.signal, 'abort').length, listeners)
  const marked = marks
  await new Promise(resolve => setTimeout(resolve, 50))
  t.is(marks, marked)
})

test('a screenshot of a document that has already changed is taken again', async t => {
  let dropped = false
  const page = createPage({
    renders: screenshot => {
      if (screenshot !== 0 || dropped) return true
      dropped = true
      page.dropDocument()
      return true
    }
  })
  const capture = createFramesCapture({ goto: createGoto() })
  await capture(page)('https://example.com', {
    duration: 100,
    fps: 30,
    ffmpegPath: test.ffmpegPath
  })
  t.true(dropped)
  t.deepEqual(page.virtualTimes.map(Math.round), [0, 0, 33, 67])
})

test('a page replaced as the capture starts begins at zero', async t => {
  const page = createPage()
  const mainFrame = page.mainFrame()
  const { evaluate } = mainFrame
  let marks = 0
  mainFrame.evaluate = async (fn, arg) => {
    if (typeof arg === 'string' && marks++ === 0) {
      throw new Error('Execution context was destroyed')
    }
    return evaluate(fn, arg)
  }
  const capture = createFramesCapture({
    goto: createGoto(() => new Promise(resolve => setTimeout(resolve, 150)))
  })
  await capture(page)('https://example.com', {
    duration: 100,
    fps: 30,
    ffmpegPath: test.ffmpegPath
  })
  t.true(page.clockMoves.some(({ ms }) => ms > 0))
  t.deepEqual(
    page.clockMoves.slice(-3).map(({ ms }) => Math.round(ms)),
    [0, 33, 67]
  )
})

test('a page that never stops navigating rejects', async t => {
  const page = createPage({ onFrame: () => page.dropDocument() })
  const capture = createFramesCapture({ goto: createGoto() })
  await t.throwsAsync(
    () =>
      capture(page)('https://example.com', { duration: 100, fps: 30, ffmpegPath: test.ffmpegPath }),
    { message: 'The page navigated away more than 10 times.' }
  )
  t.is(page.virtualTimes.length, 11)
  t.deepEqual(page.events.at(-1), ['remove', 'timeweb-script'])
})

test('a child frame that is gone does not fail the capture', async t => {
  for (const message of [
    'Execution context was destroyed',
    'Execution context is not available in detached frame or worker "https://example.com"',
    'Frame was detached',
    "Attempted to use detached Frame 'abc'"
  ]) {
    const page = createPage({
      childFrames: [createChildFrame({ fails: true, error: new Error(message) })]
    })
    const capture = createFramesCapture({ goto: createGoto() })
    const result = await capture(page)('https://example.com', {
      duration: 100,
      fps: 30,
      ffmpegPath: test.ffmpegPath
    })
    t.deepEqual(result, expectedStream({ frames: 3, fps: 30 }))
  }
})

test('an error in a child frame does not fail the capture', async t => {
  const page = createPage({
    childFrames: [createChildFrame({ fails: true, error: new Error('timer failed') })]
  })
  const capture = createFramesCapture({ goto: createGoto() })
  const stream = await capture(page)('https://example.com', {
    duration: 100,
    fps: 30,
    ffmpegPath: test.ffmpegPath
  })
  t.deepEqual(stream, expectedStream({ frames: 3, fps: 30 }))
})

test('ffmpeg dying mid-capture rejects with the encoder error', async t => {
  const dying = await writeEncoder('dying', 'exit 1')
  const page = createPage({ renders: () => false })
  const capture = createFramesCapture({ goto: createGoto() })
  await t.throwsAsync(
    () =>
      capture(page)('https://example.com', {
        duration: 100,
        fps: 30,
        frameTimeout: 400,
        ffmpegPath: dying
      }),
    { message: /ffmpeg exited 1/ }
  )
})

test('frame muxer `writeFrame` emits a frame on the slot it is given', t => {
  const stdin = new EventEmitter()
  const writes = []
  stdin.write = chunk => writes.push(chunk)
  const muxer = createFrameMuxer({ stdin, fps: 49, durationMs: 1000 })
  muxer.writeFrame(Buffer.from('a'), 0)
  muxer.writeFrame(Buffer.from('b'), 1)
  t.deepEqual(writes, [
    writeClusterHeader(0, 1),
    Buffer.from('a'),
    writeClusterHeader(Math.round(1000 / 49), 1),
    Buffer.from('b')
  ])
})

const JPEG_START = Buffer.from([0xff, 0xd8, 0xff])

const jpegSizeAt = (buffer, start) => {
  let offset = start + 2
  while (buffer[offset + 1] < 0xc0 || buffer[offset + 1] > 0xc3) {
    offset += 2 + buffer.readUInt16BE(offset + 2)
  }
  return [buffer.readUInt16BE(offset + 7), buffer.readUInt16BE(offset + 5)]
}

const jpegSizes = stream => {
  const sizes = []
  let start = stream.indexOf(JPEG_START)
  while (start !== -1) {
    sizes.push(jpegSizeAt(stream, start))
    start = stream.indexOf(JPEG_START, start + JPEG_START.length)
  }
  return sizes
}

for (const [viewport, size] of [
  [{ width: 640, height: 400, deviceScaleFactor: 0.5 }, [320, 200]],
  [{ width: 640, height: 400, deviceScaleFactor: 0.75 }, [480, 300]],
  [{ width: 320, height: 240, deviceScaleFactor: 1 }, [320, 240]],
  [{ width: 320, height: 240, deviceScaleFactor: 1.5 }, [480, 360]],
  [{ width: 320, height: 240, deviceScaleFactor: 2 }, [640, 480]],
  [{ width: 320, height: 240, deviceScaleFactor: 3 }, [960, 720]],
  [{ width: 320, height: 240, deviceScaleFactor: 3, isMobile: true }, [960, 720]]
]) {
  const { width, height, deviceScaleFactor, isMobile } = viewport
  const name = `${width}x${height} at ${deviceScaleFactor}x${isMobile ? ' on mobile' : ''}`

  test(`chrome takes every frame of ${name} at the size of the video`, async t => {
    const browserless = await getBrowserContext(t)
    const url = await runServer(t, ({ res }) => {
      res.setHeader('content-type', 'text/html')
      res.end(
        '<!doctype html><meta name="viewport" content="width=device-width"><body><h1>frames</h1></body>'
      )
    })
    const run = browserless.withPage((page, goto) => async () => {
      const stream = await createFramesCapture({ goto })(page)(url, {
        duration: 100,
        fps: 30,
        viewport,
        ffmpegPath: test.ffmpegPath
      })
      return { stream, pageScale: await page.evaluate(() => window.devicePixelRatio) }
    })
    const { stream, pageScale } = await run()
    t.deepEqual(jpegSizes(stream), [size, size, size])
    t.true(startsWithHeader(stream, ...size))
    t.is(pageScale, deviceScaleFactor)
  })
}

const BOX = '<div id="box" style="width:50px;height:50px;background:red"></div>'

const html = body => `<!doctype html><body style="margin:0;background:#246">${body}</body>`

const whenLoaded = (code, ms = 100) => `
  const poll = setInterval(() => {
    if (!window.loaded) return
    clearInterval(poll)
    setTimeout(() => { ${code} }, ${ms})
  }, 10)
`

const captureInChrome = async (t, { routes, inspect = () => {}, duration = 500 }) => {
  const browserless = await getBrowserContext(t)
  const url = await runServer(t, ({ req, res }) => {
    const { pathname } = new URL(req.url, 'http://localhost')
    const route = routes[pathname]
    if (route === undefined) {
      res.statusCode = 404
      return res.end()
    }
    if (typeof route === 'function') return route({ req, res })
    res.setHeader('content-type', 'text/html')
    res.end(route)
  })
  const run = browserless.withPage((page, goto) => async () => {
    const loadedGoto = Object.assign(async (...args) => {
      const result = await goto(...args)
      await page.evaluate(() => {
        window.loaded = true
      })
      return result
    }, goto)
    const startedAt = Date.now()
    const stream = await createFramesCapture({ goto: loadedGoto })(page)(url, {
      duration,
      fps: 30,
      viewport: { width: 320, height: 240, deviceScaleFactor: 1 },
      ffmpegPath: test.ffmpegPath
    })
    const elapsed = Date.now() - startedAt
    return { frames: jpegSizes(stream).length, elapsed, state: await page.evaluate(inspect) }
  })
  return run()
}

test('an error in a page timer is reported to the page and the timer keeps running', async t => {
  const { frames, state } = await captureInChrome(t, {
    routes: {
      '/': html(`<script>
        window.errors = []
        window.ticks = 0
        window.addEventListener('error', event => errors.push(event.message))
        window.stringTicks = 0
        setInterval(() => { ticks++; missing() }, 50)
        setInterval('stringTicks++; missing()', 50)
        setTimeout(() => { throw new Error('timeout boom') }, 100)
      </script>`)
    },
    inspect: () => ({
      errors: window.errors,
      ticks: window.ticks,
      stringTicks: window.stringTicks
    })
  })
  t.is(frames, 15)
  t.true(state.ticks >= 8, String(state.ticks))
  t.true(state.stringTicks >= 8, String(state.stringTicks))
  t.true(state.errors.some(message => message.includes('missing is not defined')))
  t.true(state.errors.some(message => message.includes('timeout boom')))
})

test('an error in an animation frame does not stop the other callbacks', async t => {
  const { frames, state } = await captureInChrome(t, {
    routes: {
      '/': html(`<script>
        window.errors = 0
        window.drawn = 0
        window.addEventListener('error', () => errors++)
        const fail = () => { requestAnimationFrame(fail); throw new Error('frame boom') }
        const draw = () => { drawn++; requestAnimationFrame(draw) }
        requestAnimationFrame(fail)
        requestAnimationFrame(draw)
      </script>`)
    },
    inspect: () => ({ errors: window.errors, drawn: window.drawn })
  })
  t.is(frames, 15)
  t.true(state.errors >= 10, String(state.errors))
  t.true(state.drawn >= 10, String(state.drawn))
})

test('an animation driven by scroll stays with the scroll, and the others keep moving', async t => {
  const { frames, state } = await captureInChrome(t, {
    routes: {
      '/': html(`<style>
        @keyframes fade { from { opacity: 1 } to { opacity: 0 } }
        @keyframes move { from { margin-left: 0 } to { margin-left: 100px } }
        #scroll { animation: fade linear; animation-timeline: scroll() }
        #view { animation: fade linear; animation-timeline: view() }
        #box { animation: move 1s linear }
      </style><div id="scroll">a</div>${BOX}<div style="height:2000px"></div><div id="view">b</div>
      <script>
        const timeline = new ScrollTimeline({ source: document.documentElement })
        document.querySelector('#view').animate({ color: ['red', 'blue'] }, { timeline })
        ${whenLoaded('scrollTo(0, document.documentElement.scrollHeight)')}
      </script>`)
    },
    inspect: () => ({
      opacity: window.getComputedStyle(document.querySelector('#scroll')).opacity,
      left: parseFloat(window.getComputedStyle(document.querySelector('#box')).marginLeft)
    })
  })
  t.is(frames, 15)
  t.is(state.opacity, '0')
  t.true(state.left > 30, String(state.left))
})

test('an animation that becomes driven by scroll does not stop the capture', async t => {
  const { frames } = await captureInChrome(t, {
    routes: {
      '/': html(`<style>
        @keyframes fade { from { opacity: 1 } to { opacity: 0 } }
        #scroll { animation: fade 5s linear }
        #scroll.driven { animation-timeline: scroll() }
      </style><div id="scroll">a</div><div style="height:2000px"></div>
      <script>${whenLoaded("document.querySelector('#scroll').className = 'driven'")}</script>`)
    }
  })
  t.is(frames, 15)
})

for (const [name, video] of [
  ['a missing source', '<video autoplay muted src="/missing.mp4"></video>'],
  ['no source', '<video autoplay muted></video>'],
  ['a source that never answers', '<video autoplay muted src="/hang"></video>']
]) {
  test(`a video with ${name} does not hold the clock`, async t => {
    const { frames, elapsed, state } = await captureInChrome(t, {
      routes: { '/': html(`${BOX}${video}`), '/hang': () => {} },
      inspect: () => document.querySelector('video').currentTime
    })
    t.is(frames, 15)
    t.is(state, 0)
    t.true(elapsed < 15000, String(elapsed))
  })
}

const silentWav = ({ seconds, sampleRate = 8000 }) => {
  const samples = Buffer.alloc(seconds * sampleRate, 128)
  const header = Buffer.alloc(44)
  header.write('RIFF', 0, 'latin1')
  header.writeUInt32LE(36 + samples.length, 4)
  header.write('WAVEfmt ', 8, 'latin1')
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(sampleRate, 24)
  header.writeUInt32LE(sampleRate, 28)
  header.writeUInt16LE(1, 32)
  header.writeUInt16LE(8, 34)
  header.write('data', 36, 'latin1')
  header.writeUInt32LE(samples.length, 40)
  return Buffer.concat([header, samples])
}

test('a video that can play keeps the place the clock gives it', async t => {
  const source = `data:audio/wav;base64,${silentWav({ seconds: 5 }).toString('base64')}`
  const { frames, state } = await captureInChrome(t, {
    duration: 1000,
    routes: {
      '/': html(`<video autoplay muted src="${source}"></video>`)
    },
    inspect: () => document.querySelector('video').currentTime
  })
  t.is(frames, 30)
  t.true(state > 0.5, String(state))
})

test('a video whose seeks never finish holds the clock once', async t => {
  const source = `data:audio/wav;base64,${silentWav({ seconds: 5 }).toString('base64')}`
  const { frames, elapsed, state } = await captureInChrome(t, {
    routes: {
      '/': html(`<script>
        Object.defineProperty(HTMLMediaElement.prototype, 'seeking', { get: () => true })
        window.addEventListener('seeked', event => event.stopImmediatePropagation(), true)
      </script><video autoplay muted src="${source}"></video>`)
    },
    inspect: () => document.querySelector('video').readyState
  })
  t.is(frames, 15)
  t.true(state > 0, String(state))
  t.true(elapsed < 5000, String(elapsed))
})

test('an iframe that has not loaded does not hold the clock', async t => {
  const { frames, elapsed, state } = await captureInChrome(t, {
    routes: {
      '/': html(`<script>
        window.drawn = 0
        const draw = () => { drawn++; requestAnimationFrame(draw) }
        requestAnimationFrame(draw)
      </script><div style="height:20000px"></div><iframe loading="lazy" src="/child"></iframe>`),
      '/child': html('child')
    },
    inspect: () => window.drawn
  })
  t.is(frames, 15)
  t.true(state >= 14, String(state))
  t.true(elapsed < 5000, String(elapsed))
})

for (const [name, next] of [
  ['the same site', "'/next'"],
  [
    'another site',
    "location.href.replace(location.hostname, location.hostname === 'localhost' ? '127.0.0.1' : 'localhost') + 'next'"
  ]
]) {
  test(`a page that leaves for ${name} goes on with the next page`, async t => {
    const { frames, state } = await captureInChrome(t, {
      duration: 1000,
      routes: {
        '/': html(`<h1>first</h1>${BOX}<script>${whenLoaded(`location.href = ${next}`)}</script>`),
        '/next': html('<h1>next</h1><script>setTimeout(() => { window.late = true }, 100)</script>')
      },
      inspect: () => ({
        path: window.location.pathname,
        late: window.late,
        duringGoto: window.loaded === true
      })
    })
    t.is(frames, 30)
    t.deepEqual(state, { path: '/next', late: true, duringGoto: false })
  })
}

test('an iframe that navigates does not restart the clock of the page', async t => {
  const { frames, state } = await captureInChrome(t, {
    routes: {
      '/': html(`<iframe src="/child"></iframe><script>
        window.times = []
        const draw = now => { times.push(now); requestAnimationFrame(draw) }
        requestAnimationFrame(draw)
        ${whenLoaded("document.querySelector('iframe').src = '/other'")}
      </script>`),
      '/child': html('child'),
      '/other': html('other')
    },
    inspect: () => window.times
  })
  t.is(frames, 15)
  t.true(state.every((time, i) => i === 0 || time >= state[i - 1]))
})

test('a navigation inside the document does not restart its clock', async t => {
  const { frames, state } = await captureInChrome(t, {
    routes: {
      '/': html(`<script>
        window.times = []
        ${whenLoaded("history.pushState({}, '', '/other'); location.hash = 'there'")}
        const draw = now => { times.push(now); requestAnimationFrame(draw) }
        requestAnimationFrame(draw)
      </script>`)
    },
    inspect: () => ({ hash: window.location.hash, times: window.times })
  })
  t.is(frames, 15)
  t.is(state.hash, '#there')
  t.true(state.times.every((time, i) => i === 0 || time >= state.times[i - 1]))
})

const WAV = `data:audio/wav;base64,${silentWav({ seconds: 5 }).toString('base64')}`

test('`video.play()` answers a promise, as in a browser', async t => {
  const { frames, state } = await captureInChrome(t, {
    duration: 1000,
    routes: {
      '/': html(`<video id="good" muted src="${WAV}"></video><video id="bad" muted></video><script>
        window.results = []
        const note = name => value => results.push(name + ':' + (value ? value.name : 'ok'))
        good.play().then(note('good'), note('good'))
        bad.src = '/missing.mp4'
        bad.play().catch(note('bad'))
        window.finished = true
      </script>`)
    },
    inspect: () => ({
      finished: window.finished,
      results: window.results.sort(),
      time: document.querySelector('#good').currentTime
    })
  })
  t.is(frames, 30)
  t.true(state.finished)
  t.deepEqual(state.results, ['bad:NotSupportedError', 'good:ok'])
  t.true(state.time > 0.5, String(state.time))
})

test('pausing a video that has not started rejects its `play()`', async t => {
  const { state } = await captureInChrome(t, {
    routes: {
      '/': html(`<video muted src="${WAV}"></video><script>
        const video = document.querySelector('video')
        window.playing = 0
        video.addEventListener('playing', () => { window.playing++ })
        ${whenLoaded(`
          window.ready = video.readyState
          const played = video.play()
          video.pause()
          played.catch(error => { window.reason = error.name })
        `)}
      </script>`)
    },
    inspect: () => ({
      reason: window.reason,
      playing: window.playing,
      ready: window.ready
    })
  })
  t.true(state.ready >= 3, String(state.ready))
  t.is(state.reason, 'AbortError')
  t.is(state.playing, 0)
})

test('a `play` listener that pauses rejects that `play()`', async t => {
  const { state } = await captureInChrome(t, {
    routes: {
      '/': html(`<video muted src="/hang"></video><script>
        const video = document.querySelector('video')
        video.addEventListener('play', () => video.pause(), { once: true })
        video.play().catch(error => { window.reason = error.name })
      </script>`),
      '/hang': () => {}
    },
    inspect: () => window.reason
  })
  t.is(state, 'AbortError')
})

test('a `pause` listener that plays again keeps the new `play()`', async t => {
  const { state } = await captureInChrome(t, {
    routes: {
      '/': html(`<video muted src="/hang"></video><script>
        window.results = []
        const video = document.querySelector('video')
        const play = name => video.play().catch(error => results.push(name + ':' + error.name))
        video.addEventListener('pause', () => play('second'), { once: true })
        play('first')
        video.pause()
      </script>`),
      '/hang': () => {}
    },
    inspect: () => window.results
  })
  t.deepEqual(state, ['first:AbortError'])
})

const serveAudio =
  (audio, delay = 0) =>
    ({ req, res }) => {
      const [, from = '0'] = (req.headers.range || '').match(/bytes=(\d+)-/) || []
      const body = audio.subarray(Number(from))
      setTimeout(() => {
        res.writeHead(req.headers.range ? 206 : 200, {
          'content-type': 'audio/wav',
          'accept-ranges': 'bytes',
          'content-length': body.length,
          'content-range': `bytes ${from}-${audio.length - 1}/${audio.length}`
        })
        res.end(body)
      }, delay)
    }

for (const preload of ['none', 'metadata']) {
  test(`\`play()\` loads a video that preloads ${preload}`, async t => {
    const audio = silentWav({ seconds: 600 })
    const { state } = await captureInChrome(t, {
      duration: 1500,
      routes: {
        '/': html(`<video muted preload="${preload}" src="/audio.wav"></video><script>
          ${whenLoaded(
            "document.querySelector('video').play().then(() => { window.played = true })"
          )}
        </script>`),
        '/audio.wav': serveAudio(audio)
      },
      inspect: () => window.played
    })
    t.true(state)
  })
}

for (const [name, script] of [
  ['right after its `src`', `video.src = '${WAV}'; video.pause()`],
  [
    'after adding a `source`',
    `const source = document.createElement('source'); source.src = '${WAV}'; video.append(source); video.load(); video.pause()`
  ],
  [
    'when its metadata loads',
    `video.addEventListener('loadedmetadata', () => video.pause()); video.src = '${WAV}'`
  ],
  [
    'after a new `src` while it plays',
    `video.src = '${WAV}'; ${whenLoaded(`video.src = '${WAV}#again'; video.pause()`)}`
  ]
]) {
  test(`an autoplay video paused ${name} stays paused`, async t => {
    const { state } = await captureInChrome(t, {
      duration: 1000,
      routes: {
        '/': html(
          `<video autoplay muted></video><script>const video = document.querySelector('video'); ${script}</script>`
        )
      },
      inspect: () => {
        const video = document.querySelector('video')
        return { paused: video.paused, time: video.currentTime }
      }
    })
    t.true(state.paused)
    t.true(state.time < 0.2, String(state.time))
  })
}

test('a video keeps the position set right after its new source', async t => {
  const { state } = await captureInChrome(t, {
    duration: 1500,
    routes: {
      '/': html(`<video muted src="${WAV}"></video><script>
        const video = document.querySelector('video')
        ${whenLoaded("video.src = '/slow.wav'; video.currentTime = 2; video.play()")}
      </script>`),
      '/slow.wav': serveAudio(silentWav({ seconds: 5 }), 300)
    },
    inspect: () => document.querySelector('video').currentTime
  })
  t.true(state >= 2, String(state))
})

test('playing a video that already plays sends no event and loses no time', async t => {
  const { state } = await captureInChrome(t, {
    duration: 1500,
    routes: {
      '/': html(`<video muted src="${WAV}"></video><script>
        const video = document.querySelector('video')
        window.events = { play: 0, playing: 0 }
        video.addEventListener('play', () => { events.play++ })
        video.addEventListener('playing', () => { events.playing++; video.play() })
        ${whenLoaded(
          'video.play(); window.early = events.playing; setInterval(() => video.play(), 10)'
        )}
      </script>`)
    },
    inspect: () => ({
      ...window.events,
      early: window.early,
      time: document.querySelector('video').currentTime
    })
  })
  t.true(state.time > 1, String(state.time))
  t.deepEqual({ ...state, time: 0 }, { play: 1, playing: 1, early: 0, time: 0 })
})

test('playing a video that ended starts it again', async t => {
  const short = `data:audio/wav;base64,${silentWav({ seconds: 1 }).toString('base64')}`
  const { state } = await captureInChrome(t, {
    duration: 1500,
    routes: {
      '/': html(`<video autoplay muted src="${short}"></video><script>
        window.ends = 0
        const video = document.querySelector('video')
        video.onended = () => { ends++; video.play() }
      </script>`)
    },
    inspect: () => {
      const { currentTime, ended } = document.querySelector('video')
      return { ends: window.ends, currentTime, ended }
    }
  })
  t.true(state.ends >= 1)
  t.false(state.ended)
  t.true(state.currentTime < 1, String(state.currentTime))
})

for (const [name, script] of [
  ['seeks and plays', 'video.currentTime = 2; video.play()'],
  ['seeks and plays later', 'video.currentTime = 2; setTimeout(() => video.play(), 100)'],
  [
    'sets a new source, seeks and plays',
    `video.src = '${WAV}#next'; video.currentTime = 2; video.play()`
  ]
]) {
  test(`a video that ${name} when it ends keeps that position`, async t => {
    const { state } = await captureInChrome(t, {
      duration: 1500,
      routes: {
        '/': html(`<video muted src="${WAV}"></video><script>
          const video = document.querySelector('video')
          video.addEventListener('ended', () => { window.ended = true; ${script} }, { once: true })
          ${whenLoaded('video.currentTime = 4.8; video.play()')}
        </script>`)
      },
      inspect: () => ({
        ended: window.ended,
        time: document.querySelector('video').currentTime
      })
    })
    t.true(state.ended)
    t.true(state.time > 2.2 && state.time < 4, String(state.time))
  })
}

test('a pause that beats the event of a native autoplay wins', async t => {
  const { state } = await captureInChrome(t, {
    duration: 1000,
    routes: {
      '/': html(`<video autoplay muted></video><script>
        const video = document.querySelector('video')
        const isPaused = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'paused').get
        const { port1, port2 } = new MessageChannel()
        port1.onmessage = () => {
          if (isPaused.call(video)) return port2.postMessage(0)
          video.pause()
          window.forced = true
        }
        addEventListener('DOMContentLoaded', () => {
          video.src = '${WAV}'
          port2.postMessage(0)
        })
      </script>`)
    },
    inspect: () => {
      const { paused, currentTime } = document.querySelector('video')
      return { forced: window.forced, paused, currentTime }
    }
  })
  t.true(state.forced)
  t.true(state.paused)
  t.true(state.currentTime < 0.2, String(state.currentTime))
})

test('`playing` comes before `play()` resolves', async t => {
  const { state } = await captureInChrome(t, {
    duration: 1000,
    routes: {
      '/': html(`<video muted src="${WAV}"></video><script>
        window.order = []
        const video = document.querySelector('video')
        video.addEventListener('playing', () => order.push('playing'))
        ${whenLoaded("video.play().then(() => { order.push('resolved'); video.pause() })")}
      </script>`)
    },
    inspect: () => window.order
  })
  t.deepEqual(state, ['playing', 'resolved'])
})

test('a `playing` listener that pauses still resolves that `play()`', async t => {
  const { state } = await captureInChrome(t, {
    duration: 1000,
    routes: {
      '/': html(`<video muted src="${WAV}"></video><script>
        const video = document.querySelector('video')
        video.addEventListener('playing', () => video.pause(), { once: true })
        ${whenLoaded(
          "video.play().then(() => { window.reason = 'ok' }, error => { window.reason = error.name })"
        )}
      </script>`)
    },
    inspect: () => ({
      reason: window.reason,
      paused: document.querySelector('video').paused
    })
  })
  t.is(state.reason, 'ok')
  t.true(state.paused)
})

for (const [name, restart, expected] of [
  ['reverses', 'animation.reverse()', 1],
  ['plays again', 'animation.play()', 0]
]) {
  test(`an animation that ${name} once it finished moves again`, async t => {
    const { state } = await captureInChrome(t, {
      duration: 1500,
      routes: {
        '/': html(`${BOX}<script>
          window.finishes = 0
          window.samples = []
          const animation = box.animate([{ opacity: 1 }, { opacity: 0 }], {
            duration: 400,
            fill: 'both'
          })
          animation.pause()
          animation.addEventListener('finish', () => { finishes++ })
          animation.finished.then(() => {
            ${restart}
            const sample = () => {
              samples.push(Number(getComputedStyle(box).opacity))
              requestAnimationFrame(sample)
            }
            requestAnimationFrame(sample)
          })
          ${whenLoaded('animation.play()', 0)}
        </script>`)
      },
      inspect: () => ({
        finishes: window.finishes,
        moved: window.samples.some(value => value > 0.1 && value < 0.9),
        opacity: Number(window.getComputedStyle(document.querySelector('#box')).opacity)
      })
    })
    t.true(state.moved, JSON.stringify(state))
    t.true(state.finishes <= 3, String(state.finishes))
    t.true(Math.abs(state.opacity - expected) < 0.05, String(state.opacity))
  })
}

const REPLAY_MS = 400
const SLOW_STEP_MS = 60
const FRAME_MS = 1000 / 30

const replayInChrome = (t, script) =>
  captureInChrome(t, {
    duration: 1500,
    routes: {
      '/': html(`${BOX}<script>
        const realNow = () => new Event('real').timeStamp
        const slowStep = () => {
          const until = realNow() + ${SLOW_STEP_MS}
          while (realNow() < until) {}
          requestAnimationFrame(slowStep)
        }
        window.finishes = []
        const animation = box.animate([{ opacity: 1 }, { opacity: 0 }], {
          duration: ${REPLAY_MS},
          fill: 'both'
        })
        animation.pause()
        animation.addEventListener('finish', () => { finishes.push(performance.now()) })
        const mark = () => {
          window.restartAt = performance.now()
          requestAnimationFrame(slowStep)
        }
        ${script}
        ${whenLoaded('animation.play()', 0)}
      </script>`)
    },
    inspect: () => ({
      replayMs: Math.max(...window.finishes) - window.restartAt,
      finishes: window.finishes.length,
      opacity: Number(window.getComputedStyle(document.getElementById('box')).opacity),
      playState: document.getAnimations()[0]?.playState ?? 'idle',
      heldTime: window.heldTime?.()
    })
  })

const onceFinished = code => `animation.finished.then(() => { mark(); ${code} })`
const midway = code => `{ ${whenLoaded(`mark(); ${code}`, REPLAY_MS / 2)} }`

for (const [name, script, expected = REPLAY_MS, end = {}] of [
  ['played again once it finished', onceFinished('animation.play()')],
  ['reversed once it finished', onceFinished('animation.reverse()')],
  ['rewound once it finished', onceFinished('animation.currentTime = 0')],
  ['cancelled and played again', onceFinished('animation.cancel(); animation.play()')],
  [
    'restarted by a startTime write',
    onceFinished('animation.startTime = document.timeline.currentTime')
  ],
  [
    'given a longer effect once it finished',
    onceFinished(
      `animation.effect = new KeyframeEffect(box, [{ opacity: 1 }, { opacity: 0 }], { duration: ${
        REPLAY_MS * 2
      }, fill: 'both' })`
    )
  ],
  [
    'lengthened once it finished',
    onceFinished(`animation.effect.updateTiming({ duration: ${REPLAY_MS * 2} })`)
  ],
  [
    'lengthened after it was given another effect',
    onceFinished(
      `animation.effect = new KeyframeEffect(box, [{ opacity: 1 }, { opacity: 0 }], { duration: ${REPLAY_MS}, fill: 'both' }); animation.effect.updateTiming({ duration: ${
        REPLAY_MS * 2
      } })`
    )
  ],
  ['turned around by playbackRate', onceFinished('animation.playbackRate = -1')],
  [
    'released from a zero rate it was rewound at',
    onceFinished(
      'animation.playbackRate = 0; animation.currentTime = 0; setTimeout(() => { mark(); animation.playbackRate = 1 }, 100)'
    )
  ],
  [
    'played again twice',
    onceFinished('animation.play(); animation.finished.then(() => { mark(); animation.play() })')
  ],
  [
    'played again once it was reversed to its start',
    onceFinished('animation.reverse(); animation.finished.then(() => { mark(); animation.play() })')
  ],
  [
    'played right after a seek to its end while running',
    midway(`animation.currentTime = ${REPLAY_MS} - 1e-6; animation.play()`)
  ],
  ['reversed while running', midway('animation.reverse()'), REPLAY_MS / 2, { opacity: 1 }],
  [
    'restarted by a startTime write while running',
    midway('animation.startTime = document.timeline.currentTime')
  ],
  ['sped up while running', midway('animation.updatePlaybackRate(2)'), REPLAY_MS / 4],
  ['cancelled and played again while running', midway('animation.cancel(); animation.play()')],
  [
    'told to play on every tick while it runs',
    `{ ${whenLoaded(
      'mark(); const ticking = setInterval(() => animation.playState === "finished" ? clearInterval(ticking) : animation.play(), 4)',
      0
    )} }`
  ],
  [
    'given a rate the browser refuses',
    midway('try { animation.playbackRate = NaN } catch (_) {}'),
    REPLAY_MS / 2
  ]
]) {
  test(`an animation ${name} ends on the capture clock, not the wall clock`, async t => {
    const { state } = await replayInChrome(t, script)
    t.true(Math.abs(state.replayMs - expected) <= 2 * FRAME_MS, JSON.stringify(state))
    t.deepEqual({ ...state, ...end }, state)
  })
}

const countReads = `
  let reads = 0
  const computedTiming = animation.effect.getComputedTiming
  animation.effect.getComputedTiming = function () {
    reads++
    return computedTiming.apply(this)
  }
  window.heldTime = () => reads
`
const KEYFRAMES = '[{ opacity: 1 }, { opacity: 0 }]'

test('a cancelled animation given a new rate is left out of the clock', async t => {
  const { state } = await replayInChrome(
    t,
    onceFinished(
      `animation.cancel(); setTimeout(() => { ${countReads}; animation.playbackRate = 2; reads = 0 }, 100)`
    )
  )
  t.is(state.heldTime, 0)
})

for (const [name, adopt] of [
  ['left unused', ''],
  [
    'moved to another animation',
    `const other = box.animate(${KEYFRAMES}, ${REPLAY_MS}); other.effect = moved;`
  ]
]) {
  test(`retiming an effect ${name} leaves its former animation alone`, async t => {
    const { state } = await replayInChrome(
      t,
      onceFinished(`
        const moved = animation.effect
        animation.effect = new KeyframeEffect(box, ${KEYFRAMES}, { duration: ${
        REPLAY_MS * 2
      }, fill: 'both' })
        ${adopt}
        ${countReads}
        moved.updateTiming({ duration: ${REPLAY_MS * 3} })
        const readByRetiming = reads
        window.heldTime = () => readByRetiming
      `)
    )
    t.is(state.heldTime, 0)
  })
}

for (const [name, script, expected] of [
  ['sought to the end it already reached', onceFinished(`animation.currentTime = ${REPLAY_MS}`), 1],
  [
    'sought to the start it reversed to',
    onceFinished(
      'animation.reverse(); animation.finished.then(() => { animation.currentTime = 0 })'
    ),
    2
  ],
  [
    'sought within a rounding error of its end',
    onceFinished(`animation.currentTime = ${REPLAY_MS} - 1e-6`),
    1
  ],
  ['finished by the page', midway('animation.finish()'), 1],
  ['sought to its end while running', midway(`animation.currentTime = ${REPLAY_MS}`), 1]
]) {
  test(`an animation ${name} does not finish again`, async t => {
    const { state } = await replayInChrome(t, script)
    t.is(state.finishes, expected, JSON.stringify(state))
  })
}

test('a rate change between two frames keeps the time already played', async t => {
  const { state } = await replayInChrome(
    t,
    `{ ${whenLoaded('mark(); animation.playbackRate = 0', (REPLAY_MS + FRAME_MS) / 2)} }
    window.heldTime = () => animation.currentTime`
  )
  t.true(Math.abs(state.heldTime - (REPLAY_MS + FRAME_MS) / 2) <= 2, JSON.stringify(state))
})

for (const [name, on, call] of [
  ['finished', onceFinished, 'animation.play()'],
  ['running', midway, 'animation.playbackRate = 2']
]) {
  test(`a ${name} animation stripped of its effect takes a mutation without throwing`, async t => {
    const { state } = await replayInChrome(
      t,
      `${on(
        `try { animation.effect = null; ${call} } catch (error) { window.thrown = error.message }`
      )}
      window.heldTime = () => window.thrown ?? 'nothing'`
    )
    t.is(state.heldTime, 'nothing')
  })
}

test('an animation handed the same effect many times still takes a new timing', async t => {
  const { state } = await replayInChrome(
    t,
    `${onceFinished(
      'try { for (let index = 0; index < 20000; index++) animation.effect = animation.effect; animation.effect.updateTiming({ duration: 800 }) } catch (error) { window.thrown = error.message }'
    )}
    window.heldTime = () => window.thrown ?? 'nothing'`
  )
  t.is(state.heldTime, 'nothing')
})

for (const [name, script] of [
  [
    'finished',
    onceFinished('animation.cancel(); setTimeout(() => { animation.playbackRate = -1 }, 100)')
  ],
  ['running', midway('animation.cancel(); animation.playbackRate = -1')],
  ['running, sped up,', midway('animation.cancel(); animation.playbackRate = 2')]
]) {
  test(`a cancelled ${name} animation given a new rate stays cancelled`, async t => {
    const { state } = await replayInChrome(t, script)
    t.like(state, { playState: 'idle', opacity: 1 }, JSON.stringify(state))
  })
}

test('a video taken out of the page stops where it was', async t => {
  const { state } = await captureInChrome(t, {
    duration: 1500,
    routes: {
      '/': html(`<video autoplay muted src="${WAV}"></video><script>
        const video = document.querySelector('video')
        window.video = video
        ${whenLoaded('window.atRemoval = video.currentTime; video.remove()', 300)}
      </script>`)
    },
    inspect: () => ({ atRemoval: window.atRemoval, time: window.video.currentTime })
  })
  t.true(state.atRemoval > 0.2, JSON.stringify(state))
  t.true(state.time - state.atRemoval < 0.3, JSON.stringify(state))
})

test('loading again rejects the `play()` that was waiting', async t => {
  const { state } = await captureInChrome(t, {
    duration: 1500,
    routes: {
      '/': html(`<video muted preload="none" src="/slow.wav"></video><script>
        const video = document.querySelector('video')
        ${whenLoaded(`
          const played = video.play()
          played.then(() => { window.reason = 'ok' }, error => { window.reason = error.name })
          video.load()
        `)}
      </script>`),
      '/slow.wav': serveAudio(silentWav({ seconds: 5 }), 5000)
    },
    inspect: () => window.reason
  })
  t.is(state, 'AbortError')
})

test('a new source rejects the `play()` that was waiting', async t => {
  const { state } = await captureInChrome(t, {
    duration: 1500,
    routes: {
      '/': html(`<video muted preload="none" src="/slow.wav"></video><script>
        const video = document.querySelector('video')
        ${whenLoaded(`
          const played = video.play()
          played.then(() => { window.reason = 'ok' }, error => { window.reason = error.name })
          video.src = '${WAV}'
        `)}
      </script>`),
      '/slow.wav': serveAudio(silentWav({ seconds: 5 }), 5000)
    },
    inspect: () => window.reason
  })
  t.is(state, 'AbortError')
})

test('a `play()` after the new source is the one that runs', async t => {
  const { state } = await captureInChrome(t, {
    duration: 1500,
    routes: {
      '/': html(`<video muted src="${WAV}"></video><script>
        const video = document.querySelector('video')
        ${whenLoaded(`
          video.src = '${WAV}#next'
          video.play().then(() => { window.reason = 'ok' }, error => { window.reason = error.name })
        `)}
      </script>`)
    },
    inspect: () => ({
      reason: window.reason,
      time: document.querySelector('video').currentTime
    })
  })
  t.is(state.reason, 'ok')
  t.true(state.time > 0.4, JSON.stringify(state))
})

test('a play announced before a new load does not resolve the next one', async t => {
  const { state } = await captureInChrome(t, {
    duration: 1000,
    routes: {
      '/': html(`<video muted src="${WAV}"></video><script>
        const video = document.querySelector('video')
        ${whenLoaded(`
          window.ready = video.readyState
          const first = video.play()
          first.then(() => { window.first = 'ok' }, error => { window.first = error.name })
          video.src = '/hang'
          const second = video.play()
          second.then(() => { window.second = 'ok' }, error => { window.second = error.name })
        `)}
      </script>`),
      '/hang': () => {}
    },
    inspect: () => ({
      ready: window.ready,
      first: window.first,
      second: window.second || 'pending'
    })
  })
  t.true(state.ready >= 3, String(state.ready))
  t.is(state.first, 'AbortError')
  t.is(state.second, 'pending')
})

test('a play announced before load() does not play the next one early', async t => {
  const audio = silentWav({ seconds: 5 })
  const { state } = await captureInChrome(t, {
    duration: 1500,
    routes: {
      '/': html(`<video muted></video><script>
        const video = document.querySelector('video')
        video.src = '/clip.wav'
        video.oncanplay = () => {
          if (window.started) return
          window.started = true
          window.ready = video.readyState
          window.trace = []
          const note = label => window.trace.push(label + ':' + video.readyState)
          video.addEventListener('playing', () => note('playing'))
          const first = video.play()
          first.then(() => note('first-ok'), error => note('first-' + error.name))
          video.load()
          const second = video.play()
          second.then(() => note('second-ok'), error => note('second-' + error.name))
        }
      </script>`),
      '/clip.wav': serveAudio(audio)
    },
    inspect: () => ({ ready: window.ready, trace: window.trace })
  })
  t.true(state.ready >= 3, String(state.ready))
  t.true(state.trace.some(item => item.startsWith('first-AbortError')))
  t.false(state.trace.some(item => item.startsWith('playing')))
  t.true(state.trace.some(item => Number(item.split(':')[1]) >= 3 && item.startsWith('second-ok')))
})

test('a play after a cancelled announcement still resolves once the new source can play', async t => {
  const { state } = await captureInChrome(t, {
    duration: 1500,
    routes: {
      '/': html(`<video muted src="${WAV}"></video><script>
        const video = document.querySelector('video')
        ${whenLoaded(`
          window.ready = video.readyState
          const first = video.play()
          first.then(() => { window.first = 'ok' }, error => { window.first = error.name })
          video.src = '${WAV}#next'
          const second = video.play()
          second.then(() => { window.second = 'ok' }, error => { window.second = error.name })
        `)}
      </script>`)
    },
    inspect: () => ({
      ready: window.ready,
      first: window.first,
      second: window.second || 'pending',
      time: document.querySelector('video').currentTime
    })
  })
  t.true(state.ready >= 3, String(state.ready))
  t.is(state.first, 'AbortError')
  t.is(state.second, 'ok')
  t.true(state.time > 0.4, JSON.stringify(state))
})

test('a video moved in the page keeps playing', async t => {
  const { state } = await captureInChrome(t, {
    duration: 1500,
    routes: {
      '/': html(`<div id="to"></div><video autoplay muted src="${WAV}"></video><script>
        const video = document.querySelector('video')
        ${whenLoaded('window.movedAt = video.currentTime; to.append(video)', 300)}
      </script>`)
    },
    inspect: () => document.querySelector('video').currentTime - window.movedAt
  })
  t.true(state > 0.5, String(state))
})

test('a caller that handles dialogs decides what to answer', async t => {
  const browserless = await getBrowserContext(t)
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(html(`<script>${whenLoaded("window.answer = confirm('sure?')")}</script>`))
  })
  const run = browserless.withPage((page, goto) => async () => {
    const loadedGoto = Object.assign(async (...args) => {
      const result = await goto(...args)
      page.on('dialog', async dialog => {
        await new Promise(resolve => setTimeout(resolve, 20))
        await dialog.accept()
      })
      await page.evaluate(() => {
        window.loaded = true
      })
      return result
    }, goto)
    await createFramesCapture({ goto: loadedGoto })(page)(url, {
      duration: 500,
      fps: 30,
      viewport: { width: 320, height: 240, deviceScaleFactor: 1 },
      ffmpegPath: test.ffmpegPath
    })
    return page.evaluate(() => window.answer)
  })
  t.true(await run())
})

test('an abort wins while the page does not answer and goto waits', async t => {
  const controller = new AbortController()
  const reason = new Error('over budget')
  const page = createPage()
  page.mainFrame().evaluate = () => {
    setImmediate(() => controller.abort(reason))
    return new Promise(() => {})
  }
  const capture = createFramesCapture({ goto: createGoto(() => new Promise(() => {})) })
  const error = await t.throwsAsync(() =>
    rejectIfRunning(
      capture(page)('https://example.com', {
        duration: 100,
        fps: 30,
        signal: controller.signal,
        ffmpegPath: test.ffmpegPath
      }),
      1000
    )
  )
  t.is(error, reason)
})

test('a video that changes its source starts the new one at zero', async t => {
  const { state } = await captureInChrome(t, {
    duration: 1500,
    routes: {
      '/': html(`<video autoplay muted src="${WAV}"></video><script>
        const video = document.querySelector('video')
        ${whenLoaded(`video.src = '${WAV}#again'; window.changedAt = performance.now()`, 800)}
      </script>`)
    },
    inspect: () => ({
      time: document.querySelector('video').currentTime * 1000,
      elapsed: performance.now() - window.changedAt
    })
  })
  t.true(state.time > 0 && state.time <= state.elapsed + 50, JSON.stringify(state))
})

test.serial('an abort leaves no frame timer behind', async t => {
  const frameTimeout = 54321
  const timers = new Set()
  const { setTimeout: realSetTimeout, clearTimeout: realClearTimeout } = globalThis
  globalThis.setTimeout = (callback, ms, ...args) => {
    const timer = realSetTimeout(callback, ms, ...args)
    if (ms === frameTimeout) timers.add(timer)
    return timer
  }
  globalThis.clearTimeout = timer => {
    timers.delete(timer)
    return realClearTimeout(timer)
  }
  t.teardown(() => {
    Object.assign(globalThis, {
      setTimeout: realSetTimeout,
      clearTimeout: realClearTimeout
    })
    for (const timer of timers) realClearTimeout(timer)
  })
  const controller = new AbortController()
  const reason = new Error('over budget')
  const page = createPage({
    renders: () => {
      setImmediate(() => controller.abort(reason))
      return false
    }
  })
  const capture = createFramesCapture({ goto: createGoto() })
  const error = await t.throwsAsync(() =>
    rejectIfRunning(
      capture(page)('https://example.com', {
        duration: 100,
        fps: 30,
        frameTimeout,
        signal: controller.signal,
        ffmpegPath: test.ffmpegPath
      }),
      2000
    )
  )
  t.is(error, reason)
  t.is(timers.size, 0)
})

for (const [name, script] of [
  ['`src` set later', `addEventListener('DOMContentLoaded', () => { video.src = '${WAV}' })`],
  [
    'a `source` added later',
    `const source = document.createElement('source'); source.src = '${WAV}'; video.append(source); video.load()`
  ],
  ['`src` set mid-capture', whenLoaded(`video.src = '${WAV}'`, 50)],
  [
    '`src` changed while it plays',
    `video.src = '${WAV}'; ${whenLoaded(`video.src = '${WAV}#again'`, 50)}`
  ]
]) {
  test(`an autoplay video with ${name} plays`, async t => {
    const { frames, state } = await captureInChrome(t, {
      duration: 1500,
      routes: {
        '/': html(
          `<video autoplay muted></video><script>const video = document.querySelector('video'); ${script}</script>`
        )
      },
      inspect: () => {
        const video = document.querySelector('video')
        return { time: video.currentTime, paused: video.paused }
      }
    })
    t.is(frames, 45)
    t.false(state.paused)
    t.true(state.time > 0.5, String(state.time))
  })
}

test('an animation that becomes driven by scroll follows it, and back', async t => {
  const { frames, state } = await captureInChrome(t, {
    duration: 1500,
    routes: {
      '/': html(`<style>
        @keyframes fade { from { opacity: 1 } to { opacity: 0 } }
        .fade { animation: fade 5s linear }
        .fade.driven { animation-timeline: scroll() }
      </style><div id="stays" class="fade">a</div><div id="returns" class="fade">b</div>
      <div style="height:2000px"></div>
      <script>${whenLoaded(`
        stays.classList.add('driven')
        returns.classList.add('driven')
        scrollTo(0, document.documentElement.scrollHeight)
        setTimeout(() => {
          returns.classList.remove('driven')
          requestAnimationFrame(() => {
            window.before = returns.getAnimations()[0].currentTime
          })
        }, 200)
      `)}</script>`)
    },
    inspect: () => ({
      opacity: window.getComputedStyle(document.querySelector('#stays')).opacity,
      before: window.before,
      after: document.querySelector('#returns').getAnimations()[0]?.currentTime,
      nativeRate: document.querySelector('#returns').getAnimations()[0]?._timeweb_oldPlaybackRate
    })
  })
  t.is(frames, 45)
  t.is(state.opacity, '0')
  t.true(typeof state.before === 'number')
  t.true(state.after - state.before > 300, JSON.stringify(state))
  t.is(state.nativeRate, 0)
})

test('a scroll-driven animation told to play keeps following the scroll', async t => {
  const { state } = await captureInChrome(t, {
    duration: 1500,
    routes: {
      '/': html(`<style>
        @keyframes fade { from { opacity: 1 } to { opacity: 0 } }
        .fade { animation: fade 5s linear }
        .fade.driven { animation-timeline: scroll() }
      </style><div id="stays" class="fade">a</div><div style="height:2000px"></div>
      <script>${whenLoaded(`
        stays.classList.add('driven')
        setTimeout(() => {
          stays.getAnimations()[0].play()
          setTimeout(() => scrollTo(0, document.documentElement.scrollHeight), 100)
        }, 100)
      `)}</script>`)
    },
    inspect: () => window.getComputedStyle(document.querySelector('#stays')).opacity
  })
  t.is(state, '0')
})

for (const [name, change] of [
  [
    'set while it followed the scroll',
    "returns.getAnimations()[0].updatePlaybackRate(3); returns.classList.remove('driven')"
  ],
  [
    'set as it left the scroll',
    "returns.classList.remove('driven'); returns.getAnimations()[0].updatePlaybackRate(3)"
  ]
]) {
  test(`a scroll-driven animation keeps a rate ${name}`, async t => {
    const { state } = await captureInChrome(t, {
      duration: 1500,
      routes: {
        '/': html(`<style>
        @keyframes fade { from { opacity: 1 } to { opacity: 0 } }
        .fade { animation: fade 5s linear }
        .fade.driven { animation-timeline: scroll() }
      </style><div id="returns" class="fade">b</div><div style="height:2000px"></div>
      <script>${whenLoaded(`
        const current = () => returns.getAnimations()[0].currentTime
        returns.classList.add('driven')
        setTimeout(() => {
          ${change}
          setTimeout(() => {
            window.before = current()
            setTimeout(() => { window.after = current() }, 200)
          }, 100)
        }, 100)
      `)}</script>`)
      },
      inspect: () => window.after - window.before
    })
    t.true(Math.abs(state - 600) <= 100, String(state))
  })
}

test('a scroll-driven animation keeps a playback rate of zero', async t => {
  const { state } = await captureInChrome(t, {
    duration: 1500,
    routes: {
      '/': html(`<style>
        @keyframes fade { from { opacity: 1 } to { opacity: 0 } }
        .fade { animation: fade 5s linear }
        .fade.driven { animation-timeline: scroll() }
      </style><div id="stays" class="fade">a</div><div style="height:2000px"></div>
      <script>${whenLoaded(`
        stays.classList.add('driven')
        const max = document.documentElement.scrollHeight - innerHeight
        setTimeout(() => {
          const animation = stays.getAnimations()[0]
          window.engaged = animation._timeweb_oldPlaybackRate
          scrollTo(0, max / 2)
          const time = () => {
            const value = animation.currentTime
            return value && typeof value.value === 'number' ? value.value : Number(value)
          }
          setTimeout(() => {
            window.before = time()
            animation.playbackRate = 0
            window.afterRate = time()
            window.nativeRate = animation._timeweb_oldPlaybackRate
            scrollTo(0, max)
            setTimeout(() => {
              window.after = time()
            }, 100)
          }, 100)
        }, 200)
      `)}</script>`)
    },
    inspect: () => ({
      engaged: window.engaged,
      nativeRate: window.nativeRate,
      before: window.before,
      afterRate: window.afterRate,
      after: window.after
    })
  })
  t.is(state.engaged, 1)
  t.true(state.before > 10, JSON.stringify(state))
  t.is(state.afterRate, state.before)
  t.is(state.nativeRate, 0)
  t.is(state.after, state.before)
})

test('a playback rate outside scroll mode leaves the native rate alone', async t => {
  const { state } = await captureInChrome(t, {
    duration: 800,
    routes: {
      '/': html(`<style>
        @keyframes fade { from { opacity: 1 } to { opacity: 0 } }
        .fade { animation: fade 5s linear }
      </style><div id="box" class="fade">a</div>
      <script>${whenLoaded(`
        const animation = box.getAnimations()[0]
        animation.playbackRate = 2
        window.nativeRate = animation._timeweb_oldPlaybackRate
      `)}</script>`)
    },
    inspect: () => window.nativeRate
  })
  t.is(state, 0)
})

test('delays, dates and unknown elements work as in a browser', async t => {
  const { state } = await captureInChrome(t, {
    routes: {
      '/': html(`<script>
        window.ticks = 0
        setInterval(() => ticks++, '50')
        window.text = typeof Date()
        window.isDate = new Date() instanceof Date && new Date(2020, 1).getFullYear() === 2020
        document.body.append(document.createElement('svg'))
        window.finished = true
      </script>`)
    },
    inspect: () => {
      const { ticks, text, isDate, finished } = window
      return { ticks, text, isDate, finished }
    }
  })
  t.true(state.ticks >= 8, String(state.ticks))
  t.deepEqual({ ...state, ticks: 0 }, { ticks: 0, text: 'string', isDate: true, finished: true })
})

for (const [name, code, answer] of [
  ['alert', 'alert(1)', undefined],
  ['confirm', 'window.answer = confirm("sure?")', false],
  ['prompt', 'window.answer = prompt("name?")', null]
]) {
  test(`a page that calls ${name} goes on`, async t => {
    const { frames, elapsed, state } = await captureInChrome(t, {
      routes: { '/': html(`<script>${whenLoaded(`${code}; window.after = true`)}</script>`) },
      inspect: () => ({ after: window.after, answer: window.answer })
    })
    t.is(frames, 15)
    t.true(state.after)
    t.is(state.answer, answer)
    t.true(elapsed < 5000, String(elapsed))
  })
}

test('an animation that refuses its time only stops itself', async t => {
  const { frames, state } = await captureInChrome(t, {
    routes: {
      '/': html(`${BOX}<svg></svg><iframe srcdoc="<div id=d>x</div><script>
        const a = d.animate({ opacity: [0, 1] }, 5000); setTimeout(() => { a.effect = null }, 50)
      </script>"></iframe><script>
        window.drawn = 0
        const draw = () => { drawn++; requestAnimationFrame(draw) }
        requestAnimationFrame(draw)
        const broken = box.animate({ opacity: [0, 1] }, 5000)
        const svg = document.querySelector('svg')
        ${whenLoaded('broken.effect = null; try { svg.setCurrentTime(NaN) } catch (_) {}')}
      </script>`)
    },
    inspect: () => window.drawn
  })
  t.is(frames, 15)
  t.true(state >= 14, String(state))
})

const captureStuckPage = async (t, routes) => {
  const browserless = await getBrowserContext(t)
  const url = await runServer(t, ({ req, res }) => {
    const route = routes[new URL(req.url, 'http://localhost').pathname]
    if (typeof route !== 'string') return route?.({ req, res })
    res.setHeader('content-type', 'text/html')
    res.end(route)
  })
  const startedAt = Date.now()
  const run = browserless.withPage((page, goto) => async () => {
    const loadedGoto = Object.assign(async (...args) => {
      const result = await goto(...args)
      await page.evaluate(() => {
        window.loaded = true
      })
      return result
    }, goto)
    const stream = await createFramesCapture({ goto: loadedGoto })(page)(url, {
      duration: 1000,
      fps: 30,
      frameTimeout: 1000,
      viewport: { width: 320, height: 240, deviceScaleFactor: 1 },
      ffmpegPath: test.ffmpegPath
    })
    return { frames: jpegSizes(stream).length, elapsed: Date.now() - startedAt }
  })
  return run()
}

const leave = `<h1>first</h1><script>${whenLoaded("location.href = '/next'")}</script>`

for (const [name, next] of [
  ['never answers', () => {}],
  ['never finishes its styles', '<!doctype html><link rel="stylesheet" href="/hang"><h1>next</h1>']
]) {
  test(`a page that leaves for one that ${name} keeps its last frame`, async t => {
    const { frames, elapsed } = await captureStuckPage(t, {
      '/': html(leave),
      '/next': next,
      '/hang': () => {}
    })
    t.is(frames, 30)
    t.true(elapsed < 12000, String(elapsed))
  })
}

test('a page that stops answering keeps its last frame, without waiting for each one', async t => {
  const page = createPage({ renders: screenshot => screenshot < 1 })
  const capture = createFramesCapture({ goto: createGoto() })
  const startedAt = Date.now()
  const stream = await capture(page)('https://example.com', {
    duration: 1000,
    fps: 30,
    frameTimeout: 200,
    ffmpegPath: test.ffmpegPath
  })
  t.is(stream.toString('latin1').split('frame-0').length - 1, 30)
  t.true(Date.now() - startedAt < 2000)
})

test('removing the injected script never holds the result', async t => {
  const page = createPage()
  page.removeScriptToEvaluateOnNewDocument = () => new Promise(() => {})
  const capture = createFramesCapture({ goto: createGoto() })
  const stream = await rejectIfRunning(
    capture(page)('https://example.com', {
      duration: 100,
      fps: 30,
      ffmpegPath: test.ffmpegPath
    }),
    4000
  )
  t.deepEqual(stream, expectedStream({ frames: 3, fps: 30 }))
})

test('an iframe removed during the clip does not restart the clock', async t => {
  const removed = {
    evaluate: () => {
      throw new Error("Attempted to use detached Frame 'child'.")
    }
  }
  const page = createPage({ childFrames: [removed] })
  const capture = createFramesCapture({ goto: createGoto() })
  await capture(page)('https://example.com', {
    duration: 100,
    fps: 30,
    ffmpegPath: test.ffmpegPath
  })
  t.deepEqual(page.virtualTimes, [0, 1000 / 30, 2000 / 30])
})
