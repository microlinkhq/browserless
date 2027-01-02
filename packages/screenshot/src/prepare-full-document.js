'use strict'

const debug = require('debug-logfmt')('browserless:prepare')
const pReflect = require('p-reflect').default
const { setTimeout: delay } = require('node:timers/promises')

const { evaluateIsolated, withPageHelpers } = require('./evaluate-isolated')
const timeSpan = require('./time-span')
const { loadUnloadedImages, trackRequests, visitUnloadedImages } = require('./unloaded-images')
const withLowRes = require('./low-res')

const SCROLL_STEP_MS = 50
const SCROLL_STEP_VIEWPORTS = 0.95
const OVERFLOW_MIN_PX = 200
const OVERFLOW_WAIT_MS = 1500
const PRE_QUIET_MS = 50
const POST_QUIET_MS = 200
const SETTLE_MS = 400
const LOCKED_CONSENT_DETECTION_MS = 750

function findTallestOverflowScroller (minPx) {
  let best = null
  for (const el of document.querySelectorAll('*')) {
    const style = window.getComputedStyle(el)
    if (style.overflowY !== 'auto' && style.overflowY !== 'scroll') continue
    if (el.scrollHeight <= el.clientHeight + minPx) continue
    if (!best || el.scrollHeight > best.scrollHeight) best = el
  }
  return best
}

function replacesDocumentScroll (scroller, minPx) {
  const { scrollHeight } = document.scrollingElement || document.documentElement
  const isDocumentStill = scrollHeight <= window.innerHeight + minPx
  return isDocumentStill || scroller.scrollHeight > scrollHeight
}

function findInnerScrollRoot (minPx) {
  const scroller = findTallestOverflowScroller(minPx)
  return scroller && replacesDocumentScroll(scroller, minPx) ? scroller : null
}

function after (ms, fn) {
  window.AbortSignal.timeout(ms).addEventListener('abort', fn, { once: true })
}

const evaluateInPage = (page, fn, ...args) =>
  evaluateIsolated(
    page,
    withPageHelpers(
      [
        findTallestOverflowScroller,
        replacesDocumentScroll,
        findInnerScrollRoot,
        after,
        visitUnloadedImages
      ],
      fn
    ),
    ...args
  )

const visitImagesFromTheRoot = (page, opts) =>
  evaluateInPage(
    page,
    function visitFromTheRoot (minPx, opts) {
      const root =
        findInnerScrollRoot(minPx) || document.scrollingElement || document.documentElement
      return visitUnloadedImages(root, opts, after)
    },
    OVERFLOW_MIN_PX,
    opts
  )

const waitForOverflowHeight = (page, timeout = OVERFLOW_WAIT_MS) =>
  evaluateInPage(
    page,
    function measureOverflowHeight (timeout, minPx) {
      return new Promise(resolve => {
        const started = Date.now()
        let last = 0
        let stable = 0
        const tick = () => {
          const scroll = findInnerScrollRoot(minPx)
          const height = scroll
            ? scroll.scrollHeight
            : (document.scrollingElement || document.documentElement).scrollHeight
          const viewport = (scroll && scroll.clientHeight) || window.innerHeight
          const tall = height > window.innerHeight + minPx
          if (height === last && tall) {
            if (++stable >= 2) return resolve({ height, viewport })
          } else {
            stable = 0
            last = height
          }
          if (Date.now() - started >= timeout) return resolve({ height, viewport })
          after(tall ? 100 : 150, tick)
        }
        tick()
      })
    },
    timeout,
    OVERFLOW_MIN_PX
  )

function scrollToTop () {
  window.scrollTo(0, 0)
}

function isScrollLocked (minPx) {
  const root = document.scrollingElement || document.documentElement
  const body = document.body
  return (
    !!body &&
    root.scrollHeight <= window.innerHeight + 1 &&
    body.scrollHeight > window.innerHeight + minPx
  )
}

const expandOverflow = (page, minPx = OVERFLOW_MIN_PX) =>
  evaluateInPage(
    page,
    function expandTallestScroller (minPx) {
      const scroll = findInnerScrollRoot(minPx)
      if (!scroll) return false
      let el = scroll
      while (el) {
        const pos = window.getComputedStyle(el).position
        el.style.setProperty('overflow', 'visible', 'important')
        el.style.setProperty('height', 'auto', 'important')
        el.style.setProperty('max-height', 'none', 'important')
        if (pos === 'absolute' || pos === 'fixed') {
          el.style.setProperty('position', 'relative', 'important')
          el.style.setProperty('inset', 'auto', 'important')
        }
        if (el === document.documentElement) break
        el = el.parentElement
      }
      return true
    },
    minPx
  )

