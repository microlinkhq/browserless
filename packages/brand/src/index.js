'use strict'

const createGoto = require('@browserless/goto')
const { createCapture, SCREENSHOT_DEFAULT_OPTS } = require('@browserless/screenshot')
const {
  browserTimeout,
  contextDisconnected,
  ensureError,
  isContextDestroyed
} = require('@browserless/errors')
const pTimeout = require('p-timeout').default

const derive = require('./derive')
const EMPTY_RAW = require('./derive/empty-raw')
const { MAX_TALLY_ENTRIES, MAX_FAMILY_LENGTH, MAX_FONT_FACES } = require('./limits')
const { enableDomains, readStylesheets, readStates, BASE_STATE, FORCED_STATES } = require('./cdp')
const collect = require('./page/collect')
const readyClipImages = require('./page/ready-clip-images')
const { renderDeferred, stopRenderingDeferred } = require('./page/deferred')
const { findScrollingLayers, forgetScrollingLayers } = require('./page/scrolling-layers')
const readCandidateStates = require('./page/read-states')
const { recordRunningTransitions, finishForcedTransitions } = require('./page/transitions')
const { pageScript } = require('./page/script')
const { readWordmark, uncoverWordmark, recoverWordmark } = require('./page/wordmark')
const { measureScreen, candidateBoxes, probeCandidates } = require('./page/screen')
const { decode } = require('./pixels/image')
const { samplePaint, awaitsReveal } = require('./pixels/sample')
const { planWindows, readFills, applyFills } = require('./pixels/fills')
const { mergeRevealed } = require('./derive/merge-revealed')
const protocol = require('./session')
const { RAN_OUT, createRunOut, withinHalfOfLeft } = require('./run-out')
const createSteps = require('./steps')
const { installClock, createClock } = require('./clock')

const CANDIDATES_KEY = '__browserlessBrandCandidates'
const DEFAULT_TIMEOUT = 10000
const CLEANUP_TIMEOUT = 1200
const TEARDOWN_TIMEOUT = 2000
const SCREENS_DEADLINE_SHARE = 0.35
const SCREENS_END_DEADLINE_SHARE = 0.5
const DOMAINS_DEADLINE_SHARE = 0.75
const FILLS_DEADLINE_SHARE = 0.85
const RELEASE_DEADLINE_SHARE = 0.87
const FINISH_DEADLINE_SHARE = 0.9
const LOADED_DEADLINE_SHARE = 0.5
const LOAD_GRACE_MS = 1000
const SWAP_POLL_MS = 10
const LATE_REVEAL_MS = 600
const PAUSE_STEP_MS = 50
const MAX_SCREENS = 20
const MAX_STATE_WINDOWS = 3
const SCREEN_SCALE = 0.25
const CAPTURE_TIMEOUT = 3000
const STATE_SCALE = 0.5
const MAX_SESSION_BYTES = 16 * 1024 * 1024
const WORDMARK_SHARE = 0.15
const WORDMARK_RESTORE_TIMEOUT = 250
const WORDMARK_SCALE = 2
const WORDMARK_LIMITS = {
  maxLinksChecked: 512,
  maxLogoElements: 64,
  maxTextNodes: 64,
  maxSourceLength: 64 * 1024,
  topBand: 200
}
const MAX_WORDMARK_CLIP = { width: 800, height: 300 }
const COVER_GRID = 3
const PAGE_LIMITS = {
  maxElements: 5000,
  maxTallyEntries: MAX_TALLY_ENTRIES,
  maxFamilyLength: MAX_FAMILY_LENGTH,
  maxFontFaces: MAX_FONT_FACES,
  maxVariables: 2000,
  maxVariableLength: 200
}

const CONTEXT_LOST = contextDisconnected().code
const DOCUMENT_REPLACED = 'brand:document-replaced'
const inMarkedDocument = (fn, options) =>
  `globalThis[${JSON.stringify(options.documentKey)}] === document.documentElement ? ${pageScript(
    fn,
    options
  )} : ${JSON.stringify(DOCUMENT_REPLACED)}`

