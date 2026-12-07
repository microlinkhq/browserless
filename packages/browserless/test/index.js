'use strict'

const { setTimeout } = require('timers/promises')
const { request } = require('http')
const $ = require('tinyspawn')
const path = require('path')
const { default: ava } = require('ava')

const { runServer, createBrowser, getBrowserContext, getBrowser } = require('@browserless/test')
const { detectBuild, parseGalliumVersion } = require('../src/report')

const test = process.env.CI ? ava.serial : ava

const BACKOFF_GAP_MS = 200

test('detectBuild distinguishes testing builds from branded Chrome', t => {
  // Chrome for Testing (puppeteer cache) -> 'chrome-for-testing'
  t.is(
    detectBuild('/root/.cache/chrome/linux-150.0.7871.24/chrome-linux64/chrome'),
    'chrome-for-testing'
  )
  t.is(
    detectBuild(
      '/Users/x/.cache/puppeteer/chrome/mac_arm-150/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'
    ),
    'chrome-for-testing'
  )
  t.is(
    detectBuild('C:\\Users\\x\\.cache\\chrome\\win64-150\\chrome-win64\\chrome.exe'),
    'chrome-for-testing'
  )
  // chrome-headless-shell / Chromium
  t.is(
    detectBuild('/root/.cache/chrome-headless-shell/linux-150/chrome-headless-shell'),
    'chrome-headless-shell'
  )
  t.is(detectBuild('/usr/lib/chromium/chromium'), 'Chromium')
  // Branded Google Chrome must NOT be misreported as a testing build.
  t.is(detectBuild('/opt/google/chrome/chrome'), null)
  t.is(detectBuild('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'), null)
  t.is(detectBuild('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'), null)
  t.is(detectBuild('/usr/bin/google-chrome-stable'), null)
})

test('parseGalliumVersion reads the loaded Mesa version from the .so filename', t => {
  // Source-built Mesa side-loaded over the distro package: the version comes from
  // the actual driver, NOT dpkg (which would report the stale apt package).
  t.is(
    parseGalliumVersion(['libGLX_mesa.so.0', 'libgallium-26.1.3.so', 'libEGL_mesa.so.0']),
    '26.1.3'
  )
  // Two-component versions are valid too.
  t.is(parseGalliumVersion(['libgallium-25.0.so']), '25.0')
  // No versioned gallium driver present -> null (caller falls back to dpkg).
  t.is(parseGalliumVersion(['libgallium.so', 'libGLX_mesa.so.0']), null)
  t.is(parseGalliumVersion([]), null)
})

require('@browserless/test/suite')(getBrowser())
test('pass specific options to a context', async t => {
  const proxiedRequestUrls = []

  const proxyUrl = await runServer(t, async ({ req, res }) => {
    proxiedRequestUrls.push(req.url)

    const proxyRequest = request(
      req.url,
      {
        method: req.method,
        headers: req.headers
      },
      proxyResponse => {
        res.writeHead(proxyResponse.statusCode, proxyResponse.headers)
        proxyResponse.pipe(res, {
          end: true
        })
      }
    )

    req.pipe(proxyRequest, {
      end: true
    })
  })

  const url = await runServer(t, ({ res }) => {
    res.writeHead(200, { 'Content-Type': 'text/html' })
    res.end('<html><body><h1>origin server reached</h1></body></html>')
  })

  const browserless = await getBrowserContext(t, {
    proxyServer: proxyUrl.slice(0, -1),
    proxyBypassList: ['<-loopback>']
  })
  const text = await browserless.text(url)

  t.is(text, 'origin server reached')
  t.is(proxiedRequestUrls[0], new URL(url).toString())
  t.true(proxiedRequestUrls.every(requestUrl => new URL(requestUrl).origin === new URL(url).origin))
})

test('report() returns browser, GPU backend and host CPU', async t => {
  const browserless = await getBrowserContext(t)
  const { browser, environment, os, gpu, cpu, memory } = await browserless.report()

  t.is(typeof browser.name, 'string')
  t.is(typeof browser.headless, 'boolean')
  t.true(browser.arguments === undefined || Array.isArray(browser.arguments))
  t.true(browser.customArguments === undefined || Array.isArray(browser.customArguments))

  t.is(typeof environment.virtualized, 'boolean')
  t.is(typeof environment.container, 'boolean')

  t.true(gpu.webgl.v1.supported)
  t.true(gpu.webgl.v2.supported)
  t.is(typeof gpu.graphics.name, 'string') // OpenGL / Vulkan / Metal / Direct3D11
  t.true(['hardware', 'software'].includes(gpu.type))
  t.is(typeof gpu.webgpu.supported, 'boolean')
  // never a silent SwiftShader / 2D fallback (~4x slower on the GPU-less fleet).
  t.false(/swiftshader/i.test(gpu.webgl.v1.unmaskedRenderer), gpu.webgl.v1.unmaskedRenderer)
  t.true(Array.isArray(gpu.webgl.v1.extensions))
  t.true(gpu.webgl.v1.capabilities.maxTextureSize > 0)
  // --use-angle=gl resolves to Mesa llvmpipe on the GPU-less Linux target (CI
  // under Xvfb); native GL elsewhere, so pin the software path only on CI.
  if (process.env.CI) {
    t.is(gpu.vendor, 'Mesa', gpu.webgl.v1.unmaskedRenderer)
    t.is(gpu.device, 'llvmpipe', gpu.webgl.v1.unmaskedRenderer)
    t.is(gpu.type, 'software')
    t.is(gpu.graphics.translationLayer, 'ANGLE')
    t.is(gpu.graphics.name, 'OpenGL')
  }

  t.is(typeof os.platform, 'string')
  t.is(typeof os.release, 'string')
  t.true(cpu.cores > 0)
  t.true(cpu.threads > 0)
  t.is(typeof cpu.model, 'string')
  if (process.platform === 'linux') t.true(Array.isArray(cpu.flags))
  t.true(memory.total > 0)
})

