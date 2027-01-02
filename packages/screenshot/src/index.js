'use strict'

const debug = require('debug-logfmt')('browserless:screenshot')
const { isPageGone } = require('@browserless/errors')
const createGoto = require('@browserless/goto')
const fs = require('node:fs/promises')
const path = require('node:path')
const { extname } = path
const pReflect = require('p-reflect').default

const captureWithNavigationRetry = require('./capture-with-navigation-retry')
const reapplyMediaType = require('./reapply-media-type')
const isWhiteScreenshot = require('./is-white-screenshot')
const createSettle = require('./settle')
const { waitForViewportImages } = require('./viewport-images')
const { evaluateIsolated } = require('./evaluate-isolated')
const waitForPrism = require('./pretty')
const timeSpan = require('./time-span')
const overlay = require('./overlay')
const addressBarText = require('./overlay/address-bar-text')
const paintOffscreenFrames = require('./paint-offscreen-frames')
const { fullPageScale, placeSnapshots } = paintOffscreenFrames
const {
  assertArea,
  assertSide,
  fitsSide,
  CAPTURE_LIMITS,
  PROBE_PIXELS,
  SHARP_LIMITS
} = require('./side-limit')
const {
  intersectClip,
  readDocumentScrollSize,
  readVisualViewport,
  roundClip,
  takeScreenshot
} = require('./take-screenshot')
const {
  expandOverflow,
  prepareFullDocument,
  resolveScrollTimeout,
  tryHydrateScroll
} = require('./prepare-full-document')
const { trackRequests } = require('./unloaded-images')

const ELEMENT_CLIP_ATTEMPTS = 2

const readPageMeta = () => ({
  title: document.title || '',
  bodyText: document.body ? document.body.innerText || '' : '',
  url: window.location.href || ''
})

const getPageMeta = page => evaluateIsolated(page, readPageMeta)

const defaultIsPageReady = ({ isWhite }) => !isWhite

const checkPageReady = async (page, { isPageReady, response, screenshot, isWhite } = {}) => {
  let pageMeta = {}
  if (isPageReady !== defaultIsPageReady) {
    const pageMetaResult = await pReflect(getPageMeta(page))
    pageMeta = pageMetaResult.isRejected ? {} : pageMetaResult.value
  }
  const pageReadyResult = await pReflect(
    isPageReady({ page, response, screenshot, isWhite, isWhiteScreenshot, ...pageMeta })
  )
  return !pageReadyResult.isRejected && !!pageReadyResult.value
}

// A timed-out decode rejects the whole goto.run call. Re-read the flag without
// waiting, so a skeleton is still not ready.
const pendingViewportImages = async (page, goto, timeout) => {
  if (timeout <= 0) return false
  const settled = await goto.run({
    fn: waitForViewportImages(page),
    timeout,
    debug: 'screenshot:waitForViewportImages'
  })
  const probe = settled.isRejected
    ? await pReflect(waitForViewportImages(page, { decode: false }))
    : settled
  return !probe.isRejected && !!probe.value
}

// Two frames is enough for the scroll listeners. A hidden page can stop
// delivering frames entirely, so the gesture must still restore and resolve.
const NUDGE_FRAME_MS = 100

// The scroll is instant: `scroll-behavior: smooth` would leave the shot mid-animation.
const nudgeViewport = page =>
  evaluateIsolated(
    page,
    function scrollViewportAndBack (timeoutMs) {
      return new Promise(resolve => {
        const root = document.scrollingElement || document.documentElement
        const behaviorNode = document.documentElement
        const previousHeight = root.style.height
        const previousBehavior = behaviorNode.style.scrollBehavior
        const x = window.scrollX
        const y = window.scrollY
        let settled = false
        let frameId
        const timeout = window.AbortSignal.timeout(timeoutMs)
        const scrollTo = (left, top) => window.scrollTo({ left, top, behavior: 'instant' })

        const finish = () => {
          if (settled) return
          settled = true
          timeout.removeEventListener('abort', finish)
          window.cancelAnimationFrame(frameId)
          // Height first: scrolling while the root is still the temporary
          // three-viewport height clamps a saved position below that range.
          root.style.height = previousHeight
          scrollTo(x, y)
          behaviorNode.style.scrollBehavior = previousBehavior
          resolve()
        }

        try {
          behaviorNode.style.scrollBehavior = 'auto'
          root.style.height = `${(window.innerHeight || 800) * 3}px`
          scrollTo(0, window.innerHeight || 800)
          timeout.addEventListener('abort', finish, { once: true })
          frameId = window.requestAnimationFrame(() => {
            scrollTo(x, y)
            frameId = window.requestAnimationFrame(finish)
          })
        } catch {
          finish()
        }
      })
    },
    NUDGE_FRAME_MS
  )

const readElementClip = async (page, element) => {
  const handle = await page.waitForSelector(element, { visible: true })
  try {
    return await handle.boundingBox()
  } finally {
    await handle.dispose()
  }
}

const findPageGone = error => {
  let cause = error
  while (cause && !isPageGone(cause)) cause = cause.cause
  return cause
}

