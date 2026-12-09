'use strict'

const fs = require('fs/promises')
const os = require('os')
const path = require('path')
const { default: test } = require('ava')

const createFramesCapture = require('../src/frames')
const createRecordCapture = require('../src/record')
const createScreencastCapture = require('../src/screencast')
const createScreenshotCapture = require('../src/screenshot')
const { createGoto, createPage } = require('./helpers/capture')

const VIDEO_ONLY_MODES = {
  frames: createFramesCapture,
  record: createRecordCapture,
  screencast: createScreencastCapture,
  screenshot: createScreenshotCapture
}

const URL = 'https://example.com'
const SCREENSHOT = Buffer.from('jpeg')

const createScreenshotPage = () => {
  const page = createPage()
  page._client = () => ({ send: async () => ({ data: SCREENSHOT.toString('base64') }) })
  return page
}

for (const [mode, createCapture] of Object.entries(VIDEO_ONLY_MODES)) {
  test(`the ${mode} mode rejects \`video: false\` before touching the page`, async t => {
    const page = createPage()
    const viewports = []
    page.setViewport = async viewport => viewports.push(viewport)
    const navigations = []
    const capture = createCapture({ goto: createGoto(() => navigations.push(URL)) })

    await t.throwsAsync(() => capture(page)(URL, { video: false, duration: 20 }), {
      instanceOf: TypeError,
      message: `The ${mode} mode captures video; \`video\` cannot be disabled.`
    })
    t.deepEqual(viewports, [])
    t.deepEqual(navigations, [])
  })
}

test('an encoder that outputs nothing rejects instead of returning an empty video', async t => {
  const capture = createScreenshotCapture({ goto: createGoto() })
  await t.throwsAsync(
    () => capture(createScreenshotPage())(URL, { duration: 50, ffmpegPath: 'true' }),
    { message: 'No video data was captured. Increase `duration` or verify the page renders.' }
  )
})

test('a navigation failure wins over the encoder failure it causes', async t => {
  const navigationError = new Error('navigation failed')
  const capture = createScreenshotCapture({
    goto: createGoto(() => {
      throw navigationError
    })
  })
  const error = await t.throwsAsync(() =>
    capture(createScreenshotPage())(URL, { duration: 5000, ffmpegPath: 'false' })
  )
  t.is(error, navigationError)
})

test('the capture writes `path` and returns the same buffer', async t => {
  const outputPath = path.join(os.tmpdir(), `browserless-capture-${process.pid}-${Date.now()}.mp4`)
  t.teardown(() => fs.rm(outputPath, { force: true }))
  const page = createPage()
  page.record = async () => {
    let destination
    return {
      pipe: stream => (destination = stream),
      stop: async () => destination.write(Buffer.from('mp4'))
    }
  }

  const buffer = await createRecordCapture({ goto: createGoto() })(page)(URL, {
    duration: 20,
    path: outputPath
  })

  t.deepEqual(buffer, Buffer.from('mp4'))
  t.deepEqual(await fs.readFile(outputPath), buffer)
})