test('report({ benchmark: true }) includes a WebGL performance benchmark', async t => {
  const browserless = await getBrowserContext(t)
  const { performance } = await browserless.report({ benchmark: true })

  t.truthy(performance)
  t.true(performance.webgl.frames > 0)
  t.true(performance.webgl.totalMs > 0)
  t.true(performance.webgl.fps > 0)
})

test('ensure to destroy browser contexts', async t => {
  const browserlessFactory = createBrowser()
  t.teardown(browserlessFactory.close)

  const browser = await browserlessFactory.browser()

  t.is(browser.browserContexts().length, 1)

  const browserless = await browserlessFactory.createContext()

  await browserless.context()

  t.is(browser.browserContexts().length, 2)

  await browserless.destroyContext()

  t.is(browser.browserContexts().length, 1)
})

test('force to destroy a browser context', async t => {
  const browserlessFactory = createBrowser()
  t.teardown(browserlessFactory.close)

  const browserless = await browserlessFactory.createContext()

  const promise = browserless.html('https://example.com')

  await setTimeout(500)

  await browserless.destroyContext({
    force: true
  })

  const error = await Promise.resolve(promise).catch(error => error)

  t.is(error.name, 'AbortError')
})

const abandonMidCall = async (t, abandon, { contextOpts, code = 'EPROTOCOL' } = {}) => {
  const browserlessFactory = require('..')({ timeout: 30000 })
  t.teardown(() => browserlessFactory.close())
  const browserless = await browserlessFactory.createContext(contextOpts)
  await browserless.context()
  let attempts = 0

  const outcome = await browserless
    .withPage(() => async () => {
      if (attempts++ > 0) return 'retried'
      await abandon({ browserless, browserlessFactory })
      throw Object.assign(new Error('context reset'), { code })
    })()
    .catch(error => [error.name, error.message])

  return { attempts, outcome }
}

const destroy = ({ browserless }) => browserless.destroyContext()
const close = ({ browserlessFactory }) => browserlessFactory.close()

for (const proxyServer of [
  undefined,
  'http://proxy.example:8080',
  'http://user:secret@127.0.0.1:9'
]) {
  test(`a context destroyed mid-call with ${proxyServer} proxy does not retry`, async t => {
    t.deepEqual(await abandonMidCall(t, destroy, { contextOpts: { proxyServer } }), {
      attempts: 1,
      outcome: ['AbortError', undefined]
    })
  })
}

test('a context destroyed mid-call keeps a non-retryable error', async t => {
  t.deepEqual(await abandonMidCall(t, destroy, { code: 'EFATAL' }), {
    attempts: 1,
    outcome: ['Error', 'context reset']
  })
})

const failFirstAttempt = (beforeFailing = async () => {}) => {
  let attempts = 0
  return () => async () => {
    if (attempts++ > 0) return attempts
    await beforeFailing()
    throw Object.assign(new Error('context reset'), { code: 'EPROTOCOL' })
  }
}

const callsAfterDestroy = {
  html: [browserless => browserless.html('about:blank'), { name: 'AbortError' }],
  text: [browserless => browserless.text('about:blank'), { name: 'AbortError' }],
  screenshot: [browserless => browserless.screenshot('about:blank'), { name: 'AbortError' }],
  pdf: [browserless => browserless.pdf('about:blank'), { name: 'AbortError' }],
  evaluate: [
    browserless => browserless.evaluate(page => page.title())('about:blank'),
    { name: 'AbortError' }
  ],
  withPage: [browserless => browserless.withPage(() => async () => 'ok')(), { name: 'AbortError' }],
  report: [browserless => browserless.report(), { name: 'AbortError' }],
  page: [
    browserless => browserless.page(),
    { name: 'BrowserlessError', code: 'EBRWSRCONTEXTCONNRESET' }
  ],
  context: [
    browserless => browserless.context(),
    { name: 'BrowserlessError', code: 'EBRWSRCONTEXTCONNRESET' }
  ]
}

for (const [name, [call, expected]] of Object.entries(callsAfterDestroy)) {
  test(`.${name}() after destroyContext rejects without opening a context`, async t => {
    const browserlessFactory = createBrowser()
    t.teardown(browserlessFactory.close)
    const browser = await browserlessFactory.browser()
    const browserless = await browserlessFactory.createContext()
    await browserless.context()
    await browserless.destroyContext()

    await t.throwsAsync(call(browserless), expected)
    t.is(browser.browserContexts().length, 1)
  })
}