const markReadableDocument = ({ documentKey, loadGraceMs, waits }) => {
  const isParsed = document.readyState !== 'loading'
  const hasSettled = () => {
    const [navigation] = performance.getEntriesByType('navigation')
    return isParsed && performance.now() - (navigation?.domInteractive ?? 0) >= loadGraceMs
  }
  if (waits && document.readyState !== 'complete' && !hasSettled()) return null
  globalThis[documentKey] = document.documentElement
  return isParsed
}
const clearCandidates = ({ candidatesKey, documentKey }) => {
  delete globalThis[candidatesKey]
  delete globalThis[`${candidatesKey}:transitions`]
  delete globalThis[`${candidatesKey}:layers`]
  delete globalThis[`${candidatesKey}:clipImages`]
  delete globalThis[`${candidatesKey}:placed`]
  delete globalThis[`${candidatesKey}:shown`]
  delete globalThis[`${candidatesKey}:wordmark`]
  delete globalThis[documentKey]
}
const listCandidates = candidatesKey => globalThis[candidatesKey] ?? []

let extractions = 0
const nextCandidatesKey = () => `${CANDIDATES_KEY}${++extractions}`

const realm = page => page.mainFrame().isolatedRealm()
const isDetached = page => page._client().detached

const candidateBackendIds = async (page, candidatesKey) => {
  const handle = await realm(page).evaluateHandle(listCandidates, candidatesKey)
  try {
    const properties = await handle.getProperties()
    const elements = [...properties.entries()]
      .filter(([index]) => /^\d+$/.test(index))
      .sort(([a], [b]) => a - b)
      .map(([, property]) => property.asElement())
    try {
      return await Promise.all(elements.map(element => element.backendNodeId()))
    } finally {
      await Promise.allSettled(elements.map(element => element.dispose()))
    }
  } finally {
    await handle.dispose()
  }
}

const noop = () => {}
const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds))

const needsStylesheets = groups => groups.layout !== false || groups.typography !== false

const isCapturable = ({ width, height }) =>
  width <= MAX_WORDMARK_CLIP.width && height <= MAX_WORDMARK_CLIP.height

const captureWordmark = async (session, clip) => {
  const { data } = await session.send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
    clip: { ...clip, scale: WORDMARK_SCALE }
  })
  return {
    url: `data:image/png;base64,${data}`,
    width: Math.round(clip.width * WORDMARK_SCALE),
    height: Math.round(clip.height * WORDMARK_SCALE)
  }
}

const wordmarkOptionOf = option => (option ? { screenshot: option.screenshot === true } : null)

const captureArea = async (session, scale, { scrollY, width, height }) => {
  const { cssLayoutViewport } = await session.send('Page.getLayoutMetrics')
  const { data } = await session.send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
    clip: { x: cssLayoutViewport.pageX, y: scrollY, width, height, scale }
  })
  return decode(data)
}

const loaderOf = page => page.mainFrame()._loaderId