const waitForElement = async (page, element, captureOpts) => {
  for (let attempt = 0; attempt < ELEMENT_CLIP_ATTEMPTS; attempt++) {
    captureOpts.clip = await readElementClip(page, element)
    if (captureOpts.clip !== null) break
  }
  captureOpts.fullPage = false
}

const SCREENSHOT_DEFAULT_OPTS = {
  codeScheme: 'atom-dark',
  overlay: {},
  waitUntil: 'auto',
  isPageReady: defaultIsPageReady
}

const LOSSY_TYPES = new Set(['jpeg', 'webp'])
const LOSSY_EXTENSIONS = new Set(['.jpg', '.jpeg', '.webp'])

const isLossy = ({ type, path }) =>
  type !== undefined
    ? LOSSY_TYPES.has(type)
    : LOSSY_EXTENSIONS.has(extname(path ?? '').toLowerCase())

const sideLimits = ({ decoded }) => (decoded ? SHARP_LIMITS : CAPTURE_LIMITS)

const captureSideLimit = ({ type }, limits) => limits[type]

const deviceScaleFactor = page => page.viewport()?.deviceScaleFactor || 1

const imageDimensions = ({ width, height }, scale) => ({
  width: Math.round(width * scale),
  height: Math.round(height * scale)
})

const readDocumentSize = async page => {
  const size = await pReflect(evaluateIsolated(page, readDocumentScrollSize))
  if (size.isRejected || size.value == null) return null
  const { width, height } = size.value
  return width > 0 && height > 0 ? size.value : null
}

const clipsToViewport = ({ captureBeyondViewport }) => captureBeyondViewport === false

const captureArea = async (page, { clip, captureBeyondViewport, fullPage }) => {
  if (!clip) return fullPage ? readDocumentSize(page) : page.viewport()
  const rounded = roundClip(clip)
  if (!clipsToViewport({ captureBeyondViewport })) return rounded
  return intersectClip(rounded, await evaluateIsolated(page, readVisualViewport))
}

const assertCaptureSize = async (page, screenshotOpts, limits, pixelLimit) => {
  const side = captureSideLimit(screenshotOpts, limits)
  if (side === undefined && pixelLimit === undefined) return
  const area = await captureArea(page, screenshotOpts)
  if (area === null) return
  const size = imageDimensions(area, (area.scale ?? 1) * deviceScaleFactor(page))
  assertSide(side, size)
  if (pixelLimit !== undefined) assertArea(pixelLimit, size)
}

const captureScale = (page, captureOpts) =>
  deviceScaleFactor(page) * (clipsToViewport(captureOpts) ? 1 : captureOpts.clip?.scale ?? 1)

const pathClaims = new Map()
const pathQueues = new Map()
const publishedOrder = new Map()
let partSerial = 0
let claimSequence = 0
let reservedOutstanding = 0
const PRIVATE_FILE_MODE = 0o600
const FILE_NAME_LIMIT = 255
const STAGING_ATTEMPTS = 8

const sweepPublishedOrders = () => {
  if (reservedOutstanding !== 0) return
  for (const file of publishedOrder.keys()) {
    if (!pathClaims.has(file)) publishedOrder.delete(file)
  }
}

const reserveOutputClaim = () => {
  reservedOutstanding += 1
  return { order: ++claimSequence }
}

const finishReservation = claim => {
  if (claim == null || claim.done) return
  claim.done = true
  reservedOutstanding -= 1
  sweepPublishedOrders()
}

const claimOutputPath = (file, reserved) => {
  const claim = reserved ?? reserveOutputClaim()
  claim.file = file
  const chain = pathClaims.get(file) ?? []
  const insertAt = chain.findIndex(existing => existing.order > claim.order)
  pathClaims.set(
    file,
    insertAt === -1
      ? [...chain, claim]
      : [...chain.slice(0, insertAt), claim, ...chain.slice(insertAt)]
  )
  finishReservation(claim)
  return claim
}

const removeClaim = (file, claim) => {
  const chain = pathClaims.get(file)
  if (chain === undefined) return
  const index = chain.indexOf(claim)
  if (index === -1) return
  const kept = chain.slice(0, index).concat(chain.slice(index + 1))
  if (kept.length === 0) pathClaims.delete(file)
  else pathClaims.set(file, kept)
  sweepPublishedOrders()
  return kept[kept.length - 1]
}

const stagedOutput = new Map()

const releaseOutputPath = async (file, claim) => {
  try {
    const pending = stagedOutput.get(claim)
    const chain = pathClaims.get(file)
    const index = chain === undefined ? -1 : chain.indexOf(claim)
    if (index === -1) return
    if (pending !== undefined && index !== chain.length - 1) return
    if (pending !== undefined) return publishStaged(file, claim)
    const kept = chain.slice(0, index).concat(chain.slice(index + 1))
    if (kept.length === 0) pathClaims.delete(file)
    else pathClaims.set(file, kept)
    const next = kept[kept.length - 1]
    if (next !== undefined && stagedOutput.has(next)) return publishStaged(file, next)
  } finally {
    sweepPublishedOrders()
  }
}