test('destroying another context does not stop a call from retrying', async t => {
  const browserlessFactory = createBrowser()
  t.teardown(browserlessFactory.close)
  const destroyed = await browserlessFactory.createContext()
  const browserless = await browserlessFactory.createContext()
  await Promise.all([destroyed.context(), browserless.context()])

  t.is(await browserless.withPage(failFirstAttempt(destroyed.destroyContext))(), 2)
})

test('a destroyed context leaves no browser context behind', async t => {
  const browserlessFactory = createBrowser()
  t.teardown(browserlessFactory.close)
  const browserless = await browserlessFactory.createContext()
  const browser = await browserless.browser()
  let onRequest
  const requested = new Promise(resolve => {
    onRequest = resolve
  })
  const url = await runServer(t, () => onRequest())

  const promise = browserless.html(url)
  await requested
  await browserless.destroyContext()
  const error = await Promise.resolve(promise).catch(error => error)

  t.is(error.name, 'AbortError')
  t.is(browser.browserContexts().length, 1)
})

test('a call started while destroyContext runs rejects without opening a context', async t => {
  const browserlessFactory = createBrowser()
  t.teardown(browserlessFactory.close)
  const browser = await browserlessFactory.browser()
  const browserless = await browserlessFactory.createContext()
  await browserless.context()

  const destroying = browserless.destroyContext()
  const error = await t.throwsAsync(browserless.withPage(() => async () => 'ok')())
  await destroying

  t.is(error.name, 'AbortError')
  t.is(browser.browserContexts().length, 1)
})

test('a call retrying while the browser closes does not retry', async t => {
  t.deepEqual(await abandonMidCall(t, close), {
    attempts: 1,
    outcome: ['AbortError', undefined]
  })
})

const abandonBetweenAttempts = async (t, abandon) => {
  const browserlessFactory = require('..')({ timeout: 30000 })
  t.teardown(() => browserlessFactory.close())
  const browserless = await browserlessFactory.createContext()
  const browser = await browserless.browser()
  let attempts = 0
  let abandoned

  const outcome = await browserless
    .withPage(() => async () => {
      if (attempts++ > 0) return 'retried'
      abandoned = setTimeout(BACKOFF_GAP_MS).then(() =>
        abandon({ browserless, browserlessFactory })
      )
      throw Object.assign(new Error('context reset'), { code: 'EPROTOCOL' })
    })()
    .catch(error => [error.name, error.message])
  await abandoned

  return { attempts, outcome, contexts: browser.browserContexts().length }
}

test('a context destroyed while a retry waits does not retry', async t => {
  t.deepEqual(await abandonBetweenAttempts(t, destroy), {
    attempts: 1,
    outcome: ['AbortError', undefined],
    contexts: 1
  })
})

test('a browser closed while a retry waits does not retry', async t => {
  const { attempts, outcome } = await abandonBetweenAttempts(t, close)
  t.deepEqual({ attempts, outcome }, { attempts: 1, outcome: ['AbortError', undefined] })
})

for (const keepPage of [false, true]) {
  test(`a call that finishes after destroyContext rejects with keepPage ${keepPage}`, async t => {
    const browserlessFactory = createBrowser()
    t.teardown(browserlessFactory.close)
    const browserless = await browserlessFactory.createContext()
    let attempts = 0

    const outcome = await browserless
      .withPage(
        page => async () => {
          attempts++
          await browserless.destroyContext()
          return page
        },
        { keepPage }
      )()
      .then(
        () => 'resolved',
        error => error.name
      )

    t.deepEqual({ attempts, outcome }, { attempts: 1, outcome: 'AbortError' })
  })
}

test('a call destroyed while its page closes keeps its value', async t => {
  const browserlessFactory = createBrowser()
  t.teardown(browserlessFactory.close)
  const browserless = await browserlessFactory.createContext()

  const value = await browserless.withPage(page => async () => {
    const closePage = page.close.bind(page)
    page.close = async () => {
      await browserless.destroyContext()
      return closePage()
    }
    return 'value'
  })()

  t.is(value, 'value')
})

test('a call retrying while the browser closes keeps a non-retryable error', async t => {
  t.deepEqual(await abandonMidCall(t, close, { code: 'EFATAL' }), {
    attempts: 1,
    outcome: ['Error', 'context reset']
  })
})

test('ensure to close browser', async t => {
  const browser = require('..')()
  await browser.close()
  t.true(browser.isClosed())
})

test("don't respawn after close", async t => {
  const script = path.join(__dirname, '../../../packages/benchmark/src/screenshot/speed.js')
  const { exitCode } = await $(`node ${script}`)
  t.is(exitCode, 0)
})

