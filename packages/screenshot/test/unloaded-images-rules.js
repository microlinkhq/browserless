'use strict'

const { default: test } = require('ava')
const { EventEmitter } = require('node:events')
const { setTimeout: delay } = require('node:timers/promises')

const { loadUnloadedImages, trackRequests, visitUnloadedImages } = require('../src/unloaded-images')

const STALLED_MS = 2100
const VISIT_OPTS = { budget: 10000, frameMaxMs: 10, maxFruitless: 3, visitFrames: 2 }

const request = type => ({ resourceType: () => type })

const imageAt = (
  root,
  {
    top = 100,
    height = 100,
    loading = 'auto',
    loadsOnScroll = false,
    isShownFromTop = false,
    leavesOnScroll = false,
    loadsOnceScrolledTo
  } = {}
) => {
  let hasLoaded = false
  const image = {
    loading,
    currentSrc: '',
    complete: false,
    get parentElement () {
      return leavesOnScroll && root.scrollTop > 0 ? null : root
    },
    isShownHere: () => isShownFromTop && root.scrollTop === top,
    scrollHeight: 0,
    clientHeight: 0,
    getAttribute: () => {
      hasLoaded ||= root.scrollTop === loadsOnceScrolledTo
      return hasLoaded || (loadsOnScroll && root.scrollTop === top) ? 'loaded.png' : null
    },
    getClientRects: () => (leavesOnScroll && root.scrollTop > 0 ? [] : [{}]),
    getBoundingClientRect: () => ({ top: top - root.scrollTop, height })
  }
  return image
}