const dropOutputPath = (file, claim) => {
  const chain = pathClaims.get(file)
  if (chain === undefined) return []
  const index = chain.indexOf(claim)
  if (index === -1) return []
  const removed = chain.slice(0, index + 1)
  const kept = chain.slice(index + 1)
  if (kept.length === 0) pathClaims.delete(file)
  else pathClaims.set(file, kept)
  sweepPublishedOrders()
  return removed.flatMap(item => {
    const pending = stagedOutput.get(item)
    if (pending === undefined) return []
    stagedOutput.delete(item)
    return [pending.temporary]
  })
}

const unlinkStaged = temps => Promise.all(temps.map(temp => fs.unlink(temp).catch(() => {})))

const ownsPath = (file, claim) => {
  const chain = pathClaims.get(file)
  return chain !== undefined && chain[chain.length - 1] === claim
}

const claimIsCurrent = (file, claim) => {
  const published = publishedOrder.get(file)
  return published === undefined || claim.order > published
}

const notePublished = (file, claim) => {
  publishedOrder.set(file, claim.order)
}

const claimState = (file, claim) => {
  const chain = pathClaims.get(file)
  if (chain === undefined || !chain.includes(claim)) return 'gone'
  if (chain[chain.length - 1] === claim) return 'owner'
  return 'waiting'
}

const outputPathClaimCount = () => pathClaims.size

const publishedPathCount = () => publishedOrder.size

const enqueuePath = (file, work) => {
  const previous = pathQueues.get(file) || Promise.resolve()
  const run = previous.catch(() => {}).then(work)
  const settled = run.then(
    () => {},
    () => {}
  )
  pathQueues.set(file, settled)
  return run.finally(() => {
    if (pathQueues.get(file) === settled) pathQueues.delete(file)
  })
}

const resolveLinkTarget = async (linkPath, target) => {
  const absolute = path.isAbsolute(target)
  const root = absolute ? path.parse(target).root : ''
  let current = absolute ? root : path.dirname(linkPath)
  const relative = absolute ? target.slice(root.length) : target
  for (const part of relative.split(path.sep)) {
    if (part === '..') {
      let base = current
      try {
        base = await fs.realpath(current)
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
      }
      current = path.dirname(base)
      continue
    }
    current = path.join(current, part)
  }
  if (!target.endsWith(path.sep) && !target.endsWith(`${path.sep}.`)) return current
  const info = await fs.stat(current)
  if (info.isDirectory()) return current
  const error = new Error(`ENOTDIR: not a directory, stat '${current}'`)
  error.code = 'ENOTDIR'
  throw error
}

const withRealParent = async destination => {
  const parent = path.dirname(destination)
  try {
    return path.join(await fs.realpath(parent), path.basename(destination))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    return destination
  }
}

const hasDirectorySuffix = file =>
  file.endsWith('/') ||
  file.endsWith('/.') ||
  (process.platform === 'win32' && (file.endsWith('\\') || file.endsWith('\\.')))

const resolveOutputPath = async file => {
  if (hasDirectorySuffix(file)) {
    const info = await fs.stat(file)
    const directory = info.isDirectory()
    const error = new Error(
      directory
        ? `EISDIR: illegal operation on a directory, open '${file}'`
        : `ENOTDIR: not a directory, stat '${file}'`
    )
    error.code = directory ? 'EISDIR' : 'ENOTDIR'
    throw error
  }
  const resolved = path.resolve(file)
  let directory
  try {
    directory = await fs.realpath(path.dirname(resolved))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    directory = path.dirname(resolved)
  }
  let destination = path.join(directory, path.basename(resolved))
  const seen = new Set()
  for (;;) {
    let info
    try {
      info = await fs.lstat(destination)
    } catch (error) {
      if (error.code === 'ENOENT') return withRealParent(destination)
      throw error
    }
    if (!info.isSymbolicLink()) return withRealParent(destination)
    if (seen.has(destination)) {
      const error = new Error(`ELOOP: too many symbolic links encountered, open '${destination}'`)
      error.code = 'ELOOP'
      throw error
    }
    seen.add(destination)
    destination = await resolveLinkTarget(destination, await fs.readlink(destination))
  }
}

const destinationMode = async file => {
  try {
    return (await fs.stat(file)).mode & 0o777
  } catch (error) {
    if (error.code === 'ENOENT') return PRIVATE_FILE_MODE
    throw error
  }
}

const assertReplaceable = async file => {
  try {
    await fs.access(file, fs.constants.W_OK)
  } catch (error) {
    if (error.code === 'ENOENT') return
    throw error
  }
}

const parentDirectoryWritable = async file => {
  try {
    await fs.access(path.dirname(file), fs.constants.W_OK)
    return true
  } catch (error) {
    if (error.code === 'EACCES') return false
    throw error
  }
}

const sliceToBytes = (value, maxBytes) => {
  const bytes = Buffer.from(value)
  if (bytes.length <= maxBytes) return value
  let end = maxBytes
  while (end > 0 && (bytes[end] & 0xc0) === 0x80) end--
  return bytes.toString('utf8', 0, end)
}