const waitForDomStability = ({ idle, timeout } = {}) =>
  new Promise(resolve => {
    if (!document.body) return resolve({ status: 'no-body' })

    let lastChange = performance.now()
    const observer = new window.MutationObserver(() => {
      lastChange = performance.now()
    })
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: false,
      characterData: false
    })

    const deadline = performance.now() + timeout

    ;(function check () {
      const now = performance.now()
      if (now - lastChange >= idle) {
        observer.disconnect()
        return resolve({ status: 'idle' })
      }
      if (now >= deadline) {
        observer.disconnect()
        return resolve({ status: 'timeout' })
      }
      const remaining = Math.min(idle - (now - lastChange), deadline - now)
      window.AbortSignal.timeout(Math.ceil(remaining)).addEventListener('abort', check, {
        once: true
      })
    })()
  })

const settleDom = async (page, { idle, timeout }, label) => {
  const duration = timeSpan()
  const result = await evaluateIsolated(page, waitForDomStability, { idle, timeout })
  debug(label, { ...result, duration: duration() })
}

const isCompleteScroll = scroll =>
  !!scroll?.hasOverflow &&
  Number(scroll.pageHeight) > 0 &&
  scroll.scrolledPx + (scroll.viewport || 0) >= scroll.pageHeight

const quietWindows = timeout => ({
  preQuiet: Math.min(PRE_QUIET_MS, Math.floor(timeout / 20)),
  postQuiet: Math.min(POST_QUIET_MS, Math.floor(timeout / 20))
})

const scrollBudgetOf = timeout => {
  const { preQuiet, postQuiet } = quietWindows(timeout)
  return Math.max(0, timeout - preQuiet - postQuiet)
}

const scrollStepOf = viewport => Math.max(1, Math.floor(viewport * SCROLL_STEP_VIEWPORTS))

const minScrollDuration = ({ height, viewport }, timeout, scrollStepMs = SCROLL_STEP_MS) =>
  Math.min(scrollBudgetOf(timeout), Math.ceil(height / scrollStepOf(viewport)) * scrollStepMs)

const remainingScrollDuration = (
  { pageHeight, scrolledPx, viewport, steps, duration, steppingDuration },
  scrollBudget
) => {
  const remainingSteps = Math.ceil((pageHeight - scrolledPx) / scrollStepOf(viewport))
  const atMeasuredPace = Math.ceil((remainingSteps * steppingDuration) / steps)
  return Math.max(0, Math.min(scrollBudget - duration, atMeasuredPace))
}

class ScrollStop extends Error {
  constructor (reason) {
    super('onScrollStep stopped the scroll')
    this.reason = reason
  }
}

const throwIfStopped = result => {
  if (result.isRejected && result.reason instanceof ScrollStop) throw result.reason.reason
  return result
}

function resumeScroll (stop) {
  return globalThis.browserlessResumeScroll(stop)
}

const isPendingAfter = async (ask, ms) => {
  const timer = new AbortController()
  const expiry = delay(Math.max(0, ms), true, { signal: timer.signal })
  try {
    return await Promise.race([ask().then(() => false), expiry])
  } finally {
    timer.abort()
  }
}

const followScrollSteps = async (page, scroll, scrollBudget, onScrollStep) => {
  while (scroll?.paused) {
    const step = {
      height: scroll.pageHeight,
      scrolled: Math.min(scroll.scrolledPx, scroll.pageHeight),
      duration: scroll.duration,
      remainingDuration: remainingScrollDuration(scroll, scrollBudget)
    }
    let isExpired
    try {
      const ask = async () => onScrollStep(step)
      isExpired = await isPendingAfter(ask, scrollBudget - scroll.duration)
    } catch (error) {
      await pReflect(evaluateIsolated(page, resumeScroll, true))
      throw new ScrollStop(error)
    }
    scroll = await evaluateIsolated(page, resumeScroll, isExpired)
  }
  return scroll
}

