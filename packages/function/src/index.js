'use strict'

const {
  isBrowserlessError,
  ensureError,
  browserTimeout,
  isRetryable,
  markAsProcessed
} = require('@browserless/errors')
const createIsolatedFunction = require('isolated-function')
const requireOneOf = require('require-one-of')
const { isHttpResponse, serializeResponse } = require('./response')
const withTimeout = require('./with-timeout')
const pReflect = require('p-reflect').default
const pRetry = require('p-retry')

const { AbortError } = pRetry

const { SLOT } = createIsolatedFunction
const createRunFunction = require('./function')
const { isLookalikeProtocolError } = require('./protocol-error')
const template = require('./template')
const path = require('path')

// `isolated-function` reads these to know which dependencies a snippet requires
// are already on disk, so it can skip installing them. Walking up from a
// dependency only lands on the consumer's `node_modules` under a flat install:
// with pnpm it lands inside the isolated store, which holds that dependency's
// own dependencies and nothing else, so every snippet paid a fresh install.
// `module.paths` is the resolution chain Node itself would use from here, so it
// reaches the consumer under either layout.
const nodeModulesOf = file => {
  const marker = `${path.sep}node_modules${path.sep}`
  return file.slice(0, file.lastIndexOf(marker) + marker.length - 1)
}

const nodePaths = [
  ...new Set([nodeModulesOf(require.resolve('@cloudflare/puppeteer')), ...module.paths])
]

const DEFAULT_TIMEOUT = 30000

const USER_AGENT_READ_TIMEOUT = 1000

const USER_AGENT_OVERRIDE = Symbol.for('browserless.userAgentOverride')

const stringify = fn => fn.toString().trim().replace(/;$/, '')

/**
 * Asked over the page's own session: detaching any other session of the page
 * makes Chromium drop the `navigator.platform` set with its user agent.
 */
const getTargetId = async page => {
  try {
    const { targetInfo } = await page._client().send('Target.getTargetInfo')
    return targetInfo.targetId
  } catch {
    return undefined
  }
}

const readDevice = async page => {
  if (typeof page?.evaluate !== 'function' || typeof page.viewport !== 'function') return undefined
  const { value: userAgent } = await pReflect(page.evaluate(() => navigator.userAgent))
  const viewport = page.viewport()
  return userAgent && viewport ? { userAgent, viewport } : undefined
}

const hasReleasedMetrics = ({ profiling }) => profiling?.phases.release !== undefined

const hasAbandonedPage = ({ profiling }) =>
  profiling?.phases.viewport !== undefined && profiling.phases.disconnect === undefined

/**
 * Chrome skips an override equal to the one the session already has, although
 * another session replaced it meanwhile. So it is cleared first. Commands of a
 * session run in order, so nothing waits for these.
 */
const emulateAgain = page => {
  const viewport = page.viewport?.()
  if (!viewport) return
  pReflect(page._client().send('Emulation.clearDeviceMetricsOverride'))
  pReflect(page.setViewport(viewport))
}

const overrideToRestore = async page => {
  const override = page[USER_AGENT_OVERRIDE]
  if (!override) return undefined
  const read = page.evaluate(() => navigator.userAgent)
  const { value: userAgent } = await pReflect(
    withTimeout(read, USER_AGENT_READ_TIMEOUT, () => undefined)
  )
  return userAgent === override.userAgent ? override : undefined
}

/** The disconnect of the isolate drops the platform too, so it is sent again. */
const restorePlatform = (page, override) => {
  if (override) {
    pReflect(page._client().send('Emulation.setUserAgentOverride', page[USER_AGENT_OVERRIDE]))
  }
}

const isPageNotFound = error => error?.message === template.PAGE_NOT_FOUND

const withResult = (error, result) =>
  Object.defineProperty(error, 'result', { value: result, enumerable: false, configurable: true })

const wsEndpointOf = page => {
  const browser = typeof page.browser === 'function' ? page.browser() : undefined
  return typeof browser?.wsEndpoint === 'function' ? browser.wsEndpoint() : undefined
}

const isPlainObject = value => {
  if (value === null || typeof value !== 'object') return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === null || prototype === Object.prototype
}

const assertArgs = args => {
  if (args !== undefined && !isPlainObject(args)) {
    throw new TypeError('Expected `args` to be a plain object')
  }
}