const createStagingFile = async (destination, bytes) => {
  const directory = path.dirname(destination)
  const base = path.basename(destination)
  let lastError
  for (let attempt = 0; attempt < STAGING_ATTEMPTS; attempt++) {
    const suffix = `.${process.pid}.${++partSerial}.part`
    const room = FILE_NAME_LIMIT - Buffer.byteLength(suffix)
    const stem = Buffer.byteLength(base) <= room ? base : sliceToBytes(base, room)
    const temporary = path.join(directory, `${stem}${suffix}`)
    try {
      await fs.writeFile(temporary, bytes, { mode: PRIVATE_FILE_MODE, flag: 'wx' })
      return temporary
    } catch (error) {
      lastError = error
      if (error.code !== 'EEXIST') {
        await fs.unlink(temporary).catch(() => {})
        throw error
      }
    }
  }
  throw lastError
}

const recordPublished = async (file, claim, mode) => {
  notePublished(file, claim)
  stagedOutput.delete(claim)
  await unlinkStaged(dropOutputPath(file, claim))
  try {
    await fs.chmod(file, mode)
  } catch (error) {
    if (error.code !== 'EPERM') throw error
  }
}

const commitStaged = async (file, claim, temporary) => {
  const mode = await destinationMode(file)
  await assertReplaceable(file)
  if (!ownsPath(file, claim)) return false
  await fs.rename(temporary, file)
  await recordPublished(file, claim, mode)
  return true
}

const commitBytes = async (file, claim, bytes) => {
  const mode = await destinationMode(file)
  await assertReplaceable(file)
  if (!ownsPath(file, claim)) return false
  await fs.writeFile(file, bytes)
  await recordPublished(file, claim, mode)
  return true
}

const promoteAfter = async (file, claim) => {
  const next = removeClaim(file, claim)
  if (next !== undefined && stagedOutput.has(next)) await publishStaged(file, next)
}

const publishStaged = (file, claim) => {
  const pending = stagedOutput.get(claim)
  if (pending === undefined) return
  if (pending.publishing) return pending.publishing
  const attempt = enqueuePath(file, async () => {
    if (!claimIsCurrent(file, claim)) {
      pending.publishing = false
      stagedOutput.delete(claim)
      await fs.unlink(pending.temporary).catch(() => {})
      await unlinkStaged(dropOutputPath(file, claim))
      return
    }
    if (!ownsPath(file, claim)) {
      pending.publishing = false
      return
    }
    try {
      const committed =
        pending.temporary === undefined
          ? await commitBytes(file, claim, pending.bytes)
          : await commitStaged(file, claim, pending.temporary)
      if (!committed) pending.publishing = false
    } catch (error) {
      pending.publishing = false
      stagedOutput.delete(claim)
      await fs.unlink(pending.temporary).catch(() => {})
      throw error
    }
  })
  pending.publishing = attempt.then(
    value => value,
    async error => {
      await promoteAfter(file, claim)
      throw error
    }
  )
  return pending.publishing
}

const publishOutput = async (file, bytes, claim, pause) => {
  const canStage = await parentDirectoryWritable(file)
  let temporary
  const discard = () => (temporary === undefined ? undefined : fs.unlink(temporary).catch(() => {}))
  try {
    if (canStage) temporary = await createStagingFile(file, bytes)
    if (pause) await pause()
  } catch (error) {
    await discard()
    throw error
  }
  let published = false
  try {
    published = await enqueuePath(file, async () => {
      if (!claimIsCurrent(file, claim)) {
        await unlinkStaged(dropOutputPath(file, claim))
        return false
      }
      if (!ownsPath(file, claim)) return false
      try {
        return canStage
          ? await commitStaged(file, claim, temporary)
          : await commitBytes(file, claim, bytes)
      } catch (error) {
        await discard()
        throw error
      }
    })
  } catch (error) {
    await promoteAfter(file, claim)
    throw error
  }
  if (published) return
  if (claimState(file, claim) === 'gone') {
    await discard()
    return
  }
  stagedOutput.set(
    claim,
    canStage ? { temporary, publishing: false } : { bytes: Buffer.from(bytes), publishing: false }
  )
  if (claimState(file, claim) === 'owner') return publishStaged(file, claim)
}

const captureResizesViewport = opts => opts.captureBeyondViewport === false && !opts.clip

const baseCaptureResizesViewport = async (page, opts) => {
  if (opts.captureBeyondViewport !== false) return false
  const size = await readDocumentSize(page)
  if (size === null) return true
  return fullPageScale(size.width, size.height, deviceScaleFactor(page)) === 1
}

const fullPageScreenshotOpts = async (page, screenshotOpts, limitsFor) => {
  if (!screenshotOpts.fullPage || screenshotOpts.clip) {
    await assertCaptureSize(page, screenshotOpts, limitsFor(screenshotOpts))
    return screenshotOpts
  }
  const size = await readDocumentSize(page)
  if (size === null) return screenshotOpts
  const { width, height } = size
  const dpr = deviceScaleFactor(page)
  const scale = fullPageScale(width, height, dpr)
  const captureOpts =
    scale === 1
      ? screenshotOpts
      : {
          ...screenshotOpts,
          captureBeyondViewport: true,
          fullPage: false,
          clip: {
            height,
            scale,
            width,
            x: 0,
            y: 0
          }
        }
  assertSide(
    captureSideLimit(captureOpts, limitsFor(captureOpts)),
    imageDimensions(size, dpr * scale)
  )
  return captureOpts
}