const run = async (
  { page, connect, cleanups, steps, isAbandoned, isSwapped, deadlineAt, timeout, onMarked },
  { groups, logoColors, wordmark: wordmarkOption }
) => {
  const candidatesKey = nextCandidatesKey()
  const options = { ...PAGE_LIMITS, candidatesKey, documentKey: `${candidatesKey}:document` }
  const evaluate = fn => realm(page).evaluate(fn, options)
  const evaluateMarked = (fn, extra) =>
    realm(page).evaluate(inMarkedDocument(fn, { ...options, ...extra }))
  const readDocument = async (fn, extra) => {
    const value = await evaluateMarked(fn, extra)
    if (value !== DOCUMENT_REPLACED) return value
    replaced = true
    throw contextDisconnected()
  }
  let replaced = false
  const isReplaced = () => replaced || isSwapped()
  const step = async promise => {
    const value = await promise.catch(error => {
      if (isContextDestroyed(error)) replaced = true
      throw isReplaced() ? contextDisconnected() : error
    })
    if (isAbandoned()) throw new Error('Brand extraction abandoned')
    if (isReplaced()) throw contextDisconnected()
    return value
  }
  const withColors = groups.colors !== false
  const withComponents = groups.components !== false
  const withStylesheets = needsStylesheets(groups)
  const withGroups = withColors || withStylesheets || withComponents
  cleanups.push(() => evaluate(clearCandidates))
  cleanups.push(() => evaluate(stopRenderingDeferred))
  const markOnceReadable = async () => {
    while (true) {
      const loaderId = loaderOf(page)
      const isParsed = await step(
        realm(page).evaluate(markReadableDocument, {
          ...options,
          loadGraceMs: LOAD_GRACE_MS,
          waits: Date.now() < deadlineAt(LOADED_DEADLINE_SHARE)
        })
      )
      if (isParsed !== null) {
        onMarked(loaderId)
        return isParsed
      }
      await step(delay(PAUSE_STEP_MS))
    }
  }
  const isParsed = await steps.track('markReadable', markOnceReadable)
  let incomplete = !isParsed
  let cutShort = false
  const openSession = () =>
    connect({
      budget: MAX_SESSION_BYTES,
      onExceeded: () => {
        cutShort = true
        incomplete = true
      }
    })
  const connectSession = async () => {
    const opened = await steps.track('connect', openSession).catch(() => null)
    opened?.on('DOM.documentUpdated', () => {
      replaced = true
    })
    return opened
  }
  let sessionOpened
  const sessionOnce = () => (sessionOpened ??= connectSession())
  await step(steps.track('renderDeferred', () => evaluate(renderDeferred)))
  const home = await step(
    steps.track('readScroll', () => evaluate(() => ({ top: window.scrollY, left: window.scrollX })))
  )
  const readRenderedWordmark = async ({ within }) => {
    const found = await step(within(readDocument(readWordmark, WORDMARK_LIMITS)))
    if (!found) return null
    let { clip, ...read } = found
    if (!wordmarkOption.screenshot) return read
    if (!isCapturable(clip)) return { ...read, screenshot: null }
    const recover = () => evaluate(recoverWordmark)
    const restore = () =>
      pTimeout(readDocument(recoverWordmark), {
        milliseconds: withinHalfOfLeft(WORDMARK_RESTORE_TIMEOUT, deadlineAt(1)),
        fallback: noop
      })
    const shoot = async () => {
      const session = await step(within(sessionOnce()))
      if (!session) return null
      cleanups.push(recover)
      const uncover = () => step(within(readDocument(uncoverWordmark, { clip, grid: COVER_GRID })))
      if (!(await uncover())) {
        const again = await step(within(readDocument(readWordmark, WORDMARK_LIMITS)))
        if (!again) return null
        ;({ clip, ...read } = again)
        if (!isCapturable(clip) || !(await uncover())) return null
      }
      return step(within(captureWordmark(session, clip)))
    }
    const screenshot = await steps.track('captureWordmark', shoot).catch(() => null)
    await step(restore())
    if (!screenshot && isCapturable(clip)) incomplete = true
    return { ...read, screenshot }
  }
  const readWordmarkWithin = async () => {
    const runOut = createRunOut(Date.now() + timeout * WORDMARK_SHARE)
    try {
      return await readRenderedWordmark(runOut)
    } catch (error) {
      if (error !== RAN_OUT) throw error
      incomplete = true
      return null
    } finally {
      runOut.stop()
    }
  }
  const wordmark = wordmarkOption
    ? await steps.track('readWordmark', readWordmarkWithin)
    : undefined
  const withWordmark = result => (wordmarkOption ? { ...result, wordmark } : result)
  if (!withGroups) return withWordmark({ partial: incomplete })
  cleanups.push(() =>
    realm(page).evaluate(forgetScrollingLayers, {
      ...options,
      home: isReplaced() ? null : home,
      waitsForRest: !isAbandoned()
    })
  )
  await step(steps.track('findScrollingLayers', () => readDocument(findScrollingLayers)))
  await step(steps.track('readyClipImages', () => readDocument(readyClipImages)))
  const raw = (await step(steps.track('collect', () => readDocument(collect)))) ?? EMPTY_RAW
  const sampled = ({ screens = [], late = [], lateScrollY = 0 }) =>
    raw.document
      ? steps.time('samplePaint', () =>
        samplePaint({ layers: raw.layers, document: raw.document, screens, late, lateScrollY })
      )
      : { paint: [], revealedRoots: [], unmaskedRoots: [] }
  const deriveFrom = ({
    paint = sampled({}).paint,
    revealed = null,
    fills = {},
    states = {},
    stylesheets = []
  }) => {
    const shown = applyFills(
      { ...mergeRevealed(raw, revealed), paint },
      states,
      fills,
      Object.keys(FORCED_STATES)
    )
    return withWordmark({
      ...steps.time('derive', () =>
        derive(shown.raw, { stylesheets, states: shown.states, groups, logoColors })
      ),
      partial: incomplete
    })
  }

  const frameId = page.mainFrame()._id
  const session = await step(sessionOnce())
  if (!session) {
    incomplete = true
    return deriveFrom({})
  }
  const unlessCutShort = (promise, fallback) =>
    promise.catch(error => {
      if (cutShort) return fallback
      throw error
    })
  const pastShare = share => Date.now() > deadlineAt(share)
  const untilShare = async (read, share, fallback) => {
    const giveUp = () => {
      incomplete = true
      return fallback
    }
    const milliseconds = deadlineAt(share) - Date.now()
    return milliseconds > 0 ? pTimeout(read(), { milliseconds, fallback: giveUp }) : giveUp()
  }
  const viewport = raw.viewport
  let onNavigated = noop
  const navigated = new Promise((resolve, reject) => {
    onNavigated = frame => {
      if (frame !== page.mainFrame()) return
      replaced = true
      reject(contextDisconnected())
    }
  })
  navigated.catch(noop)
  page.on('framenavigatednewdocument', onNavigated)
  cleanups.push(() => page.off('framenavigatednewdocument', onNavigated))
  let capturing = true
  const capture = async (name, scale, area) => {
    if (!capturing) return null
    const captureWithin = () =>
      Promise.race([
        pTimeout(captureArea(session, scale, area), {
          milliseconds: CAPTURE_TIMEOUT,
          fallback: () => null
        }),
        navigated
      ])
    const image = await step(steps.track(name, captureWithin))
    if (!image) {
      capturing = false
      incomplete = true
    }
    return image
  }

  const scrollTo = (fn, extra) => step(readDocument(fn, extra))
  const indicesWith = trait => raw.layers.flatMap((layer, index) => (layer[trait] ? [index] : []))
  const masked = indicesWith('masked')
  const wiped = indicesWith('wiped')
  const dormant = indicesWith('dormant')
  const roots = indicesWith('root')
  const measure = extra =>
    steps.track('measureScreen', () => scrollTo(measureScreen, { ...extra, masked, wiped }))
  const clock = createClock(page, { present: dormant.length > 0 })
  cleanups.push(clock.resume)
  const advanceClock = () => step(steps.track('clockAdvance', clock.advance))
  await step(steps.track('clockStart', clock.start))

  const indicesOf = screen => (screen ? screen.rects.map(([index]) => index) : [])
  const recordAfter = (screen, { tracked, before }) =>
    screen && Object.assign(screen, { after: tracked, afterScrollY: before })
  const measureAfterJump = async (top, previous, { within, check }) => {
    const { before, tracked } = await within(
      measure({ top, track: indicesOf(previous), readsScreen: false })
    )
    recordAfter(previous, { tracked, before })
    await advanceClock()
    check()
    const screen = await within(measure({ top, settled: true }))
    return { ...screen, before, tracked }
  }
  const captureScreens = async () => {
    const screens = []
    const runOut = createRunOut(deadlineAt(SCREENS_END_DEADLINE_SHARE))
    const { within, stop } = runOut
    try {
      for (let index = 0; index < MAX_SCREENS && raw.document; index++) {
        if (pastShare(SCREENS_DEADLINE_SHARE)) {
          incomplete = true
          break
        }
        const previous = screens.at(-1)
        const top = index * viewport.height
        const screen = clock.isPresent()
          ? await measureAfterJump(top, previous, runOut)
          : await within(measure({ top, track: indicesOf(previous) }))
        recordAfter(previous, screen)
        if (
          previous &&
          (screen.before !== previous.scrollY || screen.scrollY <= previous.scrollY)
        ) {
          break
        }
        const image = await within(capture('captureScreen', SCREEN_SCALE, screen))
        if (!image) break
        screens.push({ ...screen, image, scale: SCREEN_SCALE })
        if (screen.scrollY + screen.height >= raw.document.height) break
      }
      const last = screens.at(-1)
      if (last && !last.after) {
        recordAfter(last, await within(measure({ top: null, track: indicesOf(last) })))
      }
    } catch (error) {
      if (error !== RAN_OUT) throw error
      incomplete = true
    } finally {
      stop()
    }
    return screens
  }
  let screensEndedAt = 0
  const pause = async milliseconds => {
    const until = Date.now() + milliseconds
    while (Date.now() < until && !pastShare(FILLS_DEADLINE_SHARE)) {
      await step(delay(Math.min(PAUSE_STEP_MS, until - Date.now())))
    }
  }
  const finish = async ({ screens, ...parts }) => {
    if (!screens.length) return deriveFrom(parts)
    if (clock.isPresent() && !pastShare(FINISH_DEADLINE_SHARE)) await advanceClock()
    if (!clock.isPresent() && awaitsReveal({ layers: raw.layers, screens })) {
      await steps.track('lateReveal', () => pause(screensEndedAt + LATE_REVEAL_MS - Date.now()))
    }
    const measureLate = () =>
      untilShare(() => measure({ top: null, track: dormant }), FINISH_DEADLINE_SHARE, {
        tracked: [],
        before: 0
      })
    const { tracked: late, before: lateScrollY } = await step(
      steps.track('lateMeasure', measureLate)
    )
    const { paint, revealedRoots, unmaskedRoots } = sampled({ screens, late, lateScrollY })
    const readRevealed = () =>
      readDocument(readyClipImages).then(() =>
        readDocument(collect, {
          scope: 'revealed',
          revealed: revealedRoots,
          unmasked: unmaskedRoots,
          roots
        })
      )
    const revealed = revealedRoots.length
      ? await step(
        steps.track('readRevealed', () => untilShare(readRevealed, FINISH_DEADLINE_SHARE, null))
      )
      : null
    return deriveFrom({ ...parts, paint, revealed })
  }
  const screens = withColors
    ? await step(steps.track('captureScreens', () => unlessCutShort(captureScreens(), [])))
    : []
  screensEndedAt = Date.now()
  if (!withStylesheets && !withComponents) return finish({ screens })
  await step(steps.track('clockResume', clock.resume))

  const enabled = settleWithin(
    enableDomains(session, frameId),
    Math.max(0, deadlineAt(DOMAINS_DEADLINE_SHARE) - Date.now()),
    () => {
      cutShort = true
      incomplete = true
      session.detach()
    }
  )
  const headers = await step(steps.track('enableDomains', () => unlessCutShort(enabled, [])))
  const stylesheetsRead = withStylesheets
    ? steps.track('readStylesheets', () =>
      unlessCutShort(
        readStylesheets(session, headers, {
          deadline: deadlineAt(FILLS_DEADLINE_SHARE),
          onRanOut: () => {
            incomplete = true
          }
        }),
        []
      )
    )
    : Promise.resolve([])

  const fills = { [BASE_STATE]: {} }
  const readShownFills = async (windows, shown) => {
    for (const { top, candidates } of windows) {
      const { scrollY, points } = await steps.track('probeCandidates', () =>
        scrollTo(probeCandidates, { top })
      )
      if (pastShare(FILLS_DEADLINE_SHARE)) break
      const image = await capture('captureState', STATE_SCALE, {
        scrollY,
        width: viewport.width,
        height: viewport.height
      })
      if (!image || pastShare(FILLS_DEADLINE_SHARE)) break
      Object.assign(shown, readFills(image, STATE_SCALE, points, candidates))
    }
    return shown
  }
  const readForcedStates = async () => {
    const backendNodeIds = await step(
      steps.track('candidateBackendIds', () =>
        untilShare(() => candidateBackendIds(page, options.candidatesKey), FILLS_DEADLINE_SHARE, [])
      )
    )
    const boxes = await step(
      steps.track('candidateBoxes', () =>
        untilShare(() => readDocument(candidateBoxes), FILLS_DEADLINE_SHARE, [])
      )
    )
    const windows = planWindows(boxes, viewport.height, MAX_STATE_WINDOWS)
    const forceStates = () =>
      readStates(session, {
        backendNodeIds,
        readCandidates: () =>
          steps.track('readCandidates', () => readDocument(readCandidateStates)),
        recordTransitions: () =>
          steps.track('recordTransitions', () => evaluateMarked(recordRunningTransitions)),
        finishTransitions: () =>
          steps.track('finishTransitions', () => evaluateMarked(finishForcedTransitions)),
        onSettled: state =>
          steps.track('readShownFills', () =>
            readShownFills(windows, state === BASE_STATE ? fills[BASE_STATE] : {})
          ),
        onRead: (state, shown) => {
          fills[state] = shown
        },
        isStopped: () => cutShort,
        deadline: deadlineAt(FILLS_DEADLINE_SHARE),
        releaseDeadline: deadlineAt(RELEASE_DEADLINE_SHARE),
        onRanOut: () => {
          incomplete = true
        }
      })
    return steps.track('readStates', forceStates)
  }
  const states =
    withComponents && !cutShort
      ? await step(steps.track('readForcedStates', () => unlessCutShort(readForcedStates(), {})))
      : {}
  const stylesheets = await step(stylesheetsRead)
  return finish({ screens, fills, states, stylesheets })
}