const scrollThroughPage = async (
  page,
  timeout,
  { onScrollStep, lockScrollRoot = false, scrollStepMs = SCROLL_STEP_MS }
) => {
  const { preQuiet, postQuiet } = quietWindows(timeout)
  const scrollBudget = scrollBudgetOf(timeout)
  const duration = timeSpan()

  if (preQuiet > 0) {
    await settleDom(page, { idle: preQuiet / 2, timeout: preQuiet }, 'waitForDomStability:pre')
  }

  const firstScroll = await evaluateInPage(
    page,
    function scrollDocument (
      scrollBudget,
      stepMs,
      stepViewports,
      minPx,
      lockScrollRoot,
      pausesEachStep
    ) {
      return new Promise(resolve => {
        let report = resolve
        const doc = () => document.scrollingElement || document.documentElement
        let root = null
        let isRootLocked = false
        let pageHeight = doc() ? doc().scrollHeight : 0
        let viewport = window.innerHeight
        let currentScrollPosition = 0
        let isUnrendered = false
        let steps = 0
        let steppingStarted
        const scrollStarted = Date.now()

        const readSize = () => {
          if (root) {
            pageHeight = root.scrollHeight
            viewport = root.clientHeight || window.innerHeight
          } else {
            const el = doc()
            pageHeight = el ? el.scrollHeight : 0
            viewport = window.innerHeight
          }
        }

        const scrollOn = next => {
          if (next === root) return
          if (root) root.scrollTop = 0
          root = next
          if (root) root.scrollTop = 0
          window.scrollTo(0, root ? window.scrollY + root.getBoundingClientRect().top : 0)
          currentScrollPosition = 0
          isUnrendered = true
        }

        const measure = () => {
          const keepsRoot = root?.isConnected && replacesDocumentScroll(root, minPx)
          if (!isRootLocked && !keepsRoot) scrollOn(findInnerScrollRoot(minPx))
          readSize()
        }

        const finish = () => {
          window.scrollTo(0, 0)
          if (root) root.scrollTop = 0
          report({
            hasOverflow: !!root,
            pageHeight,
            viewport,
            scrolledPx: currentScrollPosition,
            duration: Date.now() - scrollStarted
          })
        }

        const pause = () => {
          globalThis.browserlessResumeScroll = stop =>
            new Promise(resolve => {
              report = resolve
              if (stop) return finish()
              scrollNext()
            })
          readSize()
          report({
            paused: true,
            pageHeight,
            viewport,
            scrolledPx: currentScrollPosition,
            steps,
            duration: Date.now() - scrollStarted,
            steppingDuration: Date.now() - steppingStarted
          })
        }

        const scrollNext = () => {
          measure()
          const step = Math.max(1, Math.floor(viewport * stepViewports))
          if (currentScrollPosition >= pageHeight || Date.now() - scrollStarted >= scrollBudget) {
            return finish()
          }
          if (isUnrendered) {
            isUnrendered = false
            return after(stepMs, scrollNext)
          }
          if (steps === 0) steppingStarted = Date.now()
          if (root) root.scrollBy(0, step)
          else window.scrollBy(0, step)
          isRootLocked = lockScrollRoot
          currentScrollPosition += step
          steps += 1
          after(stepMs, pausesEachStep ? pause : scrollNext)
        }

        measure()
        if (pageHeight <= viewport + 1 && !root) {
          const waitUntil = scrollStarted + Math.min(1000, Math.floor(scrollBudget / 4))
          const waitForRoot = () => {
            measure()
            if (root || Date.now() >= waitUntil) return scrollNext()
            after(stepMs, waitForRoot)
          }
          return waitForRoot()
        }
        scrollNext()
      })
    },
    scrollBudget,
    scrollStepMs,
    SCROLL_STEP_VIEWPORTS,
    OVERFLOW_MIN_PX,
    lockScrollRoot,
    !!onScrollStep
  )
  const scroll = await followScrollSteps(page, firstScroll, scrollBudget, onScrollStep)
  debug('scrollFullPage', { ...scroll, duration: duration() })

  if (postQuiet > 0) {
    await settleDom(
      page,
      { idle: Math.min(100, postQuiet / 2), timeout: postQuiet },
      'waitForDomStability:post'
    )
  }

  const hydrated = isCompleteScroll(scroll)
  return { ...scroll, hydrated, duration: duration() }
}

const atScrollResolution = (page, lowResScroll, scroll) =>
  lowResScroll ? withLowRes(page, scroll) : scroll()

const scrollFullPageToLoadContent = (page, timeout, { lowResScroll = false, ...opts } = {}) =>
  atScrollResolution(page, lowResScroll, () => scrollThroughPage(page, timeout, opts))

const resolveScrollTimeout = (goto, timeout) => goto.timeouts.goto(timeout)

// A hydrate scroll spends up to half the remaining budget and the capture after
// it still needs time. Below this there is not enough left for both.
const HYDRATE_MIN_BUDGET_MS = 1000
const HYDRATE_MAX_SCROLL_MS = 5000