// Captures stay binary until returned: the blank-page check and the overlay
// decode them with sharp, which reads a base64 string as raw bytes.
const encodeScreenshot = (image, encoding) => {
  if (!ArrayBuffer.isView(image)) return image
  const buffer = Buffer.from(image.buffer, image.byteOffset, image.byteLength)
  return encoding === 'base64' ? buffer.toString('base64') : buffer
}

const PROBE_OPTS = { optimizeForSpeed: true, type: 'jpeg', quality: 30 }
const OVERSIZED_VIEWPORT_PROBE_OPTS = { optimizeForSpeed: true, type: 'png' }
const PROBE_LIMITS = sideLimits({ decoded: true })

const viewportFitsProbe = page => {
  const viewport = page.viewport()
  if (viewport === null) return true
  return fitsSide(PROBE_LIMITS[PROBE_OPTS.type], imageDimensions(viewport, deviceScaleFactor(page)))
}

const decodableProbe = (page, probeOpts) =>
  probeOpts === PROBE_OPTS && !viewportFitsProbe(page) ? OVERSIZED_VIEWPORT_PROBE_OPTS : probeOpts

const viewportCapture = ({
  captureBeyondViewport,
  clip,
  fromSurface,
  omitBackground,
  optimizeForSpeed
}) => ({
  omitBackground,
  fullPage: false,
  ...(clip !== undefined ? { clip } : {}),
  ...(fromSurface !== undefined ? { fromSurface } : {}),
  ...(captureBeyondViewport !== undefined ? { captureBeyondViewport } : {}),
  ...(optimizeForSpeed !== undefined ? { optimizeForSpeed } : {})
})

const screenshotType = path => {
  const extension = path.slice(path.lastIndexOf('.') + 1).toLowerCase()
  if (extension === 'png') return 'png'
  if (extension === 'jpg' || extension === 'jpeg') return 'jpeg'
  if (extension === 'webp') return 'webp'
}

const omitPath = opts => {
  if (!Object.prototype.hasOwnProperty.call(opts, 'path')) return opts
  const shot = { ...opts }
  if (shot.type === undefined && typeof shot.path === 'string') {
    const type = screenshotType(shot.path)
    if (type !== undefined) shot.type = type
  }
  delete shot.path
  return shot
}

const viewportProbe = opts => {
  if (!opts.fullPage) return omitPath(opts)
  return opts.omitBackground ? viewportCapture(opts) : PROBE_OPTS
}

const READY_BUDGETS = {
  step: ({ stepTimeout }) => stepTimeout,
  load: ({ timeout = 0, stepTimeout }) => Math.max(timeout, stepTimeout)
}

