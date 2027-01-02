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
    const unseen = []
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

    const stopFor = (element, { isFromTop = false } = {}) => {
      if (!element || !movesWithRoot(element)) return
      const { top, height } = element.getBoundingClientRect()
      const originTop = isDocumentRoot ? 0 : topOf(root) + root.clientTop
      const hiddenAbove = isFromTop ? 0 : Math.max(0, height - viewport / 2)
      return root.scrollTop + top - originTop + hiddenAbove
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

    const placeFor = (image, opts) => {
      const element = placeOf(image)
      const stop = stopFor(element, opts)
      if (stop !== undefined) return { image, element, stop }
    }

    const nextPlace = () => {
      while (index < images.length) {
        const image = images[index++]
        if (visited.has(image) || !isUnloaded(image)) continue
        const place = placeFor(image)
        if (place && !wasFruitless(place.stop)) return place
      }
    }

    const nextRetry = () => {
      while (unseen.length > 0) {
        const image = unseen.shift()
        const place = isUnloaded(image) && placeFor(image, { isFromTop: true })
        if (place) return { ...place, isRetry: true }
      }
    }

    const isTallerThanItsVisit = element => element.getBoundingClientRect().height > viewport / 2

    const visitNext = () => {
      const isCapped = fruitlessVisits >= maxFruitless + loaded
      const next = (!isCapped && nextPlace()) || nextRetry()
      if (!next) return finish()
      if (Date.now() - started >= budget) return finish({ isOutOfTime: true })
      visit(next)
    }

    const visit = ({ image, element, stop, isRetry }) => {
      let frames = 0
      let isObserved = false
      let wasShown = false
      const observer = new window.IntersectionObserver(entries => {
        isObserved = true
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
        } else if (!isRetry) {
          fruitlessStops.push(stop)
          if (wasShown) fruitlessVisits += 1
          else if (!isObserved || isTallerThanItsVisit(element)) unseen.push(image)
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
  let lastAnsweredAt = 0
  const add = request => pending.add(request)
  const remove = request => {
    const type = request.resourceType()
    if (!pending.delete(request) || !isContentOrImage(type)) return
    lastAnsweredAt = Date.now()
    if (isContent(type)) lastContentAt = lastAnsweredAt
  }
  page.on('request', add)
  page.on('requestfinished', remove)
  page.on('requestfailed', remove)

  return {
    hasContentSince: time => lastContentAt >= time,
    isArriving: () =>
      Date.now() - lastAnsweredAt < STALL_MS &&
      [...pending].some(request => isContentOrImage(request.resourceType())),
    waitWhileAnswered: async (isAwaited, timeout) => {
      const started = Date.now()
      const isTimeOver = () => Date.now() - started >= timeout
      let awaited = [...pending].filter(request => isAwaited(request.resourceType()))
      let lastAnswerAt = started
      while (awaited.length > 0 && !isTimeOver() && Date.now() - lastAnswerAt < STALL_MS) {
        await delay(PENDING_POLL_MS)
        const unanswered = awaited.filter(request => pending.has(request))
        if (unanswered.length < awaited.length) lastAnswerAt = Date.now()
        awaited = unanswered
      }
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
  let isImageUnreached = false
  await requests.waitWhileAnswered(isContent, remaining())
  while (true) {
    const visitStartedAt = Date.now()
    const { value } = await pReflect(
      visit({
        budget: Math.max(0, remaining()),
        frameMaxMs: FRAME_MAX_MS,
        maxFruitless: MAX_FRUITLESS_VISITS,
        visitFrames: VISIT_FRAMES,
        isFirstRound: total.visits === 0
      })
    )
    if (!value) break
    total.visits += value.visits
    total.loaded += value.loaded
    isImageUnreached ||= value.isOutOfTime
    if (value.visits === 0) break
    await requests.waitWhileAnswered(isContentOrImage, remaining())
    if (value.loaded === 0 && !requests.hasContentSince(visitStartedAt)) break
  }
  const isCut = isImageUnreached || (remaining() <= 0 && requests.isArriving())
  return { ...total, isCut }
}

module.exports = { loadUnloadedImages, trackRequests, visitUnloadedImages }