module.exports = ({ tmpdir, installSsrf } = {}) => {
  const isolatedFunction = createIsolatedFunction({ tmpdir, nodePaths, installSsrf })
  const runFunction = createRunFunction(isolatedFunction)

  const toPageValues = extendPage => {
    if (!extendPage) return
    const values = Object.fromEntries(
      Object.entries(extendPage).filter(([, value]) => typeof value !== 'function')
    )
    return Object.keys(values).length ? values : undefined
  }

  const createFunction = (
    fn,
    {
      getBrowserless = requireOneOf(['browserless']),
      retry = 2,
      timeout: requestedTimeout,
      gotoOpts,
      extendPage,
      hostPage,
      needsBrowser: needsBrowserOverride,
      usesPage: usesPageOverride,
      pageAccess,
      getPage,
      onAttemptFailed,
      args: baseArgs,
      ...opts
    } = {}
  ) => {
    assertArgs(baseArgs)
    const timeout = requestedTimeout ?? DEFAULT_TIMEOUT
    const code = stringify(fn)
    const usesPage = usesPageOverride ?? pageAccess?.usesPage ?? template.isUsingPage(code)
    const stubs = { ...extendPage, ...hostPage }
    const needsNetwork =
      needsBrowserOverride === true ||
      (pageAccess
        ? template.needsBrowserFor({ ...pageAccess, usesPage }, stubs)
        : template.needsBrowser(code, stubs, usesPage))
    const source = createRunFunction.buildTemplate(SLOT, {
      usesPage,
      needsBrowser: needsNetwork,
      extendPage,
      hostPage
    })
    const pageValues = toPageValues(extendPage)
    let browserPromise

    const getBrowser = async () => {
      if (!browserPromise) {
        browserPromise = Promise.resolve(getBrowserless()).catch(error => {
          browserPromise = undefined
          throw error
        })
      }
      return browserPromise
    }

    const withPrebuiltSource = (runFunctionOpts, network) =>
      runFunctionOpts.code === code
        ? { ...runFunctionOpts, needsNetwork: network, usesPage, source }
        : runFunctionOpts

    const splitArgs = ({ args: callArgs, ...callOpts }) => {
      assertArgs(callArgs)
      if (baseArgs === undefined && callArgs === undefined) return { callOpts }
      return { callOpts, args: { ...baseArgs, ...callArgs } }
    }

    const buildRunOpts = async ({ page, device, response, url, call, strictTarget = false }) => {
      if (!page) throw new Error(template.PAGE_NOT_FOUND)
      const targetId = await getTargetId(page)
      if (strictTarget && !targetId) throw new Error(template.PAGE_NOT_FOUND)

      const resolvedDevice = device ?? (await readDevice(page))

      const browserWSEndpoint = wsEndpointOf(page)
      if (!browserWSEndpoint) throw new Error('Browser WebSocket endpoint not found')

      const { callOpts, args } = call
      const override = await overrideToRestore(page)

      const runOpts = withPrebuiltSource(
        {
          url,
          code,
          device: resolvedDevice,
          extendPage,
          hostPage,
          ...opts,
          ...callOpts,
          ...(pageValues && { pageValues }),
          ...(isHttpResponse(response) && { _response: serializeResponse(response) }),
          browserWSEndpoint,
          targetId,
          _viewport: page.viewport?.() ?? null,
          ...(strictTarget && { strictTarget: true }),
          ...(args && { args })
        },
        needsNetwork
      )
      return { runOpts, override }
    }

    const runOnPage = async (page, { runOpts, override }) => {
      const result = await runFunction(runOpts)
        .catch(error => {
          emulateAgain(page)
          throw markAsProcessed(error)
        })
        .finally(() => restorePlatform(page, override))
      if (hasReleasedMetrics(result) || hasAbandonedPage(result)) emulateAgain(page)
      return result
    }

    const settle = result => {
      if (result.isFulfilled || isLookalikeProtocolError(result.value)) return result
      const error = ensureError(result.value)
      if (isBrowserlessError(error)) throw withResult(error, result)
      return result
    }

    const runWithGivenPage = async (url, call) => {
      let isRejected = false

      // `timeout` is not forwarded to `runFunction`, so it is applied here.
      // p-retry waits its backoff before calling `run` again and the timeout
      // can land inside that gap, so `run` checks the flag.
      const abortIfTimedOut = () => {
        if (isRejected) throw new AbortError()
      }

      const run = async () => {
        abortIfTimedOut()
        const { page, device, response } = await getPage()
        const result = await runOnPage(
          page,
          await buildRunOpts({ page, device, response, url, call, strictTarget: true })
        )
        if (!result.isFulfilled && isPageNotFound(ensureError(result.value))) {
          throw new Error(template.PAGE_NOT_FOUND)
        }
        return settle(result)
      }

      // The CDP attach and websocket connect are what fail transiently
      const task = () =>
        pRetry(run, {
          retries: retry,
          onFailedAttempt: async error => {
            if (error.name === 'AbortError') throw error
            abortIfTimedOut()
            if (onAttemptFailed) await onAttemptFailed(error)
            if (!isRetryable(error) && !isPageNotFound(error)) throw error
          }
        })

      return withTimeout(task(), timeout, () => {
        isRejected = true
        throw browserTimeout({ timeout })
      })
    }

    const runWithBrowser = async (url, call) => {
      const browser = await getBrowser()
      const browserless = await browser.createContext({ retry, timeout: requestedTimeout })

      return browserless
        .withPage((page, goto) => async () => {
          const { device, response } = await goto(page, { url, timeout, ...gotoOpts })
          return settle(
            await runOnPage(page, await buildRunOpts({ page, device, response, url, call }))
          )
        })()
        .finally(() => pReflect(browserless.destroyContext()))
    }

    const runWithoutBrowser = (url, { callOpts, args }) => {
      const run = runFunction(
        withPrebuiltSource(
          {
            url,
            code,
            extendPage,
            hostPage,
            ...opts,
            ...callOpts,
            ...(pageValues && { pageValues }),
            ...(args && { args })
          },
          false
        )
      ).then(settle)
      return withTimeout(run, timeout, () => {
        throw browserTimeout({ timeout })
      })
    }

    return async (url, fnOpts = {}) => {
      const call = splitArgs(fnOpts ?? {})
      if (!needsNetwork) return runWithoutBrowser(url, call)
      return getPage ? runWithGivenPage(url, call) : runWithBrowser(url, call)
    }
  }

  createFunction.teardown = () => isolatedFunction.teardown()
  createFunction.shells = isolatedFunction.shells

  return createFunction
}

module.exports.inspect = template.inspect
module.exports.pageAccessOf = template.pageAccessOf
