'use strict'

const { EventEmitter } = require('node:events')

const { default: test } = require('ava')
const sharp = require('sharp')

const createSettle = require('../src/settle')
const { createPage } = require('@browserless/test/fake')

const SHORT_WAIT_MS = 300

const READY = {
  coverage: 0.8,
  pendingImages: 0,
  loadingVideos: 0,
  finiteAnimations: 0,
  skeletons: 0,
  shifting: false,
  fadingSignature: '',
  pendingReveals: 0,
  pendingFrames: 0,
  unsizedCanvases: 0,
  canvasClip: null,
  sinceMutation: 1000
}

const SPARSE = { ...READY, coverage: 0.1 }

const settleOver = async (states, { page = {}, timeout = SHORT_WAIT_MS, before } = {}) => {
  const viewports = [].concat(states)
  const fake = createPage({
    ...page,
    pageFunctions: {
      readViewport: () => (viewports.length > 1 ? viewports.shift() : viewports[0])
    }
  })
  const settle = createSettle(fake)
  try {
    if (before) before(fake)
    return await settle.wait({ timeout })
  } finally {
    await settle.stop()
  }
}

const request = (url, type, frame) => ({
  url: () => url,
  resourceType: () => type,
  frame: () => frame
})

test('a ready viewport settles without waiting', async t => {
  const result = await settleOver(READY)
  t.true(result.settled)
  t.true(result.waited < 100, `waited ${result.waited}ms`)
})

test('a sparse viewport settles only after a long quiet and no young same-site request', async t => {
  t.false((await settleOver({ ...SPARSE, sinceMutation: 200 })).settled)
  t.true((await settleOver(SPARSE)).settled)

  const busy = await settleOver(SPARSE, {
    before: page => page.listeners.get('request')(request('https://example.com/app.js', 'script'))
  })
  t.false(busy.settled)
})

test('a symptom other than sparse holds the viewport, then the quiet window still applies', async t => {
  t.false((await settleOver({ ...READY, pendingImages: 1 })).settled)

  const result = await settleOver([
    { ...READY, pendingImages: 1, sinceMutation: 0 },
    { ...READY, sinceMutation: 100 },
    { ...READY, sinceMutation: 200 }
  ])
  t.true(result.settled)
  t.true(result.waited >= 90, `waited ${result.waited}ms`)
})

test('a young request does not hold a viewport that is not sparse', async t => {
  const result = await settleOver(READY, {
    before: page => page.listeners.get('request')(request('https://example.com/app.js', 'script'))
  })
  t.true(result.settled)
})

test('a young same-site request holds a sparse viewport for every blocking type', async t => {
  for (const type of ['document', 'stylesheet', 'font', 'script', 'xhr', 'fetch']) {
    const result = await settleOver(SPARSE, {
      before: page => page.listeners.get('request')(request('https://example.com/asset', type))
    })
    t.false(result.settled, type)
  }
})

test('a request that is cross-site, finished, failed, or not blocking does not hold the viewport', async t => {
  const settledAfter = async send =>
    (await settleOver(SPARSE, { before: page => send(page.listeners) })).settled

  t.true(await settledAfter(on => on.get('request')(request('https://example.com/a.png', 'image'))))
  t.true(await settledAfter(on => on.get('request')(request('https://example.com/a.mp4', 'media'))))
  t.true(await settledAfter(on => on.get('request')(request('https://example.org/a.js', 'script'))))
  t.true(
    await settledAfter(on => {
      const finished = request('https://example.com/app.js', 'script')
      on.get('request')(finished)
      on.get('requestfinished')(finished)
    })
  )
  t.true(
    await settledAfter(on => {
      const failed = request('https://example.com/data', 'xhr')
      on.get('request')(failed)
      on.get('requestfailed')(failed)
    })
  )
})

test('a request sent before the page has a url counts once the page has one', async t => {
  let url = 'about:blank'
  const page = { url: () => url }
  const send = p => p.listeners.get('request')(request('https://example.com/app.js', 'script'))

  t.true((await settleOver(SPARSE, { page, before: send })).settled)
  url = 'https://example.com/'
  t.false((await settleOver(SPARSE, { page, before: send })).settled)
})