const withBrowserGlobals = async (
  fn,
  { images = [{}], isShown = false, isObserved = isShown, frames = isObserved } = {}
) => {
  const root = {
    scrollTop: 0,
    clientHeight: 800,
    clientTop: 0,
    scrollTo: ({ top }) => {
      observed.stops.push(top)
      root.scrollTop = top
    },
    getClientRects: () => [{}],
    getBoundingClientRect: () => ({ top: -root.scrollTop, height: 800 })
  }
  const observed = { disconnects: 0, frames: 0, stops: [] }
  globalThis.document = {
    scrollingElement: root,
    images: images.map(opts => imageAt(root, opts))
  }
  globalThis.window = {
    innerHeight: 800,
    scrollTo: () => {},
    requestAnimationFrame: frame => {
      if (!frames) return
      observed.frames += 1
      setImmediate(frame)
    },
    IntersectionObserver: class {
      constructor (notify) {
        this.notify = notify
      }

      observe (element) {
        const intersectionRatio = isShown || element.isShownHere() ? 1 : 0
        if (isObserved) this.notify([{ intersectionRatio }])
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

  t.deepEqual(result, { visits: 2, loaded: 0, isOutOfTime: false })
})

test.serial('a frame is handled once when it is rendered and also times out', async t => {
  const disconnects = await withBrowserGlobals(
    async (visit, observed) => {
      await visit()
      await delay(VISIT_OPTS.frameMaxMs * 5)
      return observed.disconnects
    },
    { isObserved: true }
  )

  t.is(disconnects, 1)
})

const visitsOfTwoRounds = opts =>
  withBrowserGlobals(async visit => [(await visit()).visits, (await visit()).visits], opts)

test.serial('an image that was visited is not visited by the next round', async t => {
  t.deepEqual(await visitsOfTwoRounds({ isShown: true }), [1, 0])
})

test.serial('an image of a page that drew no frame is visited once more', async t => {
  t.deepEqual(await visitsOfTwoRounds(), [2, 0])
})

test.serial('a short image that stays off screen is not visited again', async t => {
  t.deepEqual(await visitsOfTwoRounds({ isObserved: true }), [1, 0])
})

test.serial('a tall image that was not shown is visited again from its top', async t => {
  const images = [{ top: 2000, height: 1000, loadsOnScroll: true }]

  const result = await withBrowserGlobals(visit => visit(), { images, isObserved: true })

  t.deepEqual(result, { visits: 2, loaded: 1, isOutOfTime: false })
})

test.serial('tall images that share a place off screen cost two visits between them', async t => {
  const images = Array.from({ length: 10 }, () => ({ top: 2000, height: 1000 }))

  const { visits } = await withBrowserGlobals(
    visit => loadUnloadedImages({ requests: requestsOf(), remaining: () => 1000, visit }),
    { images, isObserved: true }
  )

  t.is(visits, 2)
})

test.serial('an image is visited again after the other places', async t => {
  const images = [{ top: 1000, height: 1000 }, { top: 5000 }]

  const stops = await withBrowserGlobals(
    async (visit, observed) => {
      await visit()
      return observed.stops
    },
    { images, isObserved: true }
  )

  t.deepEqual(stops, [1600, 5000, 1000, 0])
})

test.serial('an image that loaded before its second visit is not visited again', async t => {
  const images = [{ top: 1000, height: 1000, loadsOnceScrolledTo: 5000 }, { top: 5000 }]

  const { visits } = await withBrowserGlobals(visit => visit(), { images, isObserved: true })

  t.is(visits, 2)
})

test.serial('an image as tall as half the viewport is not visited from its top', async t => {
  const images = [{ top: 2000, height: 400 }]

  const { visits } = await withBrowserGlobals(visit => visit(), { images, isObserved: true })

  t.is(visits, 1)
})

test.serial('an image that left the page during its visit is not visited again', async t => {
  const images = [{ top: 2000, leavesOnScroll: true }]

  const { visits } = await withBrowserGlobals(visit => visit(), { images })

  t.is(visits, 1)
})

test.serial('a second visit does not keep a neighbor from its first one', async t => {
  const images = [{ top: 2000, height: 1000 }, { top: 2000 }]

  const { visits } = await withBrowserGlobals(visit => visit(), { images, isObserved: true })

  t.is(visits, 3)
})

test.serial('the places that load nothing do not drop a second visit', async t => {
  const images = [
    { top: 1000, height: 1000, loadsOnScroll: true },
    { top: 5000, isShownFromTop: true }
  ]

  const { loaded } = await withBrowserGlobals(visit => visit({ maxFruitless: 1 }), {
    images,
    isObserved: true
  })

  t.is(loaded, 1)
})

test.serial('no more places are visited once enough of them loaded nothing', async t => {
  const images = [{ top: 2000 }, { top: 5000 }]

  const { visits } = await withBrowserGlobals(visit => visit({ maxFruitless: 1 }), {
    images,
    isShown: true
  })

  t.is(visits, 1)
})

test.serial('a second visit that loads nothing leaves the cap where it was', async t => {
  const images = [
    { top: 1000, height: 1000, isShownFromTop: true },
    { top: 3000, height: 1000, loadsOnScroll: true },
    { top: 6000, isShownFromTop: true },
    { top: 8000, loadsOnScroll: true }
  ]

  const { loaded } = await withBrowserGlobals(visit => visit({ maxFruitless: 1 }), {
    images,
    isObserved: true
  })

  t.is(loaded, 2)
})

test.serial('a second visit does not count against the places that load nothing', async t => {
  const images = [
    { top: 2000, height: 1000, isShownFromTop: true },
    { top: 5000, loadsOnScroll: true }
  ]

  const { loaded } = await withBrowserGlobals(visit => visit({ maxFruitless: 1 }), {
    images,
    isObserved: true
  })

  t.is(loaded, 1)
})

test.serial('a tall image that was shown is not visited again', async t => {
  const images = [{ top: 2000, height: 1000 }]

  const { visits } = await withBrowserGlobals(visit => visit(), { images, isShown: true })

  t.is(visits, 1)
})

test.serial('time that ends before a second visit says an image was not reached', async t => {
  const result = await withBrowserGlobals(visit => visit({ budget: 1 }))

  t.deepEqual(result, { visits: 1, loaded: 0, isOutOfTime: true })
})

test.serial('a visit with no time left says so when an image was not reached', async t => {
  const result = await withBrowserGlobals(visit => visit({ budget: 0 }))

  t.deepEqual(result, { visits: 0, loaded: 0, isOutOfTime: true })
})

test.serial('a place that loaded nothing is not tried again for its neighbor', async t => {
  const result = await withBrowserGlobals(visit => visit(), {
    images: [{ top: 2000 }, { top: 2100 }],
    isObserved: true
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
  const second = await withBrowserGlobals(
    async visit => {
      await visit({ isFirstRound: true })
      return visit({ isFirstRound: true })
    },
    { isObserved: true }
  )

  t.is(second.visits, 1)
})

test.serial('a lazy image still loading does not hide the placeholder next to it', async t => {
  const result = await withBrowserGlobals(visit => visit(), {
    images: [{ top: 2000, loading: 'lazy' }, { top: 2100 }],
    isShown: true
  })

  t.deepEqual(result, { visits: 2, loaded: 1, isOutOfTime: false })
})

test.serial('a lazy image still loading is watched for every frame of its visit', async t => {
  const frames = await withBrowserGlobals(
    async (visit, observed) => {
      await visit({ visitFrames: 5 })
      return observed.frames
    },
    { images: [{ loading: 'lazy' }], frames: true, isShown: true }
  )

  t.is(frames, 5)
})

const requestsOf = ({ isArriving = false, hasContent = false } = {}) => ({
  waitWhileAnswered: async () => {},
  isArriving: () => isArriving,
  hasContentSince: () => hasContent
})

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

const ENDINGS = {
  'time that ends while answers still arrive is cut': {
    remaining: 0,
    isArriving: true,
    isCut: true
  },
  'time that ends with nothing arriving is not cut': {
    remaining: 0,
    isArriving: false,
    isCut: false
  },
  'content arriving while there is time left is not cut': {
    remaining: 1000,
    isArriving: true,
    isCut: false
  }
}

for (const [name, { remaining, isArriving, isCut }] of Object.entries(ENDINGS)) {
  test(name, async t => {
    const result = await loadUnloadedImages({
      requests: requestsOf({ isArriving }),
      remaining: () => remaining,
      visit: roundsOf([ONE_LOADED])
    })

    t.is(result.isCut, isCut)
  })
}

test('content that answers during a visit brings another round', async t => {
  const page = new EventEmitter()
  const requests = trackRequests(page)
  let rounds = 0

  await loadUnloadedImages({
    requests,
    remaining: () => 1000,
    visit: async () => {
      rounds += 1
      if (rounds > 1) return NOTHING
      const sent = request('fetch')
      page.emit('request', sent)
      page.emit('requestfinished', sent)
      return ONE_FRUITLESS
    }
  })

  t.is(rounds, 2)
  requests.stop()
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

const answeredAndPending = (answered, pendingTypes) => {
  const page = new EventEmitter()
  const requests = trackRequests(page)
  const sent = request(answered)
  page.emit('request', sent)
  for (const type of pendingTypes) page.emit('request', request(type))
  page.emit('requestfinished', sent)
  return requests
}

const ARRIVALS = {
  'an image answered while another is pending': ['image', ['image'], true],
  'a fetch answered while an image is pending': ['fetch', ['image'], true],
  'an image answered with nothing pending': ['image', [], false],
  'a stylesheet answered while a fetch is pending': ['stylesheet', ['fetch'], false],
  'an image answered while only a stylesheet is pending': ['image', ['stylesheet'], false]
}

for (const [name, [answered, pendingTypes, isArriving]] of Object.entries(ARRIVALS)) {
  test(`${name} is ${isArriving ? '' : 'not '}content arriving`, t => {
    const requests = answeredAndPending(answered, pendingTypes)

    t.is(requests.isArriving(), isArriving)
    requests.stop()
  })
}

test('an answer older than the stall is not content arriving', async t => {
  const requests = answeredAndPending('image', ['fetch'])

  await delay(STALLED_MS)

  t.false(requests.isArriving())
  requests.stop()
})

test('a request that fails is no longer waited for', async t => {
  const page = new EventEmitter()
  const requests = trackRequests(page)
  const sent = request('fetch')
  page.emit('request', sent)
  setTimeout(() => page.emit('requestfailed', sent), 50)
  const started = Date.now()

  await requests.waitWhileAnswered(() => true, 5000)

  t.true(Date.now() - started < 1000)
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
