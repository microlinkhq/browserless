'use strict'

const pReflect = require('p-reflect').default
const { setTimeout: delay } = require('node:timers/promises')

const CONTENT_TYPES = new Set(['fetch', 'script', 'xhr'])
const STALL_MS = 2000
const PENDING_POLL_MS = 20
const VISIT_FRAMES = 6
const FRAME_MAX_MS = 200
const MAX_FRUITLESS_VISITS = 3

function visitUnloadedImages (root, { budget, frameMaxMs, maxFruitless, visitFrames }, after) {
  return new Promise(resolve => {
    const viewport = window.innerHeight
    const visited = (globalThis.browserlessVisitedImages ??= new WeakSet())
    const images = [...document.images]
    const fruitlessStops = []
    const started = Date.now()
    let visits = 0
    let loaded = 0
    let index = 0

    const isDeferred = image => image.loading === 'lazy' && image.hasAttribute('src')
    const isRendered = element => element.getClientRects().length > 0
    const isUnloaded = image =>
      isDeferred(image)
        ? !image.complete && isRendered(image)
        : !image.hasAttribute('src') && !image.currentSrc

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
      return !element || element === root
    }

    const stopFor = image => {
      const element = placeOf(image)
      if (!element || !movesWithRoot(element)) return
      const place = element.getBoundingClientRect()
      const top = root.scrollTop + place.top + Math.max(0, place.height - viewport / 2)
      return Math.max(0, Math.min(top, root.scrollHeight - root.clientHeight))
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

    const finish = () => resolve({ visits, loaded })

    const visitNext = () => {
      const isWorthIt = fruitlessStops.length < maxFruitless + loaded
      if (!isWorthIt || Date.now() - started >= budget) return finish()
      while (index < images.length) {
        const image = images[index++]
        if (visited.has(image) || !isUnloaded(image)) continue
        const stop = stopFor(image)
        if (stop !== undefined && !wasFruitless(stop)) return visit(image, stop)
      }
      finish()
    }

    const visit = (image, stop) => {
      let frames = 0
      visited.add(image)
      visits += 1
      root.scrollTo({ top: stop, behavior: 'instant' })
      const leaveOnceLoaded = () => {
        frames += 1
        if (isUnloaded(image) && frames < visitFrames) return afterFrame(leaveOnceLoaded)
        if (isDeferred(image) || !isUnloaded(image)) loaded += 1
        else fruitlessStops.push(stop)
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
    if (pending.delete(request) && isContent(request.resourceType())) lastContentAt = Date.now()
  }
  page.on('request', add)
  page.on('requestfinished', remove)
  page.on('requestfailed', remove)

  return {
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
      return awaited.length > 0 && isTimeOver() && Date.now() - lastContentAt < STALL_MS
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
  while (remaining() > 0) {
    const { value } = await pReflect(
      visit({
        budget: remaining(),
        frameMaxMs: FRAME_MAX_MS,
        maxFruitless: MAX_FRUITLESS_VISITS,
        visitFrames: VISIT_FRAMES
      })
    )
    if (!value) break
    total.visits += value.visits
    total.loaded += value.loaded
    if (value.loaded === 0) break
    const isStillArriving = await requests.waitWhileAnswered(isContentOrImage, remaining())
    isCut = isStillArriving || remaining() <= 0
  }
  return { ...total, isCut }
}

module.exports = { loadUnloadedImages, trackRequests, visitUnloadedImages }
