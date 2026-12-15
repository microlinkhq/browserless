'use strict'

const fs = require('fs/promises')
const path = require('path')
const os = require('os')
const { spawn } = require('child_process')
const { once } = require('events')
const { WebSocket } = require('ws')
const { default: test } = require('ava')

const createCapture = require('..')
const { MAX_TIMER_MS } = require('../src/constants')
const {
  DEFAULT_DEVICE,
  createBrowser,
  createGoto,
  createPage,
  deferred
} = require('./helpers/capture')

const DURATION = 100

const record = async (page, opts, goto = createGoto()) =>
  createCapture({ goto })(page)('https://example.com', { duration: DURATION, ...opts })

const recordWithSettings = async (opts, { goto, targetId, ...browserOpts } = {}) => {
  let settings
  const page = createPage({
    browser: createBrowser({ ...browserOpts, onStart: payload => (settings = payload) }),
    targetId
  })
  await record(page, opts, goto)
  return settings
}

test('returns the video the extension streamed', async t => {
  const gotoCalls = []
  const page = createPage()
  const goto = createGoto((_page, opts) => gotoCalls.push(opts))

  const buffer = await record(page, { audio: false, video: true }, goto)

  t.deepEqual(buffer, Buffer.from('ab'))
  t.is(gotoCalls.length, 1)
  t.is(gotoCalls[0].url, 'https://example.com')
})