test('respawn under `Protocol error (Target.createBrowserContext): Target closed`', async t => {
  /**
   * It simulates the browser is dead before created a context
   */
  {
    const browserlessFactory = createBrowser()
    t.teardown(browserlessFactory.close)

    const pid = (await browserlessFactory.browser()).process().pid

    process.kill(pid, 'SIGKILL')
    const browserless = await browserlessFactory.createContext()

    await browserless.text('https://example.com')
    await browserless.destroyContext()

    const anotherPid = (await browserlessFactory.browser()).process().pid

    t.true(pid !== anotherPid)
  }

  /**
   * It simulates the browser is dead after created a context
   */
  {
    const browserlessFactory = createBrowser()
    t.teardown(browserlessFactory.close)

    const pid = (await browserlessFactory.browser()).process().pid

    const browserless = await browserlessFactory.createContext()
    process.kill(pid, 'SIGKILL')

    await browserless.text('https://example.com')
    await browserless.destroyContext()

    const anotherPid = (await browserlessFactory.browser()).process().pid

    t.true(pid !== anotherPid)
  }
})

const mockContext = () => ({
  id: 'ctx',
  close: () => Promise.resolve(),
  newPage: () =>
    Promise.resolve({
      _client: () => ({ id: () => 'page-id' }),
      close: () => Promise.resolve(),
      isClosed: () => false
    })
})

const mockBrowser = (t, createBrowserContext) => {
  const browserlessFactory = require('..')
  const { driver } = browserlessFactory
  const originalSpawn = driver.spawn
  const originalClose = driver.close
  const state = { spawned: 0, closeCalls: [] }

  driver.spawn = () => {
    state.spawned += 1
    const attempt = state.spawned
    return Promise.resolve({
      process: () => ({ pid: attempt }),
      connected: true,
      once: () => {},
      version: () => Promise.resolve('mock'),
      createBrowserContext: () => createBrowserContext(attempt),
      close: () => Promise.resolve(),
      disconnect: () => Promise.resolve()
    })
  }

  driver.close = (subprocess, opts) => {
    state.closeCalls.push(opts)
    return Promise.resolve(subprocess.close && subprocess.close())
  }

  t.teardown(() => {
    driver.spawn = originalSpawn
    driver.close = originalClose
  })

  const browser = browserlessFactory({ timeout: 200 })
  t.teardown(browser.close)
  return { browser, state }
}

test('a call that finishes after the browser closes rejects', async t => {
  const { browser } = mockBrowser(t, () => Promise.resolve(mockContext()))
  const browserless = await browser.createContext({ timeout: 5000 })

  const outcome = await browserless
    .withPage(() => async () => {
      await browser.close()
      return 'value'
    })()
    .catch(error => error.name)

  t.is(outcome, 'AbortError')
})

test('a browser closed while a retry waits does not start another attempt', async t => {
  const { browser } = mockBrowser(t, () => Promise.resolve(mockContext()))
  const browserless = await browser.createContext({ timeout: 5000 })
  let attempts = 0
  let closing

  const outcome = await browserless
    .withPage(() => async () => {
      if (attempts++ > 0) return 'retried'
      closing = setTimeout(BACKOFF_GAP_MS).then(browser.close)
      throw Object.assign(new Error('context reset'), { code: 'EPROTOCOL' })
    })()
    .catch(error => error.name)
  await closing

  t.deepEqual({ attempts, outcome }, { attempts: 1, outcome: 'AbortError' })
})

const evaluateOk = async browser => {
  const browserless = await browser.createContext({ retry: 0, timeout: 2000 })
  const evaluate = browserless.withPage(() => async () => 'ok', { timeout: 2000 })
  return evaluate()
}

test('respawn when createBrowserContext does not answer', async t => {
  const context = mockContext()
  const { browser, state } = mockBrowser(t, attempt =>
    attempt === 1 ? new Promise(() => {}) : Promise.resolve(context)
  )

  t.is(await evaluateOk(browser), 'ok')
  t.is(state.spawned, 2)
  t.true(state.closeCalls.some(opts => opts && opts.force === true))
})

test('respawn when createBrowserContext hits the protocol timeout', async t => {
  const context = mockContext()
  const protocolTimeout = new Error(
    "Protocol error (Target.createBrowserContext): Target.createBrowserContext timed out. Increase the 'protocolTimeout' setting in launch/connect calls for a higher timeout if needed."
  )
  protocolTimeout.name = 'ProtocolError'

  const { browser, state } = mockBrowser(t, attempt =>
    attempt === 1 ? Promise.reject(protocolTimeout) : Promise.resolve(context)
  )

  t.is(await evaluateOk(browser), 'ok')
  t.is(state.spawned, 2)
})

test('a failed createBrowserContext does not respawn', async t => {
  const { browser, state } = mockBrowser(t, () => Promise.reject(new Error('proxy rejected')))
  const error = await evaluateOk(browser).catch(err => err)

  t.is(error.message, 'proxy rejected')
  t.is(state.spawned, 1)
})

test('a context created after the timeout is closed', async t => {
  const LATE_MS = 400
  let closed = 0
  const lateContext = () => setTimeout(LATE_MS, { ...mockContext(), close: async () => closed++ })

  const { browser, state } = mockBrowser(t, lateContext)
  const error = await evaluateOk(browser).catch(err => err)
  await setTimeout(LATE_MS)

  t.is(error.name, 'TimeoutError')
  t.is(state.spawned, 2)
  t.is(closed, 2)
})