const settleWithin = (promise, milliseconds, onLate) => {
  const timer = setTimeout(onLate, milliseconds)
  return promise.finally(() => clearTimeout(timer))
}

const onceCrashed = page => {
  let happened = false
  let onError = noop
  const promise = new Promise((resolve, reject) => {
    onError = () => {
      happened = true
      reject(contextDisconnected())
    }
    page.once('error', onError)
  })
  promise.catch(noop)
  return { promise, happened: () => happened, stop: () => page.off('error', onError) }
}

const onceSwapped = page => {
  const client = page._client()
  const happened = () => page._client() !== client
  let timer
  const promise = new Promise((resolve, reject) => {
    timer = setInterval(() => happened() && reject(contextDisconnected()), SWAP_POLL_MS)
  })
  promise.catch(noop)
  return { promise, happened, stop: () => clearInterval(timer) }
}

const finishWithin = promise => pTimeout(promise, { milliseconds: CLEANUP_TIMEOUT }).catch(noop)

const runCleanups = cleanups => Promise.allSettled(cleanups.map(async cleanup => cleanup()))

const extract = async (
  page,
  { groups = {}, logoColors, wordmark, timeout = DEFAULT_TIMEOUT, onDocument = noop } = {}
) => {
  const wordmarkOption = wordmarkOptionOf(wordmark)
  let abandoned = false
  const cleanups = []
  let sessionReady = Promise.resolve(null)
  const sessions = []
  const connect = ({ budget, ...limits }) => {
    const spent = sessions.reduce((total, { receivedBytes }) => total + receivedBytes, 0)
    sessionReady = protocol.openSession(page, { ...limits, budget: budget - spent })
    sessionReady.then(opened => sessions.push(opened), noop)
    return sessionReady
  }
  const crash = onceCrashed(page)
  const steps = createSteps()
  const startedAt = Date.now()
  const deadlineAt = share => startedAt + timeout * share
  const teardown = () =>
    Promise.all([
      sessionReady.then(opened => opened?.detach(), noop),
      pTimeout(runCleanups(cleanups.splice(0)), { milliseconds: TEARDOWN_TIMEOUT }).catch(noop)
    ])
  const isSwapping = () =>
    !abandoned && isDetached(page) && !page.isClosed() && page.browser().connected
  const waitForSwap = async () => {
    while (isSwapping()) await delay(SWAP_POLL_MS)
  }
  const readNewestDocument = async () => {
    while (true) {
      const swap = onceSwapped(page)
      cleanups.push(swap.stop)
      steps.restart()
      let loaderId
      let result
      try {
        result = await Promise.race([
          run(
            {
              page,
              connect,
              cleanups,
              steps,
              isAbandoned: () => abandoned,
              isSwapped: swap.happened,
              deadlineAt,
              timeout,
              onMarked: marked => {
                loaderId = marked
              }
            },
            { groups, logoColors, wordmark: wordmarkOption }
          ),
          swap.promise
        ])
      } catch (error) {
        if (error.code !== CONTEXT_LOST) throw error
        await steps.track('documentTeardown', () => finishWithin(teardown()))
        await steps.track('documentSwap', waitForSwap)
        if (abandoned || isDetached(page)) throw error
        continue
      }
      onDocument(loaderId)
      return result
    }
  }
  const running = Promise.race([readNewestDocument(), crash.promise])
  try {
    const result = await pTimeout(running, {
      milliseconds: timeout,
      fallback: () => {
        steps.timedOut(page.url(), timeout)
        abandoned = true
        throw browserTimeout({ timeout })
      }
    })
    await finishWithin(teardown())
    return result
  } catch (error) {
    abandoned = abandoned || crash.happened()
    const done = teardown()
    if (!abandoned) await finishWithin(done)
    throw isContextDestroyed(error) ? contextDisconnected() : ensureError(error)
  } finally {
    crash.stop()
  }
}

const prepareOpts = ({
  waitUntil = SCREENSHOT_DEFAULT_OPTS.waitUntil,
  isPageReady = SCREENSHOT_DEFAULT_OPTS.isPageReady,
  ...opts
}) => ({ ...opts, waitUntil, isPageReady })

module.exports = ({ goto, ...gotoOpts } = {}) => {
  goto = goto || createGoto(gotoOpts)
  const capture = createCapture(goto)

  const brand =
    page =>
      async (
        url,
        { groups, logoColors, wordmark, extractTimeout, onDocument, clock = false, ...opts } = {}
      ) => {
        const uninstallClock = clock ? await installClock(page) : async () => {}
        try {
          await capture.prepare(page, url, prepareOpts(opts), {})
          return await extract(page, {
            groups,
            logoColors,
            wordmark,
            timeout: extractTimeout,
            onDocument
          })
        } finally {
          await finishWithin(uninstallClock())
        }
      }

  brand.extract = extract
  return brand
}

module.exports.extract = extract
module.exports.installClock = installClock
module.exports.derive = derive
module.exports.MAX_SESSION_BYTES = MAX_SESSION_BYTES