const measureOverflow = async (page, scrollTimeout) => {
  const { value } = await pReflect(
    waitForOverflowHeight(page, Math.min(OVERFLOW_WAIT_MS, Math.round(scrollTimeout / 8)))
  )
  return value
}

const askBeforeScroll = async (overflow, scrollTimeout, { beforeScroll, scrollStepMs }) => {
  if (!beforeScroll || !(overflow?.height > 0)) return
  await beforeScroll({
    height: overflow.height,
    minDuration: minScrollDuration(overflow, scrollTimeout, scrollStepMs)
  })
}

const tryHydrateScroll = async (
  page,
  remaining,
  { beforeScroll, scrollTimeout, ...scrollOpts } = {}
) => {
  if (remaining <= HYDRATE_MIN_BUDGET_MS) return { hydrated: false, info: {} }
  const hydrateTimeout = Math.min(remaining / 2, HYDRATE_MAX_SCROLL_MS)
  if (beforeScroll) {
    const overflow = await measureOverflow(page, hydrateTimeout)
    await askBeforeScroll(overflow, scrollTimeout, { beforeScroll, ...scrollOpts })
  }
  const hydrate = throwIfStopped(
    await pReflect(scrollFullPageToLoadContent(page, hydrateTimeout, scrollOpts))
  )
  return {
    hydrated: !hydrate.isRejected && !!hydrate.value?.hydrated,
    info: hydrate.isRejected ? {} : hydrate.value
  }
}

const loadContent = async (
  page,
  {
    scrollTimeout,
    elapsed,
    spent,
    scrolled,
    beforeScroll,
    lowResScroll,
    requests = trackRequests(page),
    ...scrollOpts
  }
) => {
  const scrollAndVisit = async () => {
    if (!scrolled) {
      throwIfStopped(await pReflect(scrollThroughPage(page, scrollTimeout, scrollOpts)))
      debug('prepareFullDocument:scroll', { duration: elapsed() })
    } else {
      debug('prepareFullDocument:skipScroll', { duration: elapsed() })
    }

    const settleMs = Math.min(SETTLE_MS, Math.max(0, scrollTimeout - elapsed()))
    if (settleMs > 0) {
      await pReflect(page.waitForNetworkIdle({ idleTime: 200, concurrency: 2, timeout: settleMs }))
    }

    const images = await loadUnloadedImages({
      requests,
      remaining: () => scrollTimeout - spent - elapsed(),
      visit: opts => visitImagesFromTheRoot(page, opts)
    })
    debug('prepareFullDocument:unloadedImages', { ...images, duration: elapsed() })
    return images
  }

  try {
    if (!scrolled) {
      const overflow = await measureOverflow(page, scrollTimeout)
      debug('prepareFullDocument:overflowHeight', {
        height: overflow?.height ?? null,
        duration: elapsed()
      })
      await askBeforeScroll(overflow, scrollTimeout, { beforeScroll, ...scrollOpts })
    }
    return await atScrollResolution(page, lowResScroll, scrollAndVisit)
  } finally {
    requests.stop()
  }
}

const prepareFullDocument = async (
  page,
  { goto, timeout, spent = 0, scrolled = false, ...loadOpts } = {}
) => {
  const scrollTimeout = resolveScrollTimeout(goto, timeout)
  const elapsed = timeSpan()
  const images = await loadContent(page, { scrollTimeout, elapsed, spent, scrolled, ...loadOpts })

  const locked = await pReflect(evaluateIsolated(page, isScrollLocked, OVERFLOW_MIN_PX))
  await goto.waitForConsent(page, {
    timeout: goto.timeouts.postNavigationStep(timeout),
    detectFor: locked.value === true ? LOCKED_CONSENT_DETECTION_MS : 0
  })
  await pReflect(evaluateIsolated(page, scrollToTop))
  debug('prepareFullDocument:consent', { duration: elapsed() })

  const expandResult = await pReflect(expandOverflow(page))
  const expanded = !expandResult.isRejected && expandResult.value
  debug('prepareFullDocument:expandOverflow', { expanded, duration: elapsed() })

  return { expanded, duration: elapsed(), scrolled, isContentCut: images.isCut }
}

module.exports = {
  OVERFLOW_MIN_PX,
  findTallestOverflowScroller,
  minScrollDuration,
  remainingScrollDuration,
  waitForDomStability,
  expandOverflow,
  scrollFullPageToLoadContent,
  prepareFullDocument,
  resolveScrollTimeout,
  tryHydrateScroll
}