test('respawn under `Protocol error (Target.createTarget): Target closed`', async t => {
  /**
   * It simulates te context is created but the URL is not set yet
   */
  const browserlessFactory = createBrowser()
  t.teardown(browserlessFactory.close)

  const pid = (await browserlessFactory.browser()).process().pid

  const browserless = await browserlessFactory.createContext()
  await setTimeout(200)
  process.kill(pid, 'SIGKILL')

  await browserless.text('https://example.com')
  await browserless.destroyContext()

  const anotherPid = (await browserlessFactory.browser()).process().pid

  t.true(pid !== anotherPid)
})

test('respawn under `Protocol error (Target.createTarget): Failed to find browser context with id {browserContextId}`', async t => {
  const browserlessFactory = createBrowser()
  t.teardown(browserlessFactory.close)

  const pid = (await browserlessFactory.browser()).process().pid

  const browserless = await browserlessFactory.createContext()
  const contextId = await browserless.context().then(({ id }) => id)

  await browserless.text('https://example.com')
  await browserless.destroyContext()

  const another = await browserlessFactory.createContext()
  t.teardown(another.destroyContext)
  await another.text('https://example.com')
  const anotherContextId = await another.context().then(({ id }) => id)

  const anotherPid = (await browserlessFactory.browser()).process().pid

  t.true(pid === anotherPid)
  t.false(contextId === anotherContextId)
})

test('withPage timeout cleanup should not emit unhandled rejections', async t => {
  const browserlessFactory = require('..')
  const { driver } = browserlessFactory

  const originalSpawn = driver.spawn
  const originalClose = driver.close

  let pid = 1000

  driver.spawn = () => {
    let clientCalls = 0
    let isClosed = false

    const page = {
      _client: () => {
        clientCalls += 1
        if (clientCalls === 1) return { id: () => 'page-id' }
        throw new Error('client disposed')
      },
      close: () => Promise.resolve().then(() => (isClosed = true)),
      isClosed: () => isClosed
    }

    const browserContext = {
      id: 'ctx-1',
      close: () => Promise.resolve(),
      newPage: () => Promise.resolve(page)
    }

    return Promise.resolve({
      process: () => ({ pid: ++pid }),
      connected: true,
      once: () => {},
      version: () => Promise.resolve('mock'),
      createBrowserContext: () => Promise.resolve(browserContext),
      close: () => Promise.resolve(),
      disconnect: () => Promise.resolve()
    })
  }

  driver.close = subprocess => Promise.resolve(subprocess.close && subprocess.close())

  t.teardown(() => {
    driver.spawn = originalSpawn
    driver.close = originalClose
  })

  const browser = browserlessFactory({ timeout: 30 })
  t.teardown(browser.close)

  const browserless = await browser.createContext({ retry: 0 })

  let unhandledError
  const onUnhandledRejection = error => {
    unhandledError = error
  }
  process.once('unhandledRejection', onUnhandledRejection)

  const evaluate = browserless.withPage(() => async () => new Promise(() => {}), { timeout: 30 })
  const error = await evaluate().catch(error => error)

  await setTimeout(60)
  process.removeListener('unhandledRejection', onUnhandledRejection)

  t.is(error.code, 'EBRWSRTIMEOUT')
  t.falsy(unhandledError, unhandledError && unhandledError.message)
})

test('withPage clears timeout cleanup timer after success', async t => {
  const browserlessFactory = require('..')
  const { driver } = browserlessFactory

  const originalSpawn = driver.spawn
  const originalClose = driver.close
  const originalSetTimeout = global.setTimeout
  const originalClearTimeout = global.clearTimeout

  const closePageTimers = new Set()
  const clearedClosePageTimers = new Set()
  let pid = 2000

  global.setTimeout = (fn, timeout, ...args) => {
    const timer = originalSetTimeout(fn, timeout, ...args)
    if (typeof fn === 'function' && fn.toString().includes('closePage(page, name)')) {
      closePageTimers.add(timer)
    }
    return timer
  }

  global.clearTimeout = timer => {
    if (closePageTimers.has(timer)) clearedClosePageTimers.add(timer)
    return originalClearTimeout(timer)
  }

  driver.spawn = () => {
    let isClosed = false

    const page = {
      _client: () => ({ id: () => 'page-id' }),
      close: () => Promise.resolve().then(() => (isClosed = true)),
      isClosed: () => isClosed
    }

    const browserContext = {
      id: 'ctx-2',
      close: () => Promise.resolve(),
      newPage: () => Promise.resolve(page)
    }

    return Promise.resolve({
      process: () => ({ pid: ++pid }),
      connected: true,
      once: () => {},
      version: () => Promise.resolve('mock'),
      createBrowserContext: () => Promise.resolve(browserContext),
      close: () => Promise.resolve(),
      disconnect: () => Promise.resolve()
    })
  }

  driver.close = subprocess => Promise.resolve(subprocess.close && subprocess.close())

  t.teardown(() => {
    driver.spawn = originalSpawn
    driver.close = originalClose
    global.setTimeout = originalSetTimeout
    global.clearTimeout = originalClearTimeout
  })

  const browser = browserlessFactory({ timeout: 1000 })
  t.teardown(browser.close)

  const browserless = await browser.createContext({ retry: 0 })
  const evaluate = browserless.withPage(() => async () => 'ok', { timeout: 1000 })
  const result = await evaluate()

  t.is(result, 'ok')
  t.true(closePageTimers.size > 0)
  t.true(
    [...closePageTimers].every(timer => clearedClosePageTimers.has(timer)),
    `all cleanup timers should be cleared: created=${closePageTimers.size}, cleared=${clearedClosePageTimers.size}`
  )
})