test('ignores a client that connects with another recording index', async t => {
  const strayClient = async ({ port, index }) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/?index=${index + 1}`)
    await once(socket, 'open')
    socket.send('foreign')
    socket.close()
    await once(socket, 'close')
  }

  const buffer = await record(createPage({ browser: createBrowser({ onStart: strayClient }) }))

  t.deepEqual(buffer, Buffer.from('ab'))
})

test('stops the recording once the capture ends', async t => {
  const browser = createBrowser()
  await record(createPage({ browser }))
  t.is(browser.stops.length, 1)
})

test('writes the video to `path` and returns the same buffer', async t => {
  const outputPath = path.join(os.tmpdir(), `browserless-capture-${process.pid}-${Date.now()}.webm`)
  t.teardown(() => fs.rm(outputPath, { force: true }))

  const buffer = await record(
    createPage({ browser: createBrowser({ chunks: [Buffer.from('chunk-1')] }) }),
    {
      path: outputPath
    }
  )

  t.deepEqual(buffer, Buffer.from('chunk-1'))
  t.deepEqual(await fs.readFile(outputPath), buffer)
})

test('rejects when the extension streams nothing', async t => {
  const page = createPage({ browser: createBrowser({ chunks: [] }) })
  await t.throwsAsync(() => record(page), { message: /No video data was captured/ })
})

test('sizes the constraints from the resolved device viewport, in device pixels', async t => {
  const device = {
    ...DEFAULT_DEVICE,
    viewport: { ...DEFAULT_DEVICE.viewport, width: 390, height: 844, deviceScaleFactor: 3 }
  }
  const { videoConstraints } = await recordWithSettings(
    {},
    { goto: createGoto(undefined, { device }) }
  )
  t.is(videoConstraints.mandatory.maxWidth, 1170)
  t.is(videoConstraints.mandatory.maxHeight, 2532)
})

test('pins the frame rate to the requested `fps`', async t => {
  const { videoConstraints } = await recordWithSettings({ fps: 24 })
  t.is(videoConstraints.mandatory.minFrameRate, 24)
  t.is(videoConstraints.mandatory.maxFrameRate, 24)
})

test('applies the device viewport before the recording starts', async t => {
  const device = {
    ...DEFAULT_DEVICE,
    viewport: { ...DEFAULT_DEVICE.viewport, width: 390, height: 844, deviceScaleFactor: 3 }
  }
  let viewportAtStart
  const page = createPage({
    browser: createBrowser({ onStart: () => (viewportAtStart = page.viewport()) })
  })
  await record(page, {}, createGoto(undefined, { device }))
  t.deepEqual(viewportAtStart, device.viewport)
})

test('resolves the viewport from `goto.defaultDevice` when no device is given', async t => {
  let resolvedDevice
  const goto = createGoto()
  goto.defaultDevice = 'Macbook Pro 13'
  goto.getDevice = ({ device }) => {
    resolvedDevice = device
    return DEFAULT_DEVICE
  }
  await record(createPage(), {}, goto)
  t.is(resolvedDevice, 'Macbook Pro 13')
})

test('starts the recording before the navigation', async t => {
  const events = []
  const page = createPage({ browser: createBrowser({ onStart: () => events.push('recording') }) })
  await record(
    page,
    {},
    createGoto(() => events.push('goto'))
  )
  t.deepEqual(events, ['recording', 'goto'])
})

test('surfaces a navigation failure without waiting for the full duration', async t => {
  const browser = createBrowser()
  const goto = createGoto(() => {
    throw new Error('navigation failed')
  })
  await t.throwsAsync(() => record(createPage({ browser }), { duration: 30_000 }, goto), {
    message: 'navigation failed'
  })
  t.is(browser.stops.length, 1)
})

test('a duration longer than a timer can hold reaches the extension as the longest timer', async t => {
  const { duration } = await recordWithSettings(
    { duration: MAX_TIMER_MS + 1 },
    { closeAfter: DURATION }
  )
  t.is(duration, MAX_TIMER_MS)
})

test('a duration whose safety margin is longer than a timer can hold does not time out', async t => {
  const buffer = await record(createPage({ browser: createBrowser({ closeAfter: DURATION }) }), {
    duration: MAX_TIMER_MS
  })
  t.true(buffer.length > 0)
})

test('a finished recording does not keep the process alive', async t => {
  const script = `
    const createCapture = require(${JSON.stringify(path.resolve(__dirname, '..'))})
    const helpers = require(${JSON.stringify(path.join(__dirname, 'helpers', 'capture'))})
    const page = helpers.createPage({ browser: helpers.createBrowser({ closeAfter: ${DURATION} }) })
    createCapture({ goto: helpers.createGoto() })(page)('https://example.com', { duration: 30000 })
  `
  const child = spawn(process.execPath, ['-e', script], { stdio: 'inherit' })
  const stillAlive = setTimeout(() => child.kill(), 10_000)
  const [code] = await once(child, 'exit')
  clearTimeout(stillAlive)
  t.is(code, 0)
})

test('streams the audio and video options as track constraints', async t => {
  const settings = await recordWithSettings({
    audio: { echoCancellation: false },
    video: { mandatory: { minWidth: 1024, maxWidth: 1024 } }
  })
  t.true(settings.audio)
  t.true(settings.video)
  t.deepEqual(settings.audioConstraints, { echoCancellation: false })
  t.deepEqual(settings.videoConstraints, { mandatory: { minWidth: 1024, maxWidth: 1024 } })
})

test('picks the mime type from `type` and `codec`', async t => {
  t.is((await recordWithSettings({})).mimeType, 'video/mp4;codecs=avc1.640028')
  t.is((await recordWithSettings({ type: 'webm' })).mimeType, 'video/webm;codecs=vp9')
  t.is((await recordWithSettings({ type: 'webm', codec: 'vp8' })).mimeType, 'video/webm;codecs=vp8')
})

test('records the tab of the page being captured', async t => {
  const settings = await recordWithSettings({}, { targetId: 'target-2' })
  t.is(settings.tabId, 2)
})

test('rejects when the page has no tab', async t => {
  const page = createPage({ browser: createBrowser({ tabs: [] }) })
  await t.throwsAsync(() => record(page), { message: /Cannot resolve tab id/ })
})

test('rejects when both audio and video are disabled', async t => {
  await t.throwsAsync(() => record(createPage(), { audio: false, video: false }), {
    instanceOf: TypeError,
    message: /At least one of `audio` or `video` must be true/
  })
})

for (const [name, opts, message] of [
  ['an invalid `audio` option', { audio: 1 }, /Expected `audio` to be a boolean or an object/],
  ['an unsupported `type`', { type: 'avi' }, /Supported types: webm, mp4/],
  ['an empty `codec`', { codec: '   ' }, /non-empty string/]
]) {
  test(`rejects ${name}`, async t => {
    await t.throwsAsync(() => record(createPage(), opts), { instanceOf: TypeError, message })
  })
}

test('rejects when the extension is not loaded in the browser', async t => {
  const page = createPage({ browser: createBrowser({ hasWorker: false }) })
  await t.throwsAsync(() => record(page), {
    message: /Unable to connect to capture extension service worker/
  })
})

test('rejects when the extension service worker does not expose the recorder', async t => {
  const page = createPage({ browser: createBrowser({ hasRecorder: false }) })
  await t.throwsAsync(() => record(page), {
    message: /Unable to connect to capture extension service worker/
  })
})

test('sets up captures that share a browser in parallel', async t => {
  const releaseFirst = deferred()
  const secondStarted = deferred()
  const browser = createBrowser({
    onStart: async ({ tabId }) => {
      if (tabId === 2) return secondStarted.resolve()
      await releaseFirst.promise
    }
  })

  const first = record(createPage({ browser, targetId: 'target-1' }))
  const second = record(createPage({ browser, targetId: 'target-2' }))

  const timeout = new Promise(resolve => setTimeout(resolve, 2000, 'timeout'))
  t.not(await Promise.race([secondStarted.promise, timeout]), 'timeout')

  releaseFirst.resolve()
  t.deepEqual(await Promise.all([first, second]), [Buffer.from('ab'), Buffer.from('ab')])
})