const createPrepare = goto => {
  const applyTheme = async (page, response, opts, { stepTimeout, themeTimeout }) => {
    if (!opts.codeScheme || !response) return
    let isExpired = false
    let isWriting = false
    const theme = waitForPrism(page, response, {
      ...opts,
      timeout: stepTimeout,
      stylesheetTimeout: (stepTimeout || goto.timeouts.postNavigationStep()) / 2,
      startWriting: () => (isWriting = !isExpired)
    })
    await goto.run({ fn: theme, timeout: themeTimeout(), debug: 'beforeScreenshot:waitForPrism' })
    isExpired = true
    if (!isWriting) return
    const written = await goto.run({ fn: theme, debug: 'beforeScreenshot:waitForPrismWrite' })
    if (written.isRejected) throw written.reason
  }

  const beforeCapture = async (page, response, opts, { stepTimeout, themeTimeout }) => {
    const { element, fullPage = false } = opts
    const captureOpts = {}
    const run = task => goto.run({ ...task, timeout: stepTimeout })

    await applyTheme(page, response, opts, { stepTimeout, themeTimeout })

    const [elementWait] = await Promise.all([
      element && !fullPage
        ? run({
          fn: waitForElement(page, element, captureOpts),
          debug: 'beforeScreenshot:waitForElement'
        })
        : undefined,
      run({
        fn: evaluateIsolated(page, 'document.fonts.ready'),
        debug: 'beforeScreenshot:fontsReady'
      }),
      run({
        fn: waitForViewportImages(page),
        debug: 'beforeScreenshot:waitForViewportImages'
      })
    ])

    const pageGone = findPageGone(elementWait?.reason)
    if (pageGone) throw pageGone

    if (captureOpts.clip === null) {
      throw new Error(`Element \`${element}\` detached before its clip could be read`)
    }

    if (elementWait?.isRejected) {
      const { reason } = elementWait
      throw new Error(`Element \`${element}\` was not visible: ${reason.message}`, {
        cause: reason
      })
    }

    return captureOpts
  }

  const waitForReadyCapture = async (
    page,
    opts,
    {
      response,
      isPageReady,
      probe,
      timeout,
      stepTimeout,
      beforeScroll,
      onScrollStep,
      lockScrollRoot,
      lowResScroll,
      scrollStepMs,
      onHydrateScroll
    }
  ) => {
    const elapsed = timeSpan()
    const probeOpts = probe(opts)
    let screenshot
    let screenshotScale
    let screenshotUrl
    let retry = 0
    let isWhite = false
    let isReady = false
    let scrolled = false
    let didHydrateAttempt = false

    await pReflect(nudgeViewport(page))

    do {
      const waitsForImages = elapsed() < stepTimeout
      const pending =
        waitsForImages &&
        (await pendingViewportImages(page, goto, Math.min(stepTimeout, timeout) - elapsed()))

      screenshot = await captureWithNavigationRetry(
        async () => {
          await reapplyMediaType(page, opts.mediaType)
          const decodableOpts = decodableProbe(page, probeOpts)
          await assertCaptureSize(page, decodableOpts, PROBE_LIMITS, PROBE_PIXELS)
          screenshotScale = captureScale(page, decodableOpts)
          screenshotUrl = page.url()
          await reapplyMediaType(page, opts.mediaType)
          return takeScreenshot(page, decodableOpts)
        },
        {
          page,
          goto,
          timeout: stepTimeout
        }
      )
      isWhite = await isWhiteScreenshot(screenshot)
      isReady = await checkPageReady(page, { isPageReady, response, screenshot, isWhite })
      if (isPageReady !== defaultIsPageReady) await reapplyMediaType(page, opts.mediaType)

      if (isReady && pending) isReady = false

      if (isReady || elapsed() >= timeout) break

      const remaining = timeout - elapsed()
      if (opts.fullPage && !didHydrateAttempt) {
        didHydrateAttempt = true
        onHydrateScroll()
        const { hydrated, info } = await tryHydrateScroll(page, remaining, {
          beforeScroll,
          onScrollStep,
          lockScrollRoot,
          lowResScroll,
          scrollStepMs,
          scrollTimeout: resolveScrollTimeout(goto, opts.timeout)
        })
        scrolled = hydrated
        debug('screenshot:hydrateScroll', { remaining, hydrated, ...info })
      }

      const idleTimeout = timeout - elapsed()
      if (idleTimeout <= 0) break

      retry += 1
      await goto.waitUntilAuto(page, { timeout: idleTimeout, credit: false })
    } while (!isReady)

    return { screenshot, screenshotScale, screenshotUrl, isWhite, isReady, retry, scrolled }
  }

  return async (
    page,
    url,
    {
      waitUntil,
      isPageReady = defaultIsPageReady,
      probe = viewportProbe,
      readyTimeout = READY_BUDGETS.step,
      codeScheme,
      beforeScroll: callerBeforeScroll,
      onScrollStep: callerOnScrollStep,
      lockScrollRoot,
      lowResScroll,
      scrollStepMs,
      ...opts
    }
  ) => {
    const beforeScroll = restoringMediaType(page, opts.mediaType, callerBeforeScroll)
    const onScrollStep = restoringMediaType(page, opts.mediaType, callerOnScrollStep)
    const stepTimeout = goto.timeouts.postNavigationStep(opts.timeout)
    const duration = timeSpan()
    const themeTimeout = () => Math.max(stepTimeout, goto.timeouts.base(opts.timeout) - duration())

    if (waitUntil !== 'auto') {
      const { response } = await goto(page, { ...opts, url, waitUntil })
      const captureOpts = await beforeCapture(
        page,
        response,
        { ...opts, codeScheme },
        { stepTimeout, themeTimeout }
      )
      const fullDocument =
        opts.fullPage &&
        (await prepareFullDocument(page, {
          goto,
          timeout: opts.timeout,
          spent: duration(),
          beforeScroll,
          onScrollStep,
          lockScrollRoot,
          lowResScroll,
          scrollStepMs
        }))
      debug('prepare', { waitUntil, duration: duration() })
      return { response, captureOpts, isContentCut: !!fullDocument?.isContentCut, isReady: true }
    }

    let prepared = { isReady: false }
    let isContentCut = false
    let requests
    try {
      const settler = createSettle(page, opts.mediaType)
      try {
        await goto(page, {
          ...opts,
          url,
          waitUntil,
          waitUntilAuto: async (page, { response, timeout } = {}) => {
            const budget = readyTimeout({ timeout, stepTimeout })
            const elapsed = timeSpan()
            const remaining = () => Math.max(stepTimeout, budget - elapsed())
            await settler.wait({ timeout: budget })
            const captureOpts = await beforeCapture(
              page,
              response,
              { ...opts, codeScheme },
              { stepTimeout, themeTimeout }
            )
            const ready = await waitForReadyCapture(
              page,
              { ...opts, ...captureOpts },
              {
                response,
                isPageReady,
                probe,
                timeout: remaining(),
                stepTimeout,
                beforeScroll,
                onScrollStep,
                lockScrollRoot,
                lowResScroll,
                scrollStepMs,
                onHydrateScroll: () => {
                  requests = trackRequests(page)
                }
              }
            )
            prepared = { response, captureOpts, ...ready }
          }
        })
      } finally {
        await settler.stop()
      }

      if (opts.fullPage && prepared.isReady) {
        const fullDocument = await prepareFullDocument(page, {
          goto,
          timeout: opts.timeout,
          spent: duration(),
          scrolled: prepared.scrolled && !opts.flattenShadowDOM,
          beforeScroll,
          onScrollStep,
          lockScrollRoot,
          lowResScroll,
          scrollStepMs,
          requests
        })
        isContentCut = fullDocument.isContentCut
      }
    } finally {
      requests?.stop()
    }

    const { isReady, isWhite, retry } = prepared
    debug('prepare', { waitUntil, isReady, isWhite, retry, duration: duration() })
    return { ...prepared, isContentCut }
  }
}