test('withPage does not retry non-transient errors', async t => {
  const browserlessFactory = require('..')
  const { driver } = browserlessFactory

  const originalSpawn = driver.spawn
  const originalClose = driver.close
  let pid = 3000

  driver.spawn = () => {
    let isClosed = false

    const page = {
      _client: () => ({ id: () => 'page-id' }),
      close: () => Promise.resolve().then(() => (isClosed = true)),
      isClosed: () => isClosed
    }

    const browserContext = {
      id: 'ctx-3',
      close: () => Promise.resolve(),
      newPage: () => Promise.resolve(page)
    }

    return Promise.resolve({
      process: () => ({ pid: ++pid }),
      connected: true,
      once: () => {},
      version: () => Promise.resolve('mock'),
      createBrowserContext: () => Promise.resolve(browserContext),
      close: () => Promise.resolve(),
      disconnect: () => Promise.resolve()
    })
  }

  driver.close = subprocess => Promise.resolve(subprocess.close && subprocess.close())

  t.teardown(() => {
    driver.spawn = originalSpawn
    driver.close = originalClose
  })

  const browser = browserlessFactory({ timeout: 500 })
  t.teardown(browser.close)
  const browserless = await browser.createContext({ retry: 2 })

  let attempts = 0
  const evaluate = browserless.withPage(
    () => async () => {
      attempts += 1
      throw new Error('boom')
    },
    { timeout: 500 }
  )

  const error = await evaluate().catch(error => error)

  t.is(attempts, 1)
  t.is(error.message, 'boom')
})

test('withPage retries transient context disconnections', async t => {
  const browserlessFactory = require('..')
  const { contextDisconnected } = require('@browserless/errors')
  const { driver } = browserlessFactory

  const originalSpawn = driver.spawn
  const originalClose = driver.close
  let pid = 4000
  let createBrowserContextCalls = 0
  let contextCloseCalls = 0

  driver.spawn = () => {
    let isClosed = false

    const page = {
      _client: () => ({ id: () => 'page-id' }),
      close: () => Promise.resolve().then(() => (isClosed = true)),
      isClosed: () => isClosed
    }

    return Promise.resolve({
      process: () => ({ pid: ++pid }),
      connected: true,
      once: () => {},
      version: () => Promise.resolve('mock'),
      createBrowserContext: () => {
        createBrowserContextCalls += 1
        return Promise.resolve({
          id: `ctx-${pid}-${createBrowserContextCalls}`,
          close: () => {
            contextCloseCalls += 1
            return Promise.resolve()
          },
          newPage: () => Promise.resolve(page)
        })
      },
      close: () => Promise.resolve(),
      disconnect: () => Promise.resolve()
    })
  }

  driver.close = subprocess => Promise.resolve(subprocess.close && subprocess.close())

  t.teardown(() => {
    driver.spawn = originalSpawn
    driver.close = originalClose
  })

  const browser = browserlessFactory({ timeout: 3000 })
  t.teardown(browser.close)
  const browserless = await browser.createContext({ retry: 1 })

  let attempts = 0
  const evaluate = browserless.withPage(
    () => async () => {
      attempts += 1
      if (attempts === 1) throw contextDisconnected()
      return 'ok'
    },
    { timeout: 3000 }
  )

  const result = await evaluate()

  t.is(result, 'ok')
  t.is(attempts, 2)
  t.is(createBrowserContextCalls, 2)
  t.is(contextCloseCalls, 1)

  await browserless.destroyContext()
  t.is(contextCloseCalls, 2)
})

test('withPage retries a raw ConnectionClosedError', async t => {
  const browserlessFactory = require('..')
  const { driver } = browserlessFactory

  const originalSpawn = driver.spawn
  const originalClose = driver.close
  let pid = 5000
  let createBrowserContextCalls = 0
  let contextCloseCalls = 0

  driver.spawn = () => {
    let isClosed = false

    const page = {
      _client: () => ({ id: () => 'page-id' }),
      close: () => Promise.resolve().then(() => (isClosed = true)),
      isClosed: () => isClosed
    }

    return Promise.resolve({
      process: () => ({ pid: ++pid }),
      connected: true,
      once: () => {},
      version: () => Promise.resolve('mock'),
      createBrowserContext: () => {
        createBrowserContextCalls += 1
        return Promise.resolve({
          id: `ctx-${pid}-${createBrowserContextCalls}`,
          close: () => {
            contextCloseCalls += 1
            return Promise.resolve()
          },
          newPage: () => Promise.resolve(page)
        })
      },
      close: () => Promise.resolve(),
      disconnect: () => Promise.resolve()
    })
  }

  driver.close = subprocess => Promise.resolve(subprocess.close && subprocess.close())

  t.teardown(() => {
    driver.spawn = originalSpawn
    driver.close = originalClose
  })

  const browser = browserlessFactory({ timeout: 3000 })
  t.teardown(browser.close)
  const browserless = await browser.createContext({ retry: 1 })

  let attempts = 0
  const evaluate = browserless.withPage(
    () => async () => {
      attempts += 1
      if (attempts === 1) {
        const error = new Error('Connection closed.')
        error.name = 'ConnectionClosedError'
        throw error
      }
      return 'ok'
    },
    { timeout: 3000 }
  )

  const result = await evaluate()

  t.is(result, 'ok')
  t.is(attempts, 2)
  t.is(createBrowserContextCalls, 2)
  t.is(contextCloseCalls, 1)

  await browserless.destroyContext()
  t.is(contextCloseCalls, 2)
})

