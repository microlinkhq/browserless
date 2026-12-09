'use strict'

const { default: test } = require('ava')

const createRecordCapture = require('../src/record')
const { createGoto, createPage } = require('./helpers/capture')

const attachFakeRecord = (page, { chunks = [Buffer.from('mp4')] } = {}) => {
  const calls = []
  page.record = async options => {
    calls.push(options)
    const destinations = []
    return {
      pipe (destination) {
        destinations.push(destination)
        return destination
      },
      async stop () {
        for (const dest of destinations) {
          for (const chunk of chunks) dest.write(chunk)
          dest.end?.()
        }
      }
    }
  }
  return calls
}

test('record entry point returns the recorded buffer', async t => {
  const page = createPage()
  const calls = attachFakeRecord(page, { chunks: [Buffer.from('aaa'), Buffer.from('bbb')] })
  const capture = createRecordCapture({ goto: createGoto() })
  const result = await capture(page)('https://example.com', { duration: 20, fps: 24 })
  t.deepEqual(result, Buffer.from('aaabbb'))
  t.deepEqual(calls, [{ audio: false, frameRate: 24, maxWidth: 1280, maxHeight: 800 }])
})

for (const type of ['webm', '.WEBM', ' webm ']) {
  test(`record entry point rejects \`type: ${JSON.stringify(type)}\``, async t => {
    const page = createPage()
    attachFakeRecord(page)
    const capture = createRecordCapture({ goto: createGoto() })
    await t.throwsAsync(() => capture(page)('https://example.com', { type, duration: 20 }), {
      instanceOf: TypeError,
      message: /mp4.*webm/
    })
  })
}

test('record entry point rejects when `page.record` is missing', async t => {
  const page = createPage()
  const capture = createRecordCapture({ goto: createGoto() })
  await t.throwsAsync(() => capture(page)('https://example.com', { duration: 20 }), {
    message: /puppeteer >= 25\.10 and Chrome M153/
  })
})

test('record starts before goto', async t => {
  const page = createPage()
  const events = []
  attachFakeRecord(page)
  const start = page.record
  page.record = async options => {
    events.push('record')
    const recorder = await start(options)
    const { stop } = recorder
    recorder.stop = async () => {
      events.push('stop')
      return stop()
    }
    return recorder
  }
  const capture = createRecordCapture({
    goto: createGoto(() => {
      events.push('goto')
    })
  })
  await capture(page)('https://example.com', { duration: 20 })
  t.deepEqual(events, ['record', 'goto', 'stop'])
})

const recordNavigationOrder = async opts => {
  const page = createPage()
  const events = []
  attachFakeRecord(page)
  const start = page.record
  page.record = async options => {
    const recorder = await start(options)
    const { stop } = recorder
    recorder.stop = async () => {
      events.push('stop')
      return stop()
    }
    return recorder
  }
  const capture = createRecordCapture({
    goto: createGoto(async () => {
      await new Promise(resolve => setTimeout(resolve, 100))
      events.push('loaded')
    })
  })
  await capture(page)('https://example.com', { duration: 20, ...opts })
  return events
}

test('record stops at `duration` even when the page is still loading', async t => {
  t.deepEqual(await recordNavigationOrder(), ['stop', 'loaded'])
})

test('record with `untilLoaded` keeps recording until the page loaded', async t => {
  t.deepEqual(await recordNavigationOrder({ untilLoaded: true }), ['loaded', 'stop'])
})

test('record with `untilLoaded` still fails when navigation fails', async t => {
  const page = createPage()
  attachFakeRecord(page)
  const capture = createRecordCapture({
    goto: createGoto(async () => {
      throw new Error('navigation failed')
    })
  })
  await t.throwsAsync(
    () => capture(page)('https://example.com', { duration: 20, untilLoaded: true }),
    { message: 'navigation failed' }
  )
})