const restoringMediaType = (page, mediaType, hook) =>
  hook &&
  (async (...args) => {
    const result = await hook(...args)
    await reapplyMediaType(page, mediaType)
    return result
  })

const dismissDialogs = async (page, fn) => {
  const onDialog = dialog => pReflect(dialog.dismiss())
  page.on('dialog', onDialog)
  try {
    return await fn()
  } finally {
    page.off('dialog', onDialog)
  }
}

const forDocument = ({ element, codeScheme, omitBackground, ...opts }) => ({
  ...opts,
  fullPage: true
})

const createCapture = goto => {
  const prepareCapture = createPrepare(goto)

  const OUTPUT_BUDGETS = {
    action: timeout => goto.timeouts.postNavigationStep(timeout),
    scroll: timeout => resolveScrollTimeout(goto, timeout)
  }

  const prepare = (page, url, { readyTimeout, ...opts }, { document = false, readyBudget } = {}) =>
    prepareCapture(page, url, {
      ...(document ? forDocument(opts) : opts),
      readyTimeout: READY_BUDGETS[readyBudget] ?? readyTimeout
    })

  const output = async (
    page,
    { expand = false, paint = false, take, budget = 'action' },
    opts = {},
    inheritedClaim
  ) => {
    const inherited = inheritedClaim != null
    const reserved = !inherited && opts.path ? reserveOutputClaim() : null
    let destination = null
    try {
      if (inherited) destination = inheritedClaim.publish ? inheritedClaim.file : null
      else if (opts.path) destination = await resolveOutputPath(opts.path)
    } catch (error) {
      finishReservation(reserved)
      throw error
    }
    if (!inherited && destination !== null) {
      try {
        opts.path = destination
      } catch (error) {
        if (error.name !== 'TypeError') {
          finishReservation(reserved)
          throw error
        }
      }
    }
    const claim = inherited
      ? inheritedClaim
      : destination
        ? claimOutputPath(destination, reserved)
        : null
    const releaseClaim = !inherited && claim !== null
    let settled = false
    let keptStage = false
    const run = captureWithNavigationRetry(
      async () => {
        await reapplyMediaType(page, opts.mediaType)
        if (expand) await pReflect(expandOverflow(page))
        const capture = async takeOpts => {
          await reapplyMediaType(page, opts.mediaType)
          const taken = await take(takeOpts)
          return taken !== null && typeof taken === 'object' && taken.scale !== undefined
            ? taken
            : { image: taken, scale: 1 }
        }
        const deliver = async image => {
          if (
            destination !== null &&
            claim !== null &&
            (Buffer.isBuffer(image) || ArrayBuffer.isView(image))
          ) {
            await publishOutput(destination, image, claim)
            if (stagedOutput.has(claim)) keptStage = true
          }
          settled = true
          return image
        }
        if (!(expand && paint)) return deliver((await capture()).image)
        if (await baseCaptureResizesViewport(page, opts)) return deliver((await capture()).image)
        const painted = await pReflect(
          paintOffscreenFrames(page, {
            goto,
            timeout: goto.timeouts.postNavigationStep(opts.timeout),
            omitBackground: opts.omitBackground,
            mediaType: opts.mediaType
          })
        )
        const snapshots = Array.isArray(painted.value) ? painted.value : []
        const taken = await capture({ repainted: snapshots.length > 0 })
        if (snapshots.length === 0 || taken.resizesViewport) return deliver(taken.image)
        const placed = await placeSnapshots(taken.image, snapshots, {
          dpr: deviceScaleFactor(page),
          scale: taken.scale,
          quality: opts.quality
        })
        return deliver(placed)
      },
      { page, goto, timeout: OUTPUT_BUDGETS[budget](opts.timeout) }
    )
    let failed = false
    let failure
    let result
    try {
      result = await run
    } catch (error) {
      failed = true
      failure = error
    }
    let publishError
    if (releaseClaim) {
      try {
        if (settled && !paint && !keptStage) await unlinkStaged(dropOutputPath(destination, claim))
        else await releaseOutputPath(destination, claim)
      } catch (error) {
        publishError = error
        debug('publish', error.message)
      }
    }
    if (failed) throw failure
    if (publishError !== undefined) throw publishError
    return result
  }

  const capture = (page, url, opts, { render, claim, ...control }) =>
    dismissDialogs(page, async () =>
      render(await prepare(page, url, opts, control), step => output(page, step, opts, claim))
    )

  capture.prepare = (page, url, opts, control) =>
    dismissDialogs(page, () => prepare(page, url, opts, control))
  capture.output = (page, step, opts) => dismissDialogs(page, () => output(page, step, opts))
  return capture
}