test('withPage retries transient protocol errors', async t => {
  const browserlessFactory = require('..')
  const { protocolError } = require('@browserless/errors')
  const { driver } = browserlessFactory

  const originalSpawn = driver.spawn
  const originalClose = driver.close
  let pid = 4050

  driver.spawn = () => {
    let isClosed = false

    const page = {
      _client: () => ({ id: () => 'page-id' }),
      close: () => Promise.resolve().then(() => (isClosed = true)),
      isClosed: () => isClosed
    }

    const browserContext = {
      id: `ctx-${pid}`,
      close: () => Promise.resolve(),
      newPage: () => Promise.resolve(page)
    }

    return Promise.resolve({
      process: () => ({ pid: ++pid }),
      connected: true,
      once: () => {},
      version: () => Promise.resolve('mock'),
      createBrowserContext: () => Promise.resolve(browserContext),
      close: () => Promise.resolve(),
      disconnect: () => Promise.resolve()
    })
  }

  driver.close = subprocess => Promise.resolve(subprocess.close && subprocess.close())

  t.teardown(() => {
    driver.spawn = originalSpawn
    driver.close = originalClose
  })

  const browser = browserlessFactory({ timeout: 3000 })
  t.teardown(browser.close)
  const browserless = await browser.createContext({ retry: 1 })

  let attempts = 0
  const evaluate = browserless.withPage(
    () => async () => {
      attempts += 1
      if (attempts === 1) throw protocolError({ message: 'Target closed' })
      return 'ok'
    },
    { timeout: 3000 }
  )

  const result = await evaluate()

  t.is(result, 'ok')
  t.is(attempts, 2)
})

test('withPage retries on "Session closed" error', async t => {
  const browserlessFactory = require('..')
  const { driver } = browserlessFactory

  const originalSpawn = driver.spawn
  const originalClose = driver.close
  let pid = 4100

  driver.spawn = () => {
    let isClosed = false

    const page = {
      _client: () => ({ id: () => 'page-id' }),
      close: () => Promise.resolve().then(() => (isClosed = true)),
      isClosed: () => isClosed
    }

    const browserContext = {
      id: `ctx-${pid}`,
      close: () => Promise.resolve(),
      newPage: () => Promise.resolve(page)
    }

    return Promise.resolve({
      process: () => ({ pid: ++pid }),
      connected: true,
      once: () => {},
      version: () => Promise.resolve('mock'),
      createBrowserContext: () => Promise.resolve(browserContext),
      close: () => Promise.resolve(),
      disconnect: () => Promise.resolve()
    })
  }

  driver.close = subprocess => Promise.resolve(subprocess.close && subprocess.close())

  t.teardown(() => {
    driver.spawn = originalSpawn
    driver.close = originalClose
  })

  const browser = browserlessFactory({ timeout: 3000 })
  t.teardown(browser.close)
  const browserless = await browser.createContext({ retry: 1 })

  let attempts = 0
  const evaluate = browserless.withPage(
    () => async () => {
      attempts += 1
      if (attempts === 1) throw new Error('Session closed. Most likely the page has been closed.')
      return 'recovered'
    },
    { timeout: 3000 }
  )

  const result = await evaluate()

  t.is(result, 'recovered')
  t.is(attempts, 2)
})

test('withPage retries on "Attempted to use detached Frame" error', async t => {
  const browserlessFactory = require('..')
  const { driver } = browserlessFactory

  const originalSpawn = driver.spawn
  const originalClose = driver.close
  let pid = 4200

  driver.spawn = () => {
    let isClosed = false

    const page = {
      _client: () => ({ id: () => 'page-id' }),
      close: () => Promise.resolve().then(() => (isClosed = true)),
      isClosed: () => isClosed
    }

    const browserContext = {
      id: `ctx-${pid}`,
      close: () => Promise.resolve(),
      newPage: () => Promise.resolve(page)
    }

    return Promise.resolve({
      process: () => ({ pid: ++pid }),
      connected: true,
      once: () => {},
      version: () => Promise.resolve('mock'),
      createBrowserContext: () => Promise.resolve(browserContext),
      close: () => Promise.resolve(),
      disconnect: () => Promise.resolve()
    })
  }

  driver.close = subprocess => Promise.resolve(subprocess.close && subprocess.close())

  t.teardown(() => {
    driver.spawn = originalSpawn
    driver.close = originalClose
  })

  const browser = browserlessFactory({ timeout: 3000 })
  t.teardown(browser.close)
  const browserless = await browser.createContext({ retry: 1 })

  let attempts = 0
  const evaluate = browserless.withPage(
    () => async () => {
      attempts += 1
      if (attempts === 1) {
        throw new Error("Attempted to use detached Frame 'BF1FB34FC20107D5D21C354065F61277'.")
      }
      return 'recovered'
    },
    { timeout: 3000 }
  )

  const result = await evaluate()

  t.is(result, 'recovered')
  t.is(attempts, 2)
})

