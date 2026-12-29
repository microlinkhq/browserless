'use strict'

const {
  ensureError,
  browserTimeout,
  contextDisconnected,
  isRetryable
} = require('@browserless/errors')
const createScreenshot = require('@browserless/screenshot')
const debug = require('debug-logfmt')('browserless')
const createGoto = require('@browserless/goto')
const createPdf = require('@browserless/pdf')
const { withLock } = require('superlock')
const pReflect = require('p-reflect').default
const withTimeout = require('./with-timeout')
const pRetry = require('p-retry')

const { AbortError } = pRetry

const { forwardProxy, closeForwarder } = require('./proxy-forwarder')
const driver = require('./driver')

// Chrome can stop answering CDP while `connected` stays true, so the
// disconnect respawn never runs. Puppeteer then waits out its 180s protocol
// timeout on every context, and each wait holds a pool slot.
const CREATE_CONTEXT_TIMEOUT = 10_000

const MAX_TIMER_DELAY = 2 ** 31 - 1

const closeLateContext = pending => pending.then(context => context.close()).catch(() => {})

const releaseOnClose = (page, release) =>
  page.isClosed() ? release() : page.once('close', release)

const isUnresponsiveBrowser = error =>
  error?.name === 'TimeoutError' ||
  (typeof error?.message === 'string' &&
    error.message.includes('timed out') &&
    error.message.includes('protocolTimeout'))

const WINDOW_TURN_POLL = 25

const windowTurns = new WeakMap()

const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds))

/** Pages of an empty context share one Chrome window if they open together. */
const holdUntilContextHasPage = (browserContext, opening) =>
  new Promise(resolve => {
    const finish = () => {
      clearInterval(timer)
      resolve()
    }
    const timer = setInterval(() => {
      try {
        if (browserContext.targets().length > 0) finish()
      } catch {
        finish()
      }
    }, WINDOW_TURN_POLL)
    opening.then(finish, finish)
  })

const waitForTurn = async (browserContext, turn, throwIfOver) => {
  while (windowTurns.get(browserContext) === turn) {
    throwIfOver()
    await Promise.race([turn, delay(WINDOW_TURN_POLL)])
  }
}

const openWindow = async (browserContext, throwIfOver) => {
  throwIfOver()
  const open = () => browserContext.newPage({ type: 'window' })
  if (browserContext.targets().length > 0) return open()
  const turn = windowTurns.get(browserContext)
  if (turn) {
    await waitForTurn(browserContext, turn, throwIfOver)
    return openWindow(browserContext, throwIfOver)
  }
  const opening = open()
  const held = holdUntilContextHasPage(browserContext, opening)
  windowTurns.set(
    browserContext,
    held.then(() => windowTurns.delete(browserContext))
  )
  return opening
}

