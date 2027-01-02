'use strict'

const pReflect = require('p-reflect').default
const { setTimeout: delay } = require('node:timers/promises')

const CONTENT_TYPES = new Set(['fetch', 'script', 'xhr'])
const STALL_MS = 2000
const PENDING_POLL_MS = 20
const VISIT_FRAMES = 6
const FRAME_MAX_MS = 200
const MAX_FRUITLESS_VISITS = 3

function visitUnloadedImages (
  root,
  { budget, frameMaxMs, maxFruitless, visitFrames, isFirstRound },
  after
) {
  return new Promise(resolve => {
    const isDocumentRoot = root === (document.scrollingElement || document.documentElement)
    const viewport = isDocumentRoot
      ? window.innerHeight
      : Math.min(root.clientHeight, window.innerHeight)
    const startTop = root.scrollTop
    if (isFirstRound) globalThis.browserlessVisitedImages = new WeakSet()
    const visited = (globalThis.browserlessVisitedImages ??= new WeakSet())
    const images = [...document.images]
    const fruitlessStops = []
    const started = Date.now()
    let fruitlessVisits = 0
    let visits = 0
    let loaded = 0
    let index = 0

    const isPending = image => image.loading === 'lazy' && !image.complete
    const isRendered = element => element.getClientRects().length > 0
    const isUnloaded = image =>
      isPending(image) ? isRendered(image) : !image.getAttribute('src') && !image.currentSrc

    const placeOf = image => {
      let place = image
      while (place && !isRendered(place)) place = place.parentElement
      return place
    }

    const isScroller = element =>
      element.scrollHeight > element.clientHeight &&
      /auto|scroll/.test(window.getComputedStyle(element).overflowY)

    const movesWithRoot = place => {
      let element = place
      while (element && element !== root && !isScroller(element)) element = element.parentElement
      return element === root
    }

    const topOf = element => element.getBoundingClientRect().top

    const stopFor = element => {
      if (!element || !movesWithRoot(element)) return
      const { top, height } = element.getBoundingClientRect()
      const originTop = isDocumentRoot ? 0 : topOf(root) + root.clientTop
      return root.scrollTop + top - originTop + Math.max(0, height - viewport / 2)
    }

    const wasFruitless = stop => fruitlessStops.some(top => Math.abs(top - stop) < viewport / 2)

    const afterFrame = fn => {
      let isDone = false
      const once = () => {
        if (isDone) return
        isDone = true
        fn()
      }
      window.requestAnimationFrame(once)
      after(frameMaxMs, once)
    }

    const scrollInstantly = (target, top) => target.scrollTo({ top, behavior: 'instant' })

    const finish = ({ isOutOfTime = false } = {}) => {
      scrollInstantly(root, startTop)
      resolve({ visits, loaded, isOutOfTime })
    }

    const nextPlace = () => {
      while (index < images.length) {
        const image = images[index++]
        if (visited.has(image) || !isUnloaded(image)) continue
        const element = placeOf(image)
        const stop = stopFor(element)
        if (stop !== undefined && !wasFruitless(stop)) return { image, element, stop }
      }
    }

    const visitNext = () => {
      if (fruitlessVisits >= maxFruitless + loaded) return finish()
      const next = nextPlace()
      if (!next) return finish()
      if (Date.now() - started >= budget) return finish({ isOutOfTime: true })
      visit(next)
    }

    const visit = ({ image, element, stop }) => {
      let frames = 0
      let wasShown = false
      const observer = new window.IntersectionObserver(entries => {
        wasShown ||= entries.some(({ intersectionRatio }) => intersectionRatio > 0)
      })
      visited.add(image)
      visits += 1
      if (!isDocumentRoot) scrollInstantly(window, window.scrollY + topOf(root))
      scrollInstantly(root, stop)
      observer.observe(element)
      const leaveOnceLoaded = () => {
        frames += 1
        if (isUnloaded(image) && frames < visitFrames) return afterFrame(leaveOnceLoaded)
        observer.disconnect()
        if (!isUnloaded(image) || (isPending(image) && wasShown)) {
          loaded += 1
        } else {
          fruitlessStops.push(stop)
          if (wasShown) fruitlessVisits += 1
        }
        visitNext()
      }
      afterFrame(leaveOnceLoaded)
    }

    visitNext()
  })
}

const isContent = type => CONTENT_TYPES.has(type)
const isContentOrImage = type => type === 'image' || isContent(type)

const trackRequests = page => {
  const pending = new Set()
  let lastContentAt = 0
  const add = request => pending.add(request)
  const remove = request => {
    const type = request.resourceType()
    if (pending.delete(request) && isContent(type)) lastContentAt = Date.now()
  }
  page.on('request', add)
  page.on('requestfinished', remove)
  page.on('requestfailed', remove)

  return {
    hasContentSince: time => lastContentAt >= time,
    waitWhileAnswered: async (isAwaited, timeout) => {
      const started = Date.now()
      const isTimeOver = () => Date.now() - started >= timeout
      let awaited = [...pending].filter(request => isAwaited(request.resourceType()))
      let answeredAt = 0
      const isStalled = () => Date.now() - Math.max(started, answeredAt) >= STALL_MS
      while (awaited.length > 0 && !isTimeOver() && !isStalled()) {
        await delay(PENDING_POLL_MS)
        const unanswered = awaited.filter(request => pending.has(request))
        if (unanswered.length < awaited.length) answeredAt = Date.now()
        awaited = unanswered
      }
      const isArriving = Date.now() - Math.max(lastContentAt, answeredAt) < STALL_MS
      return awaited.length > 0 && isTimeOver() && isArriving
    },
    stop: () => {
      page.off('request', add)
      page.off('requestfinished', remove)
      page.off('requestfailed', remove)
    }
  }
}

const loadUnloadedImages = async ({ requests, remaining, visit }) => {
  const total = { visits: 0, loaded: 0 }
  let isCut = await requests.waitWhileAnswered(isContent, remaining())
  let isFirstRound = true
  while (true) {
    const { value } = await pReflect(
      visit({
        budget: Math.max(0, remaining()),
        frameMaxMs: FRAME_MAX_MS,
        maxFruitless: MAX_FRUITLESS_VISITS,
        visitFrames: VISIT_FRAMES,
        isFirstRound
      })
    )
    if (!value) break
    isFirstRound = false
    total.visits += value.visits
    total.loaded += value.loaded
    isCut ||= value.isOutOfTime
    if (value.visits === 0) break
    const waitStartedAt = Date.now()
    const isStillArriving = await requests.waitWhileAnswered(isContentOrImage, remaining())
    isCut ||= isStillArriving
    if (value.loaded === 0 && !requests.hasContentSince(waitStartedAt)) break
  }
  return { ...total, isCut }
}

module.exports = { loadUnloadedImages, trackRequests, visitUnloadedImages }