test('a child frame document and its redirects are reported as navigating, then as finished', async t => {
  const reads = []
  const child = {
    ...request('https://example.com/slow-mid', 'document', {}),
    redirectChain: () => [{ url: () => 'https://example.com/hop-slow' }]
  }
  const page = createPage({
    pageFunctions: {
      readViewport: (navigating, finished) => {
        reads.push({ navigating, finished })
        return READY
      }
    }
  })
  const settle = createSettle(page)
  t.teardown(() => settle.stop())

  page.listeners.get('request')(request('https://example.com/landed', 'document', page.mainFrame()))
  page.listeners.get('request')(child)
  page.listeners.get('request')(request('https://example.com/app.css', 'stylesheet', {}))
  await settle.wait()
  page.listeners.get('requestfinished')(child)
  await settle.wait()

  t.deepEqual(reads[0], {
    navigating: ['https://example.com/slow-mid', 'https://example.com/hop-slow'],
    finished: []
  })
  t.deepEqual(reads[1].navigating, [])
  t.deepEqual(reads[1].finished.sort(), [
    'https://example.com/hop-slow',
    'https://example.com/slow-mid'
  ])
})

const CANVAS_CLIP = { x: 0, y: 0, width: 400, height: 300 }

const canvasFrames = async () =>
  Promise.all(
    ['#ff0000', '#0000ff'].map(async background =>
      (
        await sharp({ create: { width: 25, height: 19, channels: 3, background } })
          .png()
          .toBuffer()
      ).toString('base64')
    )
  )

test('a moving canvas is unfinished even when it has a real size', async t => {
  const frames = await canvasFrames()
  let shot = 0
  const result = await settleOver(
    { ...READY, canvasClip: CANVAS_CLIP },
    {
      page: {
        createCDPSession: async () => ({
          send: async () => ({ data: frames[shot++ % frames.length] }),
          detach: async () => {}
        })
      }
    }
  )
  t.false(result.settled)
})

test('a canvas capture lost to a navigation does not hold settle', async t => {
  const client = new EventEmitter()
  const result = await settleOver(
    { ...READY, canvasClip: CANVAS_CLIP },
    {
      page: {
        _client: () => client,
        createCDPSession: async () => ({
          send: () => {
            client.emit('Page.frameNavigated', { frame: { id: 'main' } })
            return new Promise(() => {})
          },
          detach: async () => {}
        })
      }
    }
  )
  t.true(result.settled)
})

test('stopping settle detaches a canvas session it already opened', async t => {
  let detached = false
  let opened
  const started = new Promise(resolve => {
    opened = resolve
  })
  let release
  const sent = new Promise(resolve => {
    release = resolve
  })
  const page = createPage({
    pageFunctions: { readViewport: () => ({ ...READY, canvasClip: CANVAS_CLIP }) },
    createCDPSession: async () => ({
      send () {
        opened()
        return sent
      },
      detach () {
        detached = true
        return Promise.resolve()
      }
    })
  })
  const settle = createSettle(page)
  const waiting = settle.wait({ timeout: SHORT_WAIT_MS })
  await started
  await settle.stop()
  t.true(detached)
  release({ data: '' })
  await waiting
})

test('a canvas session that opens after settle stopped is detached', async t => {
  let detached = false
  let requested
  const requestedSession = new Promise(resolve => {
    requested = resolve
  })
  let release
  const opened = new Promise(resolve => {
    release = resolve
  })
  const page = createPage({
    pageFunctions: { readViewport: () => ({ ...READY, canvasClip: CANVAS_CLIP }) },
    createCDPSession: () => {
      requested()
      return opened.then(() => ({
        detach () {
          detached = true
          return Promise.resolve()
        }
      }))
    }
  })
  const settle = createSettle(page)
  const waiting = settle.wait({ timeout: SHORT_WAIT_MS })
  await requestedSession
  await settle.stop()
  release()
  await waiting
  t.true(detached)
})