module.exports = ({ timeout: globalTimeout = 30000, ...launchOpts } = {}) => {
  const lock = withLock()
  const goto = createGoto({ timeout: globalTimeout, ...launchOpts })
  const { defaultViewport } = goto

  let isClosed = false
  const forwarders = new Set()

  const close = async opts => {
    isClosed = true
    await Promise.all([...forwarders].map(closeForwarder))
    return browserProcessPromise.then(
      browserProcess => driver.close(browserProcess, opts),
      () => {}
    )
  }

  const respawn = ({ force = false } = {}) =>
    !isClosed &&
    Promise.all([
      browserProcessPromise.then(
        browser => driver.close(browser, { force }),
        () => {}
      ),
      (browserProcessPromise = spawn({ respawn: true }))
    ])

  const spawn = ({ respawn: isRespawn = false } = {}) => {
    const promise = driver.spawn({
      defaultViewport,
      handleSIGINT: false,
      handleSIGTERM: false,
      handleSIGHUP: false,
      timeout: globalTimeout,
      ...launchOpts
    })

    // A launch failure reaches callers through browserProcessPromise.
    promise.then(
      async browser => {
        if (launchOpts.mode !== 'connect') {
          browser.once('disconnected', () =>
            getBrowser().catch(error => {
              const { message } = ensureError(error)
              debug('respawn:error', { message })
            })
          )
        }
        debug('spawn', {
          respawn: isRespawn,
          pid: driver.pid(browser) || launchOpts.mode,
          version: await browser.version().catch(() => {})
        })
      },
      error => {
        failedLaunches.add(promise)
        debug('spawn:error', { respawn: isRespawn, message: ensureError(error).message })
      }
    )

    return promise
  }

  const failedLaunches = new WeakSet()
  let browserProcessPromise = spawn()

  const createBrowserContext = async contextOpts => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const browser = await getBrowser()
      const pending = browser.createBrowserContext(contextOpts)

      try {
        return await withTimeout(pending, Math.min(globalTimeout, CREATE_CONTEXT_TIMEOUT))
      } catch (error) {
        closeLateContext(pending)
        if (attempt > 0 || !isUnresponsiveBrowser(error)) throw error
        debug('respawn', { reason: 'createBrowserContext', message: error.message })
        await lock(async () => {
          const current = await browserProcessPromise.catch(() => {})
          if (current === browser) await respawn({ force: true })
        })
      }
    }
  }

  const getBrowser = async () => {
    if (isClosed) return browserProcessPromise
    const retryableLaunch = failedLaunches.has(browserProcessPromise)
      ? browserProcessPromise
      : undefined
    const browserProcess = await lock(async () => {
      const browserProcess = await browserProcessPromise.catch(() => {})
      if (browserProcess?.connected) return browserProcess
      const isLaunchFailureToShare = !browserProcess && browserProcessPromise !== retryableLaunch
      if (isLaunchFailureToShare) return browserProcessPromise
      await respawn()
    })

    return browserProcess || getBrowser()
  }

  const createContext = async ({ retry = 2, timeout: contextTimeout, ...contextOpts } = {}) => {
    let forwardedContextOpts
    const forwardContextOpts = () => {
      const forwarding = forwardProxy(contextOpts, { mode: launchOpts.mode })
      forwardedContextOpts = forwarding
      forwarders.add(forwarding)
      forwarding.catch(() => {
        forwarders.delete(forwarding)
        forwardedContextOpts = undefined
      })
      return forwarding
    }
    const openGeneration = () => {
      const promise = isClosed
        ? Promise.reject(contextDisconnected())
        : (forwardedContextOpts ?? forwardContextOpts()).then(createBrowserContext)
      const generation = { promise, holders: 0 }
      promise.catch(() => {
        if (current === generation) current = undefined
      })
      return generation
    }
    let current = openGeneration()
    const retired = new Set()
    let isDestroyed = false
    const pageMetadata = new WeakMap()
    const isAbandoned = () => isClosed || isDestroyed

    const currentGeneration = () => (current ??= openGeneration())

    const getBrowserContext = () =>
      isAbandoned() ? Promise.reject(contextDisconnected()) : currentGeneration().promise

    const closeGeneration = generation => {
      generation.closing ??= pReflect(generation.promise.then(context => context.close())).then(
        () => retired.delete(generation)
      )
      return generation.closing
    }

    const closeIfIdle = generation => {
      if (generation.holders === 0 && retired.has(generation)) return closeGeneration(generation)
    }

    const retire = generation => {
      if (generation !== current) return
      current = undefined
      retired.add(generation)
      return closeIfIdle(generation)
    }

    const holdGeneration = () => {
      const generation = currentGeneration()
      generation.holders++
      let isHeld = true
      const release = () => {
        if (!isHeld) return
        isHeld = false
        generation.holders--
        closeIfIdle(generation)
      }
      return { generation, release }
    }

    const createPage = async (name, browserContextPromise, throwIfOver) => {
      const duration = debug.duration('createPage')
      const browserContext = await browserContextPromise
      const page = await openWindow(browserContext, throwIfOver)
      const metadata = {
        id: page._client().id(),
        contextId: browserContext.id,
        browserPid: driver.pid(page.browser())
      }
      pageMetadata.set(page, metadata)
      duration({ name, ...metadata })
      return page
    }

    const throwIfAbandoned = () => {
      if (isAbandoned()) throw contextDisconnected()
    }

    const openPage = async name => {
      throwIfAbandoned()
      const { generation, release } = holdGeneration()
      try {
        const page = await createPage(name, generation.promise, throwIfAbandoned)
        releaseOnClose(page, release)
        return page
      } catch (error) {
        release()
        throw error
      }
    }

    const closePage = async (page, name) => {
      if (page && !page.isClosed()) {
        const duration = debug.duration('closePage')
        if (page.disableAdblock) page.disableAdblock()
        await pReflect(page.close())
        duration({ name, ...(pageMetadata.get(page) || {}) })
        pageMetadata.delete(page)
      }
    }

    const withPage = (fn, { timeout: evaluateTimeout, keepPage = false } = {}) => {
      const name = fn.name || 'anonymous'

      return async (...args) => {
        let isRejected = false
        let attemptHold

        async function run () {
          let page
          const throwIfOver = () => {
            if (isAbandoned() || isRejected) throw contextDisconnected()
          }
          let closePageTimeout
          let isRetained = false

          const startCloseTimeout = () => {
            if (timeout > MAX_TIMER_DELAY) return
            const timer = setTimeout(() => {
              closePage(page, name).catch(error => {
                const { message, code, name } = ensureError(error)
                debug('closePage:timeout:error', { message, code, name })
              })
            }, timeout)
            timer.unref()
            return timer
          }

          try {
            throwIfOver()
            attemptHold = holdGeneration()
            page = await createPage(name, attemptHold.generation.promise, throwIfOver)
            throwIfOver()
            closePageTimeout = startCloseTimeout()
            const value = await fn(page, goto)(...args)
            if (isAbandoned()) throw contextDisconnected()
            if (keepPage && !isRejected) isRetained = true
            else await closePage(page, `${name}:success`)
            return value
          } catch (error) {
            await closePage(page, `${name}:error`)
            if (!isRejected) throw ensureError(error)
          } finally {
            if (closePageTimeout) clearTimeout(closePageTimeout)
            if (isRetained) {
              startCloseTimeout()
              releaseOnClose(page, attemptHold.release)
            } else attemptHold?.release()
          }
        }

        const task = () =>
          pRetry(run, {
            retries: retry,
            onFailedAttempt: async error => {
              debug('onFailedAttempt', { name: error.name, code: error.code, isRejected })
              if (error.name === 'AbortError') throw error
              if (isRejected) throw new AbortError()
              if (!isRetryable(error)) throw error
              if (isAbandoned()) throw new AbortError()
              const { message, attemptNumber, retriesLeft } = error
              await retire(attemptHold.generation)
              debug('retry', { attemptNumber, retriesLeft, message })
            }
          })

        const timeout = evaluateTimeout ?? contextTimeout ?? globalTimeout

        return withTimeout(task(), timeout, () => {
          isRejected = true
          attemptHold.release()
          throw browserTimeout({ timeout })
        })
      }
    }

    const evaluate = (fn, gotoOpts) => {
      const { keepPage, ...navigateOpts } = gotoOpts ?? {}

      return withPage(
        Object.defineProperty(
          (page, goto) => async (url, opts) => {
            const { response, error } = await goto(page, { url, ...navigateOpts, ...opts })
            return fn(page, response, error)
          },
          'name',
          {
            value: fn.name || 'evaluate',
            writable: false
          }
        ),
        { ...navigateOpts, keepPage }
      )
    }

    let destroying
    const destroyContext = () => (destroying ??= closeContext())

    const closeContext = async () => {
      isDestroyed = true
      const closingGenerations = [current, ...retired].filter(Boolean)
      const closingContextOpts = forwardedContextOpts
      current = undefined
      forwardedContextOpts = undefined
      if (!closingContextOpts) return

      try {
        await Promise.all(closingGenerations.map(closeGeneration))
        debug('destroyContext', { contexts: closingGenerations.length })
      } finally {
        forwarders.delete(closingContextOpts)
        await closeForwarder(closingContextOpts)
      }
    }

    return {
      respawn,
      context: getBrowserContext,
      browser: getBrowser,
      evaluate,
      goto,
      report: withPage(require('./report')),
      html: evaluate(page => page.content(), { flattenShadowDOM: true }),
      page: openPage,
      pdf: withPage(createPdf({ goto })),
      screenshot: withPage(createScreenshot({ goto })),
      text: evaluate(page =>
        page
          .mainFrame()
          .isolatedRealm()
          .evaluate(() => document.body.innerText)
      ),
      getDevice: goto.getDevice,
      destroyContext,
      withPage
    }
  }

  return { createContext, respawn, browser: getBrowser, close, isClosed: () => isClosed }
}

module.exports.driver = driver
