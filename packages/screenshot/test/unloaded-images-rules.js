'use strict'

const { default: test } = require('ava')
const { EventEmitter } = require('node:events')
const { setTimeout: delay } = require('node:timers/promises')

const { loadUnloadedImages, trackRequests, visitUnloadedImages } = require('../src/unloaded-images')

const VISIT_OPTS = { budget: 10000, frameMaxMs: 10, maxFruitless: 3, visitFrames: 2 }
const STALLED_MS = 2100

const request = type => ({ resourceType: () => type })

const imageAt = (root, { top = 100, loading = 'auto', loadsOnScroll = false } = {}) => {
  const image = {
    loading,
    currentSrc: '',
    complete: false,
    parentElement: root,
    scrollHeight: 0,
    clientHeight: 0,
    matches: () => loading === 'lazy',
    getAttribute: () => (loadsOnScroll && root.scrollTop === top ? 'loaded.png' : null),
    getClientRects: () => [{}],
    getBoundingClientRect: () => ({ top: top - root.scrollTop, height: 100 })
  }
  return image
}

const withBrowserGlobals = async (fn, { images = [{}], frames = false, isShown = false } = {}) => {
  const root = {
    scrollTop: 0,
    clientHeight: 800,
    scrollTo: ({ top }) => {
      root.scrollTop = top
    },
    getClientRects: () => [{}],
    getBoundingClientRect: () => ({ top: -root.scrollTop, height: 800 })
  }
  const observed = { disconnects: 0 }
  globalThis.document = {
    scrollingElement: root,
    images: images.map(opts => imageAt(root, opts))
  }
  globalThis.window = {
    innerHeight: 800,
    scrollTo: () => {},
    requestAnimationFrame: frame => frames && setImmediate(frame),
    IntersectionObserver: class {
      constructor (notify) {
        this.notify = notify
      }

      observe () {
        if (isShown) this.notify([{ intersectionRatio: 1 }])
      }

      disconnect () {
        observed.disconnects += 1
      }
    }
  }
  try {
    const visit = opts =>
      visitUnloadedImages(root, { ...VISIT_OPTS, ...opts }, (ms, done) => setTimeout(done, ms))
    return await fn(visit, observed)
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

test.serial('a frame is handled once when it is rendered and also times out', async t => {
  const disconnects = await withBrowserGlobals(
    async (visit, observed) => {
      await visit()
      await delay(VISIT_OPTS.frameMaxMs * 5)
      return observed.disconnects
    },
    { frames: true }
  )

  t.is(disconnects, 1)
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

test.serial('a place that loaded nothing is not tried again for its neighbor', async t => {
  const result = await withBrowserGlobals(visit => visit(), {
    images: [{ top: 2000 }, { top: 2100 }]
  })

  t.is(result.visits, 1)
})

test.serial('each image that loads allows one more place that loads nothing', async t => {
  const result = await withBrowserGlobals(visit => visit({ maxFruitless: 1 }), {
    images: [{ top: 1000, loadsOnScroll: true }, { top: 3000 }, { top: 5000 }],
    isShown: true
  })

  t.deepEqual(result, { visits: 3, loaded: 1, isOutOfTime: false })
})

test.serial('a lazy image the scroll does not show is not counted as loaded', async t => {
  const result = await withBrowserGlobals(visit => visit(), { images: [{ loading: 'lazy' }] })

  t.is(result.loaded, 0)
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

test('time that ends with nothing left to wait for is not cut by the wait', async t => {
  const page = new EventEmitter()
  const requests = trackRequests(page)
  const sent = request('fetch')
  page.emit('request', sent)
  page.emit('requestfinished', sent)

  t.false(await requests.waitWhileAnswered(() => true, 0))
  requests.stop()
})

test('an answered image does not make a silent request count as content', async t => {
  const page = new EventEmitter()
  const requests = trackRequests(page)
  const image = request('image')
  page.emit('request', request('fetch'))
  page.emit('request', image)
  setTimeout(() => page.emit('requestfinished', image), 20)

  t.false(await requests.waitWhileAnswered(() => true, 100))
  requests.stop()
})

const countedVisit = (result, calls) => async () => {
  calls.count += 1
  return result()
}

const ROUNDS_WITH_NOTHING_MORE = {
  'a round that loads nothing': {
    result: () => ({ visits: 1, loaded: 0, isOutOfTime: false }),
    remaining: remainingOf(1000, 1000, 1000, 1000, 1000, 0),
    visits: 1
  },
  'a visit that rejects': {
    result: () => Promise.reject(new Error('navigated')),
    remaining: remainingOf(1000),
    visits: 1
  },
  'no time left': {
    result: () => ONE_LOADED,
    remaining: remainingOf(0),
    visits: 0
  }
}

for (const [name, { result, remaining, visits }] of Object.entries(ROUNDS_WITH_NOTHING_MORE)) {
  test(`${name} is the last round`, async t => {
    const calls = { count: 0 }

    const { isCut } = await loadUnloadedImages({
      requests: requestsOf(),
      remaining,
      visit: countedVisit(result, calls)
    })

    t.is(calls.count, visits)
    t.false(isCut)
  })
}

test('the answer of a request that was not tracked is not an arrival', t => {
  const page = new EventEmitter()
  const requests = trackRequests(page)

  page.emit('requestfinished', request('fetch'))

  t.false(requests.hasRecentArrival())
  requests.stop()
})
