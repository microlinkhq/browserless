'use strict'

const fs = require('fs/promises')
const os = require('os')
const path = require('path')
const { spawn } = require('child_process')
const { once } = require('events')
const { default: test } = require('ava')

const createScreenshotCapture = require('../src/screenshot')
const { createGoto, createPage } = require('./helpers/capture')
const { writeHeader } = require('../src/recorder/ebml')
const { MAX_TIMER_MS } = require('../src/constants')

const URL = 'https://example.com'
const FRAME = Buffer.from('jpeg')
const SLOW_FRAME = Buffer.from('slow-frame')

const FRAME_GONE_MESSAGES = [
  'Execution context was destroyed, most likely because of a navigation.',
  'Execution context is not available in detached frame or worker "https://example.com"',
  'Frame was detached',
  "Attempted to use detached Frame 'abc'",
  'Protocol error (Page.captureScreenshot): Not attached to an active page'
]

test.before(async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'capture-screenshot-'))
  test.ffmpegPath = path.join(dir, 'ffmpeg')
  await fs.writeFile(test.ffmpegPath, '#!/bin/sh\nexec cat\n', { mode: 0o755 })
})

const createShootingPage = shoot => {
  const page = createPage()
  let calls = 0
  page._client = () => ({
    send: async (method, params) => {
      if (method !== 'Page.captureScreenshot') throw new Error(`Unexpected ${method}`)
      const frame = await shoot(calls++, params)
      return { data: frame.toString('base64') }
    }
  })
  return page
}

const delayed = (ms, value) => new Promise(resolve => setTimeout(resolve, ms, value))

const capture = (page, opts) =>
  createScreenshotCapture({ goto: createGoto() })(page)(URL, {
    duration: 300,
    fps: 20,
    ffmpegPath: test.ffmpegPath,
    ...opts
  })

test('frames are jpeg screenshots taken for speed at the requested quality', async t => {
  const requests = []
  const page = createShootingPage((call, params) => {
    requests.push(params)
    return FRAME
  })
  await capture(page, { quality: 42 })
  t.deepEqual(requests[0], { format: 'jpeg', quality: 42, optimizeForSpeed: true })
})

for (const [deviceScaleFactor, size] of [
  [undefined, [1280, 800]],
  [0, [1280, 800]],
  [0.5, [640, 400]],
  [1, [1280, 800]],
  [2, [2560, 1600]]
]) {
  test(`sizes the video at device pixels at ${deviceScaleFactor}x`, async t => {
    const viewport = { width: 1280, height: 800, deviceScaleFactor }
    const goto = createGoto(undefined, { device: { viewport } })
    const page = createShootingPage(() => FRAME)
    const video = await createScreenshotCapture({ goto })(page)(URL, {
      duration: 100,
      fps: 20,
      ffmpegPath: test.ffmpegPath
    })
    const header = writeHeader(...size)
    t.true(video.subarray(0, header.length).equals(header))
  })
}

test('a frame interval longer than a timer can hold takes one frame and waits', async t => {
  let shots = 0
  const page = createShootingPage(() => {
    shots++
    return delayed(20, SLOW_FRAME)
  })
  const video = await capture(page, { fps: 1000 / (MAX_TIMER_MS + 1) / 4 })
  t.true(video.includes(SLOW_FRAME))
  t.is(shots, 1)
})

const writeEncoder = async (name, script) => {
  const encoderPath = path.join(path.dirname(test.ffmpegPath), name)
  await fs.writeFile(encoderPath, `#!/bin/sh\n${script}\n`, { mode: 0o755 })
  return encoderPath
}

const writeHangingEncoder = name => writeEncoder(name, 'exec sleep 30')

const settlesWithin = async (work, ms) => {
  const startedAt = Date.now()
  await work.catch(error => error)
  return Date.now() - startedAt < ms
}

test('a failed navigation does not wait for an encoder that does not exit', async t => {
  const hang = await writeHangingEncoder('hang')
  const goto = createGoto(() => {
    throw new Error('navigation failed')
  })
  const work = createScreenshotCapture({ goto })(createShootingPage(() => FRAME))(URL, {
    duration: 100,
    fps: 20,
    ffmpegPath: hang
  })
  t.true(await settlesWithin(work, 2000))
  await t.throwsAsync(work, { message: 'navigation failed' })
})

test('an encoder that takes over a second to finish still delivers the video', async t => {
  const lingering = await writeEncoder('lingering', 'cat\nexec sleep 1.2')
  const video = await capture(
    createShootingPage(() => FRAME),
    { ffmpegPath: lingering }
  )
  t.true(video.includes(FRAME))
})

const LARGE_FRAME = Buffer.alloc(512 * 1024)

const DEADLINE_SPEEDUP = 20

