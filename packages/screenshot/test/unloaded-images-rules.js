'use strict'

const { default: test } = require('ava')
const { EventEmitter } = require('node:events')
const { setTimeout: delay } = require('node:timers/promises')

const { loadUnloadedImages, trackRequests, visitUnloadedImages } = require('../src/unloaded-images')

const VISIT_OPTS = { budget: 10000, frameMaxMs: 10, maxFruitless: 3, visitFrames: 2 }
const STALLED_MS = 2100

const request = type => ({ resourceType: () => type })

const withBrowserGlobals = async fn => {
  const root = {
    scrollTop: 0,
    clientHeight: 800,
    scrollTo: () => {},
    getClientRects: () => [{}],
    getBoundingClientRect: () => ({ top: 0, height: 800 })
  }
  const image = {
    loading: 'auto',
    currentSrc: '',
    parentElement: root,
    scrollHeight: 0,
    clientHeight: 0,
    getAttribute: () => null,
    getClientRects: () => [{}],
    getBoundingClientRect: () => ({ top: 100, height: 100 })
  }
  globalThis.document = { scrollingElement: root, images: [image] }
  globalThis.window = {
    innerHeight: 800,
    scrollY: 0,
    scrollTo: () => {},
    requestAnimationFrame: () => {},
    IntersectionObserver: class {
      observe () {}
      disconnect () {}
    }
  }
  try {
    return await fn(opts =>
      visitUnloadedImages(root, { ...VISIT_OPTS, ...opts }, (ms, done) => setTimeout(done, ms))
    )
  } finally {
    delete globalThis.document
    delete globalThis.window
    delete globalThis.browserlessVisitedImages
  }
}

test.serial('a visit ends on a page that renders no frames', async t => {
  const result = await withBrowserGlobals(visit => visit())

  t.deepEqual(result, { visits: 1, loaded: 0, isOutOfTime: false })
})

test.serial('an image that was visited is not visited by the next round', async t => {
  const second = await withBrowserGlobals(async visit => {
    await visit()
    return visit()
  })

  t.is(second.visits, 0)
})

test.serial('a visit with no time left says so when an image was not reached', async t => {
  const result = await withBrowserGlobals(visit => visit({ budget: 0 }))

  t.deepEqual(result, { visits: 0, loaded: 0, isOutOfTime: true })
})

const requestsOf = ({ isStillArriving = false, hasRecentArrival = false } = {}) => {
  let waits = 0
  return {
    waitWhileAnswered: async () => (waits++ === 0 ? false : isStillArriving),
    hasRecentArrival: () => hasRecentArrival
  }
}

const roundsOf = (...values) => {
  let round = 0
  return async () => values[round++] ?? { visits: 0, loaded: 0, isOutOfTime: false }
}

const remainingOf = (...values) => {
  let call = 0
  return () => values[Math.min(call++, values.length - 1)]
}

const ONE_LOADED = { visits: 1, loaded: 1, isOutOfTime: false }

test('a round that ran out of time with images left is cut, even when nothing loaded', async t => {
  const { isCut } = await loadUnloadedImages({
    requests: requestsOf(),
    remaining: () => 1000,
    visit: roundsOf({ visits: 1, loaded: 0, isOutOfTime: true })
  })

  t.true(isCut)
})

test('time that ends right after content arrived is cut', async t => {
  const { isCut } = await loadUnloadedImages({
    requests: requestsOf({ hasRecentArrival: true }),
    remaining: remainingOf(1000, 1000, 1000, 0),
    visit: roundsOf(ONE_LOADED)
  })

  t.true(isCut)
})

test('a cut seen in one round stays when the next round is quiet', async t => {
  const { isCut } = await loadUnloadedImages({
    requests: requestsOf(),
    remaining: () => 1000,
    visit: roundsOf({ visits: 1, loaded: 1, isOutOfTime: true }, ONE_LOADED)
  })

  t.true(isCut)
})

test('only answers of content and images count as an arrival', async t => {
  const page = new EventEmitter()
  const requests = trackRequests(page)
  const answer = type => {
    const sent = request(type)
    page.emit('request', sent)
    page.emit('requestfinished', sent)
  }

  answer('stylesheet')
  t.false(requests.hasRecentArrival())
  answer('image')
  t.true(requests.hasRecentArrival())

  await delay(STALLED_MS)
  t.false(requests.hasRecentArrival())
  requests.stop()
  t.is(page.listenerCount('request'), 0)
  t.is(page.listenerCount('requestfinished'), 0)
  t.is(page.listenerCount('requestfailed'), 0)
})

test('a request that fails is no longer waited for', async t => {
  const page = new EventEmitter()
  const requests = trackRequests(page)
  const sent = request('fetch')
  page.emit('request', sent)
  setTimeout(() => page.emit('requestfailed', sent), 50)
  const started = Date.now()

  t.false(await requests.waitWhileAnswered(() => true, 5000))
  t.true(Date.now() - started < 1000)
  requests.stop()
})