const createScreenshot = ({ goto, ...gotoOpts }) => {
  goto = goto || createGoto(gotoOpts)
  const capture = createCapture(goto)

  return function screenshot (page) {
    return async (
      url,
      {
        codeScheme = SCREENSHOT_DEFAULT_OPTS.codeScheme,
        overlay: overlayOpts = SCREENSHOT_DEFAULT_OPTS.overlay,
        waitUntil = SCREENSHOT_DEFAULT_OPTS.waitUntil,
        isPageReady = SCREENSHOT_DEFAULT_OPTS.isPageReady,
        beforeScroll,
        onScrollStep,
        encoding,
        ...opts
      } = {}
    ) => {
      const hasOverlay = Object.keys(overlayOpts).length > 0
      if (opts.quality !== undefined && !isLossy(opts)) opts.quality = undefined
      const reserved = opts.path ? reserveOutputClaim() : null
      let destination = null
      try {
        if (opts.path) destination = await resolveOutputPath(opts.path)
      } catch (error) {
        finishReservation(reserved)
        throw error
      }
      const claim = destination ? claimOutputPath(destination, reserved) : null

      let outputScale
      let outputUrl
      const shoot =
        screenshotOpts =>
          async ({ repainted = false } = {}) => {
            const captureOpts = await fullPageScreenshotOpts(
              page,
              omitPath(screenshotOpts),
              captureOpts =>
                sideLimits({
                  decoded: hasOverlay || (repainted && !captureResizesViewport(captureOpts))
                })
            )
            outputScale = captureScale(page, captureOpts)
            outputUrl = page.url()
            return {
              image: await takeScreenshot(page, captureOpts),
              scale: captureOpts.clip?.scale ?? 1,
              resizesViewport: captureResizesViewport(captureOpts)
            }
          }

      const outputStep = ({ captureOpts, isReady }) => {
        if (waitUntil !== 'auto') {
          return { expand: opts.fullPage, paint: true, take: shoot({ ...opts, ...captureOpts }) }
        }
        if (opts.fullPage) {
          return {
            expand: isReady,
            paint: true,
            take: shoot({ ...opts, fullPage: true }),
            budget: 'scroll'
          }
        }
      }

      const render = async (prepared, output) => {
        const step = outputStep(prepared)
        const fromProbe = step === undefined
        const shot = fromProbe ? prepared.screenshot : await output(step)
        const overlayType =
          overlayOpts.type ??
          opts.type ??
          (typeof opts.path === 'string' ? screenshotType(opts.path) : undefined)
        const overlaid = hasOverlay
          ? await overlay(shot, {
            ...opts,
            ...overlayOpts,
            gotOpts: overlayOpts.gotOpts,
            path: undefined,
            ...(overlayType !== undefined ? { type: overlayType } : {}),
            url: addressBarText(
              overlayOpts.url,
              fromProbe ? prepared.screenshotUrl : outputUrl,
              prepared.response?.url()
            ),
            scale: fromProbe ? prepared.screenshotScale : outputScale,
            resolveWithObject: destination !== null
          })
          : shot
        const image = hasOverlay && destination !== null ? overlaid.data : overlaid
        if (claim !== null) await publishOutput(destination, image, claim)
        if (hasOverlay && destination !== null) return overlaid.info
        return encodeScreenshot(image, encoding)
      }

      let failed = false
      let failure
      let result
      try {
        result = await capture(
          page,
          url,
          { ...opts, codeScheme, waitUntil, isPageReady, beforeScroll, onScrollStep },
          { render, claim }
        )
      } catch (error) {
        failed = true
        failure = error
      }
      let publishError
      if (claim !== null) {
        try {
          await releaseOutputPath(destination, claim)
        } catch (error) {
          publishError = error
          debug('publish', error.message)
        }
      }
      if (failed) throw failure
      if (publishError !== undefined) throw publishError
      return result
    }
  }
}

module.exports = createScreenshot
module.exports.claimOutputPath = claimOutputPath
module.exports.releaseOutputPath = releaseOutputPath
module.exports.resolveOutputPath = resolveOutputPath
module.exports.publishOutput = publishOutput
module.exports.outputPathClaimCount = outputPathClaimCount
module.exports.publishedPathCount = publishedPathCount
module.exports.reserveOutputClaim = reserveOutputClaim
module.exports.finishReservation = finishReservation
module.exports.createCapture = createCapture
module.exports.isWhiteScreenshot = isWhiteScreenshot
module.exports.takeScreenshot = takeScreenshot
module.exports.captureUnlessNavigated = require('./capture-unless-navigated')
module.exports.evaluateIsolated = evaluateIsolated
module.exports.SCREENSHOT_DEFAULT_OPTS = SCREENSHOT_DEFAULT_OPTS
