'use strict'

const { default: test } = require('ava')
const { EventEmitter } = require('node:events')
const { setTimeout: delay } = require('node:timers/promises')

const { loadUnloadedImages, trackRequests, visitUnloadedImages } = require('../src/unloaded-images')

const VISIT_OPTS = { budget: 10000, frameMaxMs: 10, maxFruitless: 3, visitFrames: 2 }

const request = type => ({ resourceType: () => type })

const imageAt = (root, { top = 100, loading = 'auto', loadsOnScroll = false } = {}) => {
  const image = {
    loading,
    currentSrc: '',
    complete: false,
    parentElement: root,
    scrollHeight: 0,
    clientHeight: 0,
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
    clientTop: 0,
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

test.serial('a first round forgets what an earlier load visited', async t => {
  const second = await withBrowserGlobals(async visit => {
    await visit({ isFirstRound: true })
    return visit({ isFirstRound: true })
  })

  t.is(second.visits, 1)
})

test.serial('a lazy image still loading is not visited again for its neighbor', async t => {
  const result = await withBrowserGlobals(visit => visit(), {
    images: [
      { top: 2000, loading: 'lazy' },
      { top: 2100, loading: 'lazy' }
    ],
    isShown: true
  })

  t.deepEqual(result, { visits: 1, loaded: 1, isOutOfTime: false })
})

const requestsOf = ({ isStillArriving = false, hasContent = false } = {}) => {
  let waits = 0
  return {
    waitWhileAnswered: async () => (waits++ === 0 ? false : isStillArriving),
    hasContentSince: () => hasContent
  }
}

const NOTHING = { visits: 0, loaded: 0, isOutOfTime: false }
const ONE_LOADED = { visits: 1, loaded: 1, isOutOfTime: false }
const ONE_FRUITLESS = { visits: 1, loaded: 0, isOutOfTime: false }

const roundsOf = (values, calls = []) => {
  return async opts => {
    calls.push(opts)
    return values[calls.length - 1] ?? NOTHING
  }
}

test('a round that ran out of time with images left is cut, even when nothing was visited', async t => {
  const { isCut } = await loadUnloadedImages({
    requests: requestsOf(),
    remaining: () => 0,
    visit: roundsOf([{ ...NOTHING, isOutOfTime: true }])
  })

  t.true(isCut)
})

test('time that ends after everything was visited and answered is not cut', async t => {
  const { isCut } = await loadUnloadedImages({
    requests: requestsOf({ hasContent: true }),
    remaining: () => 0,
    visit: roundsOf([ONE_LOADED])
  })

  t.false(isCut)
})

test('images are looked for once more when the time is over', async t => {
  const calls = []

  await loadUnloadedImages({
    requests: requestsOf(),
    remaining: () => -1,
    visit: roundsOf([], calls)
  })

  t.deepEqual(
    calls.map(({ budget }) => budget),
    [0]
  )
})

test('a cut seen in one round stays when the next round is quiet', async t => {
  const { isCut } = await loadUnloadedImages({
    requests: requestsOf(),
    remaining: () => 1000,
    visit: roundsOf([{ ...ONE_LOADED, isOutOfTime: true }, ONE_LOADED])
  })

  t.true(isCut)
})

const ROUNDS = {
  'a round that loads nothing and brings no content is the last': {
    values: [ONE_FRUITLESS, ONE_LOADED],
    rounds: 1
  },
  'a round that loads nothing is followed when its visits brought content': {
    values: [ONE_FRUITLESS],
    hasContent: true,
    rounds: 2
  },
  'a round with no visit is the last, whatever content arrived': {
    values: [NOTHING, ONE_LOADED],
    hasContent: true,
    rounds: 1
  }
}

for (const [name, { values, hasContent, rounds }] of Object.entries(ROUNDS)) {
  test(name, async t => {
    const calls = []

    await loadUnloadedImages({
      requests: requestsOf({ hasContent }),
      remaining: () => 1000,
      visit: roundsOf(values, calls)
    })

    t.deepEqual(
      calls.map(({ isFirstRound }) => isFirstRound),
      [true, false].slice(0, rounds)
    )
  })
}

test('a visit that rejects is the last round', async t => {
  let calls = 0

  const { isCut } = await loadUnloadedImages({
    requests: requestsOf(),
    remaining: () => 1000,
    visit: async () => {
      calls += 1
      throw new Error('navigated')
    }
  })

  t.is(calls, 1)
  t.false(isCut)
})

test('only answers of fetches, XHRs and scripts count as content', t => {
  const page = new EventEmitter()
  const requests = trackRequests(page)
  const started = Date.now()
  const answer = type => {
    const sent = request(type)
    page.emit('request', sent)
    page.emit('requestfinished', sent)
  }

  answer('stylesheet')
  answer('image')
  t.false(requests.hasContentSince(started))
  answer('xhr')
  t.true(requests.hasContentSince(started))
  t.false(requests.hasContentSince(Date.now() + 1))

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

test('an answer that is not awaited does not make a silent request count as content', async t => {
  const page = new EventEmitter()
  const requests = trackRequests(page)
  const image = request('image')
  page.emit('request', request('fetch'))
  page.emit('request', image)
  setTimeout(() => page.emit('requestfinished', image), 20)

  t.false(await requests.waitWhileAnswered(type => type === 'fetch', 100))
  requests.stop()
})

test('images still being answered when the time ends are content arriving', async t => {
  const page = new EventEmitter()
  const requests = trackRequests(page)
  const first = request('image')
  page.emit('request', first)
  page.emit('request', request('image'))
  setTimeout(() => page.emit('requestfinished', first), 20)

  t.true(await requests.waitWhileAnswered(() => true, 100))
  requests.stop()
})

test('the answer of a request that was not tracked is not content', t => {
  const page = new EventEmitter()
  const requests = trackRequests(page)
  const started = Date.now()

  page.emit('requestfinished', request('fetch'))

  t.false(requests.hasContentSince(started))
  requests.stop()
})