test('an encoder that stops reading fails the capture instead of crashing the process', async t => {
  const hang = await writeHangingEncoder('hang-reading')
  const script = `
    const realSetTimeout = globalThis.setTimeout
    globalThis.setTimeout = (fn, ms, ...args) => realSetTimeout(fn, ms > 5000 ? ms / ${DEADLINE_SPEEDUP} : ms, ...args)
    const createScreenshotCapture = require(${JSON.stringify(
      path.join(__dirname, '..', 'src', 'screenshot')
    )})
    const { createGoto, createPage } = require(${JSON.stringify(
      path.join(__dirname, 'helpers', 'capture')
    )})
    const page = createPage()
    const data = Buffer.alloc(${LARGE_FRAME.length}).toString('base64')
    page._client = () => ({ send: async () => ({ data }) })
    createScreenshotCapture({ goto: createGoto() })(page)('${URL}', {
      duration: 300,
      fps: 20,
      ffmpegPath: ${JSON.stringify(hang)}
    }).catch(error => console.log(error.message))
  `
  const child = spawn(process.execPath, ['-e', script], { stdio: ['ignore', 'pipe', 'inherit'] })
  let stdout = ''
  child.stdout.on('data', chunk => (stdout += chunk))
  const stillAlive = setTimeout(() => child.kill(), 10_000)
  const [code] = await once(child, 'exit')
  clearTimeout(stillAlive)
  t.is(code, 0)
  t.is(stdout.trim(), 'ffmpeg did not finish within 10600ms')
})

test('a screenshot that never answers does not hold the end of a long-interval capture', async t => {
  const page = createShootingPage(() => new Promise(() => {}))
  const work = capture(page, { fps: 1000 / (MAX_TIMER_MS + 1) / 4 })
  t.true(await settlesWithin(work, 2000))
})

test('a navigation that fails after the recording does not wait for an encoder that does not exit', async t => {
  const hang = await writeHangingEncoder('hang-late')
  const goto = createGoto(
    () => new Promise((_resolve, reject) => setTimeout(reject, 300, new Error('navigation failed')))
  )
  const work = createScreenshotCapture({ goto })(createShootingPage(() => FRAME))(URL, {
    duration: 100,
    fps: 20,
    ffmpegPath: hang
  })
  t.true(await settlesWithin(work, 2500))
  await t.throwsAsync(work, { message: 'navigation failed' })
})

test('a failed navigation does not wait for a flush the encoder does not read', async t => {
  const hang = await writeHangingEncoder('hang-flush')
  const goto = createGoto(() => {
    throw new Error('navigation failed')
  })
  const work = createScreenshotCapture({ goto })(createShootingPage(() => LARGE_FRAME))(URL, {
    duration: 100,
    fps: 20,
    ffmpegPath: hang
  })
  t.true(await settlesWithin(work, 2500))
  await t.throwsAsync(work, { message: 'navigation failed' })
})

test('a fractional quality is rounded, as chrome only takes an integer', async t => {
  const requests = []
  const page = createShootingPage((call, params) => {
    requests.push(params)
    return FRAME
  })
  await capture(page, { quality: 42.5 })
  t.is(requests[0].quality, 43)
})

test('a frame error that is not a navigation fails the capture once it stops', async t => {
  const unhandled = []
  const onUnhandledRejection = error => unhandled.push(error)
  process.on('unhandledRejection', onUnhandledRejection)
  t.teardown(() => process.off('unhandledRejection', onUnhandledRejection))
  const targetClosed = new Error('Protocol error (Page.captureScreenshot): Target closed')
  const page = createShootingPage(call => (call < 2 ? FRAME : Promise.reject(targetClosed)))
  const error = await t.throwsAsync(capture(page))
  t.is(error, targetClosed)
  t.deepEqual(unhandled, [])
})

for (const message of FRAME_GONE_MESSAGES) {
  test(`a frame lost to a navigation is skipped: ${message}`, async t => {
    const gone = new Error(message)
    const page = createShootingPage(call => (call === 1 ? Promise.reject(gone) : FRAME))
    const video = await capture(page)
    t.true(video.length > 0)
  })
}

test('a stalled frame is skipped and later frames still arrive', async t => {
  let framesAfterStall = 0
  const page = createShootingPage(call => {
    if (call === 1) return new Promise(() => {})
    if (call > 1) framesAfterStall++
    return FRAME
  })
  const startedAt = Date.now()
  const video = await capture(page, { duration: 1500 })
  t.true(video.length > 0)
  t.true(framesAfterStall > 0)
  t.true(Date.now() - startedAt < 5000)
})

test('a frame slower than four intervals but within a second is kept', async t => {
  const page = createShootingPage(call =>
    delayed(call === 0 ? 300 : 60, call === 0 ? SLOW_FRAME : FRAME)
  )
  const video = await capture(page, { duration: 600 })
  t.true(video.includes(SLOW_FRAME))
})

test('at a low fps a frame within four intervals is kept', async t => {
  const page = createShootingPage(call =>
    delayed(call === 0 ? 1500 : 1000, call === 0 ? SLOW_FRAME : FRAME)
  )
  const video = await capture(page, { duration: 3000, fps: 1 })
  t.true(video.includes(SLOW_FRAME))
})