test('withPage close does not respawn browser for metadata logging', async t => {
  const browserlessFactory = require('..')
  const { driver } = browserlessFactory

  const originalSpawn = driver.spawn
  const originalClose = driver.close
  let pid = 4500
  let spawnCount = 0

  driver.spawn = () => {
    spawnCount += 1
    let isConnected = true
    let isClosed = false

    const page = {
      _client: () => ({ id: () => 'page-id' }),
      close: () => Promise.resolve().then(() => (isClosed = true)),
      isClosed: () => isClosed
    }

    const browserContext = {
      id: `ctx-${pid}`,
      close: () => Promise.resolve(),
      newPage: () => {
        isConnected = false
        return Promise.resolve(page)
      }
    }

    return Promise.resolve({
      process: () => ({ pid: ++pid }),
      get connected () {
        return isConnected
      },
      once: () => {},
      version: () => Promise.resolve('mock'),
      createBrowserContext: () => Promise.resolve(browserContext),
      close: () => Promise.resolve(),
      disconnect: () => Promise.resolve()
    })
  }

  driver.close = subprocess => Promise.resolve(subprocess.close && subprocess.close())

  t.teardown(() => {
    driver.spawn = originalSpawn
    driver.close = originalClose
  })

  const browser = browserlessFactory({ timeout: 500 })
  t.teardown(browser.close)

  const browserless = await browser.createContext({ retry: 0 })
  const evaluate = browserless.withPage(() => async () => 'ok', { timeout: 500 })
  const result = await evaluate()

  t.is(result, 'ok')
  t.is(spawnCount, 1)
})

test('withPage create does not respawn browser for metadata logging', async t => {
  const browserlessFactory = require('..')
  const { driver } = browserlessFactory

  const originalSpawn = driver.spawn
  const originalClose = driver.close
  let pid = 5000
  let spawnCount = 0
  let isConnected = true

  driver.spawn = () => {
    spawnCount += 1
    let isClosed = false

    const page = {
      _client: () => ({ id: () => 'page-id' }),
      close: () => Promise.resolve().then(() => (isClosed = true)),
      isClosed: () => isClosed
    }

    const browserContext = {
      id: `ctx-${pid}`,
      close: () => Promise.resolve(),
      newPage: () => Promise.resolve(page)
    }

    return Promise.resolve({
      process: () => ({ pid: ++pid }),
      get connected () {
        return isConnected
      },
      once: () => {},
      version: () => Promise.resolve('mock'),
      createBrowserContext: () => Promise.resolve(browserContext),
      close: () => Promise.resolve(),
      disconnect: () => Promise.resolve()
    })
  }

  driver.close = subprocess => Promise.resolve(subprocess.close && subprocess.close())

  t.teardown(() => {
    driver.spawn = originalSpawn
    driver.close = originalClose
  })

  const browser = browserlessFactory({ timeout: 500 })
  t.teardown(browser.close)

  const browserless = await browser.createContext({ retry: 0 })
  await browserless.context()

  isConnected = false
  const evaluate = browserless.withPage(() => async () => 'ok', { timeout: 500 })
  const result = await evaluate()

  t.is(result, 'ok')
  t.is(spawnCount, 1)
})

test('lock is scoped per browserless instance', async t => {
  const browserlessFactory = require('..')
  const { driver } = browserlessFactory

  const originalSpawn = driver.spawn
  const originalClose = driver.close

  let pid = 1000

  driver.spawn = ({ instance } = {}) =>
    setTimeout(instance === 'slow' ? 500 : 0).then(() => ({
      pid: ++pid,
      close: () => Promise.resolve(),
      connected: true,
      once: () => {},
      version: () => Promise.resolve('mock')
    }))

  driver.close = subprocess => Promise.resolve(subprocess.close && subprocess.close())

  t.teardown(() => {
    driver.spawn = originalSpawn
    driver.close = originalClose
  })

  const slow = browserlessFactory({ instance: 'slow' })
  const fast = browserlessFactory({ instance: 'fast' })

  t.teardown(slow.close)
  t.teardown(fast.close)

  const slowBrowser = slow.browser()

  await setTimeout(50)

  const startedAt = Date.now()
  await fast.browser()
  const elapsed = Date.now() - startedAt

  await slowBrowser

  t.true(elapsed < 150, `fast instance was blocked for ${elapsed}ms`)
})
