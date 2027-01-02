'use strict'

const { setTimeout, setImmediate } = require('timers/promises')
const { mock } = require('node:test')
const { request } = require('http')
const $ = require('tinyspawn')
const path = require('path')
const v8 = require('v8')
const vm = require('vm')
const { default: test } = require('ava')

const { runServer, createBrowser, getBrowserContext, getBrowser } = require('@browserless/test')
const { withOfflineArgs } = require('@browserless/test/offline')
const { contextDisconnected, protocolError } = require('@browserless/errors')
const { detectBuild, parseGalliumVersion, readFlags, readCoreCount } = require('../src/report')
const { createFakeBrowser, installFakeDriver, fakePage } = require('./helpers/fake-browser')

const BACKOFF_GAP_MS = 200

test('detectBuild distinguishes testing builds from branded Chrome', t => {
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
  t.is(
    detectBuild('/root/.cache/chrome-headless-shell/linux-150/chrome-headless-shell'),
    'chrome-headless-shell'
  )
  t.is(detectBuild('/usr/lib/chromium/chromium'), 'Chromium')
  t.is(detectBuild('/opt/google/chrome/chrome'), null)
  t.is(detectBuild('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'), null)
  t.is(detectBuild('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'), null)
  t.is(detectBuild('/usr/bin/google-chrome-stable'), null)
})

test('cpuinfo parsing ignores malformed lines instead of throwing', t => {
  const malformed = ['flags', 'physical id', 'core id']
  t.is(readFlags(malformed), undefined)
  t.is(readCoreCount(malformed), undefined)
  t.is(readFlags(['flags\t: fpu sse2']).join(), 'fpu,sse2')
  t.is(readCoreCount(['physical id\t: 0', 'core id\t: 0', 'physical id\t: 0', 'core id\t: 1']), 2)
})

test('parseGalliumVersion reads the loaded Mesa version from the .so filename', t => {
  // Source-built Mesa side-loaded over the distro package: the version comes from
  // the actual driver, NOT dpkg (which would report the stale apt package).
  t.is(
    parseGalliumVersion(['libGLX_mesa.so.0', 'libgallium-26.1.3.so', 'libEGL_mesa.so.0']),
    '26.1.3'
  )
  t.is(parseGalliumVersion(['libgallium-25.0.so']), '25.0')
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
  t.is(typeof gpu.graphics.name, 'string')
  t.true(['hardware', 'software'].includes(gpu.type))
  t.is(typeof gpu.webgpu.supported, 'boolean')
  // never a silent SwiftShader / 2D fallback (~4x slower on the GPU-less fleet).
  t.false(/swiftshader/i.test(gpu.webgl.v1.unmaskedRenderer), gpu.webgl.v1.unmaskedRenderer)
  t.true(Array.isArray(gpu.webgl.v1.extensions))
  t.true(gpu.webgl.v1.capabilities.maxTextureSize > 0)
  // --use-angle=gl (Linux only) resolves to Mesa llvmpipe on the GPU-less Linux
  // target (CI under Xvfb); other hosts differ, so pin the software path on CI.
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

const abandonMidCall = async (t, abandon, { contextOpts, code = 'EPROTOCOL' } = {}) => {
  const browserlessFactory = require('..')(withOfflineArgs({ timeout: 30000 }))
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

const DESTROYED = 'EBRWSRCONTEXTCONNRESET, The browser context was destroyed.'
const CLOSED = 'EBRWSRCONTEXTCONNRESET, The browser was closed.'

const assertAbortedBy = (t, error, causeMessage) => {
  t.is(error.name, 'AbortError')
  t.is(error.message, undefined)
  t.is(error.originalError.message, '')
  t.deepEqual(Object.keys(error).sort(), ['message', 'name', 'originalError'])
  t.is(error.cause.message, causeMessage)
  const { value, ...causeDescriptor } = Object.getOwnPropertyDescriptor(error, 'cause')
  t.deepEqual(causeDescriptor, { writable: true, enumerable: false, configurable: true })
}

const rejectionWhileAbandoned = async (t, run) => {
  const browserlessFactory = createBrowser()
  t.teardown(browserlessFactory.close)
  const browserless = await browserlessFactory.createContext()
  await browserless.context()
  return t.throwsAsync(run({ browserless, browserlessFactory }))
}

for (const [name, abandon, causeMessage] of [
  ['destroyContext()', destroy, DESTROYED],
  ['close()', close, CLOSED]
]) {
  test(`${name} during an evaluation is the cause of the AbortError`, async t => {
    const error = await rejectionWhileAbandoned(t, context =>
      context.browserless.withPage(
        page => () => Promise.all([page.evaluate(() => new Promise(() => {})), abandon(context)])
      )()
    )
    assertAbortedBy(t, error, causeMessage)
  })

  test(`${name} before the function returns is the cause of the AbortError`, async t => {
    const error = await rejectionWhileAbandoned(t, context =>
      context.browserless.withPage(() => () => abandon(context))()
    )
    assertAbortedBy(t, error, causeMessage)
  })

  test(`${name} before the call is the cause of the AbortError`, async t => {
    const error = await rejectionWhileAbandoned(t, async context => {
      await abandon(context)
      return context.browserless.withPage(() => async () => 'ok')()
    })
    assertAbortedBy(t, error, causeMessage)
  })
}

test('a context destroyed while a PDF renders is the cause of the AbortError', async t => {
  const error = await rejectionWhileAbandoned(t, async ({ browserless }) => {
    const url = await runServer(t, () => browserless.destroyContext())
    return browserless.pdf(url)
  })
  assertAbortedBy(t, error, DESTROYED)
})

test('the AbortError keeps the protocol error of the attempt as its cause', async t => {
  const failure = protocolError({ message: 'Printing failed' })
  const error = await rejectionWhileAbandoned(t, ({ browserless }) =>
    browserless.withPage(() => async () => {
      await browserless.destroyContext()
      throw failure
    })()
  )
  assertAbortedBy(t, error, 'EPROTOCOL, Printing failed')
  t.is(error.cause, failure)
})

test('an error with a read-only stack is still the cause of the AbortError', async t => {
  const failure = Object.defineProperty(protocolError({ message: 'Printing failed' }), 'stack', {
    value: 'read-only'
  })
  const error = await rejectionWhileAbandoned(t, ({ browserless }) =>
    browserless.withPage(() => async () => {
      await browserless.destroyContext()
      throw failure
    })()
  )
  assertAbortedBy(t, error, 'EPROTOCOL, Printing failed')
  t.is(error.cause, failure)
})

test('an attempt that failed before destroyContext keeps its own error as the cause', async t => {
  const failure = contextDisconnected()
  const error = await rejectionWhileAbandoned(t, ({ browserless }) =>
    browserless.withPage(page => async () => {
      const closePage = page.close.bind(page)
      page.close = async () => {
        await browserless.destroyContext()
        return closePage()
      }
      throw failure
    })()
  )
  assertAbortedBy(t, error, 'EBRWSRCONTEXTCONNRESET, The browser context is not connected.')
  t.is(error.cause, failure)
})

test('a context lost before the function returns stays the cause of the destroy reason', async t => {
  const failure = contextDisconnected({ message: 'The target crashed.' })
  const error = await rejectionWhileAbandoned(t, ({ browserless }) =>
    browserless.withPage(() => async () => {
      await browserless.destroyContext()
      throw failure
    })()
  )
  assertAbortedBy(t, error, DESTROYED)
  t.is(error.cause.cause, failure)
})

test('close() during the page cleanup does not change the destroy cause', async t => {
  const failure = contextDisconnected()
  const error = await rejectionWhileAbandoned(t, ({ browserless, browserlessFactory }) =>
    browserless.withPage(page => async () => {
      const closePage = page.close.bind(page)
      page.close = async () => {
        await browserlessFactory.close()
        return closePage()
      }
      browserless.destroyContext()
      throw failure
    })()
  )
  assertAbortedBy(t, error, DESTROYED)
  t.is(error.cause.cause, failure)
})

const collectGarbage = async isPending => {
  v8.setFlagsFromString('--expose-gc')
  const gc = vm.runInNewContext('gc')
  for (let attempt = 0; attempt < 20 && isPending(); attempt++) {
    await setImmediate()
    gc()
  }
}

test('holding the AbortError does not keep the destroyed context alive', async t => {
  let contextRef
  const error = await rejectionWhileAbandoned(t, ({ browserless }) =>
    browserless.withPage(page => () => {
      contextRef = new WeakRef(page.browserContext())
      return Promise.all([page.evaluate(() => new Promise(() => {})), browserless.destroyContext()])
    })()
  )
  await collectGarbage(() => contextRef.deref())
  t.is(contextRef.deref(), undefined)
  t.truthy(error.cause)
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
  const browserlessFactory = require('..')(withOfflineArgs({ timeout: 30000 }))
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
  const browser = require('..')(withOfflineArgs())
  await browser.close()
  t.true(browser.isClosed())
})

test("don't respawn after close", async t => {
  const script = path.join(__dirname, 'fixtures/screenshot-example.js')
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

test('a call that finishes after the browser closes rejects', async t => {
  const { browser } = createFakeBrowser(t, { timeout: 200 })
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
  const { browser } = createFakeBrowser(t, { timeout: 200 })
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
  const { browser, state } = createFakeBrowser(t, {
    timeout: 200,
    createBrowserContext: ({ attempt, newContext }) =>
      attempt === 1 ? new Promise(() => {}) : Promise.resolve(newContext())
  })

  t.is(await evaluateOk(browser), 'ok')
  t.is(state.spawned, 2)
  t.true(state.closeCalls.some(opts => opts && opts.force === true))
})

test('a zero `timeout` still times out an unanswered createBrowserContext', async t => {
  const { browser, state } = createFakeBrowser(t, {
    timeout: 0,
    createBrowserContext: () => new Promise(() => {})
  })
  const error = await evaluateOk(browser).catch(err => err)

  t.is(error.name, 'TimeoutError')
  t.is(error.message, 'Promise timed out after 0 milliseconds')
  t.is(state.spawned, 2)
})

test('a zero `timeout` still rejects a stuck evaluation with EBRWSRTIMEOUT', async t => {
  const { browser } = createFakeBrowser(t, { timeout: 0 })
  const browserless = await browser.createContext({ retry: 0 })
  const evaluate = browserless.withPage(() => () => new Promise(() => {}))
  const error = await evaluate().catch(err => err)

  t.is(error.code, 'EBRWSRTIMEOUT')
})

test('a zero context `timeout` rejects a stuck evaluation instead of using the global one', async t => {
  const { browser } = createFakeBrowser(t, { timeout: 30000 })
  const browserless = await browser.createContext({ retry: 0, timeout: 0 })
  const evaluate = browserless.withPage(() => () => new Promise(() => {}))
  const error = await evaluate().catch(err => err)

  t.is(error.code, 'EBRWSRTIMEOUT')
  t.is(error.message, 'EBRWSRTIMEOUT, Promise timed out after 0 milliseconds')
})

test('a zero evaluate `timeout` rejects a stuck evaluation instead of using the context one', async t => {
  const { browser } = createFakeBrowser(t, { timeout: 30000 })
  const browserless = await browser.createContext({ retry: 0, timeout: 30000 })
  const evaluate = browserless.withPage(() => () => new Promise(() => {}), { timeout: 0 })
  const error = await evaluate().catch(err => err)

  t.is(error.code, 'EBRWSRTIMEOUT')
  t.is(error.message, 'EBRWSRTIMEOUT, Promise timed out after 0 milliseconds')
})

for (const [label, timeout] of [
  ['an infinite', Infinity],
  ['a past-the-timer-range', 2 ** 31]
]) {
  test(`${label} context \`timeout\` leaves the page open while the evaluation runs`, async t => {
    const { browser } = createFakeBrowser(t, { timeout: 30000 })
    const browserless = await browser.createContext({ retry: 0, timeout })
    const isClosed = await browserless.withPage(page => async () => {
      await setTimeout(50)
      return page.isClosed()
    })()

    t.false(isClosed)
  })
}

test('a finite context `timeout` closes a page the evaluation still holds', async t => {
  const { browser } = createFakeBrowser(t, { timeout: 30000 })
  const browserless = await browser.createContext({ retry: 0, timeout: 20 })
  let heldPage
  const error = await browserless
    .withPage(page => async () => {
      heldPage = page
      await setTimeout(100)
    })()
    .catch(err => err)

  await setTimeout(50)

  t.is(error.code, 'EBRWSRTIMEOUT')
  t.true(heldPage.isClosed())
})

test('respawn when createBrowserContext hits the protocol timeout', async t => {
  const protocolTimeout = new Error(
    "Protocol error (Target.createBrowserContext): Target.createBrowserContext timed out. Increase the 'protocolTimeout' setting in launch/connect calls for a higher timeout if needed."
  )
  protocolTimeout.name = 'ProtocolError'

  const { browser, state } = createFakeBrowser(t, {
    timeout: 200,
    createBrowserContext: ({ attempt, newContext }) =>
      attempt === 1 ? Promise.reject(protocolTimeout) : Promise.resolve(newContext())
  })

  t.is(await evaluateOk(browser), 'ok')
  t.is(state.spawned, 2)
})

test('a failed createBrowserContext does not respawn', async t => {
  const { browser, state } = createFakeBrowser(t, {
    timeout: 200,
    createBrowserContext: () => Promise.reject(new Error('proxy rejected'))
  })
  const error = await evaluateOk(browser).catch(err => err)

  t.is(error.message, 'proxy rejected')
  t.is(state.spawned, 1)
})

test('a context created after the timeout is closed', async t => {
  const LATE_MS = 400
  const { browser, state } = createFakeBrowser(t, {
    timeout: 200,
    createBrowserContext: ({ newContext }) => setTimeout(LATE_MS, newContext())
  })
  const error = await evaluateOk(browser).catch(err => err)
  await setTimeout(LATE_MS)

  t.is(error.name, 'TimeoutError')
  t.is(state.spawned, 2)
  t.is(state.contextsClosed, 2)
})

test('respawn under `Protocol error (Target.createTarget): Target closed`', async t => {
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
  const { browser } = createFakeBrowser(t, {
    timeout: 30,
    newPage: browser => {
      const page = fakePage(browser)
      let clientCalls = 0
      page._client = () => {
        clientCalls += 1
        if (clientCalls === 1) return { id: () => 'page-id' }
        throw new Error('client disposed')
      }
      return page
    }
  })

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

test('withPage leaves no page-close timer behind after success', async t => {
  const TIMEOUT_MS = 1000
  let closeCalls = 0
  const { browser } = createFakeBrowser(t, {
    timeout: TIMEOUT_MS,
    newPage: browser => ({
      ...fakePage(browser),
      close: async () => {
        closeCalls += 1
      },
      isClosed: () => false
    })
  })

  const browserless = await browser.createContext({ retry: 0 })
  mock.timers.enable({ apis: ['setTimeout'] })
  t.teardown(() => mock.timers.reset())
  const result = await browserless.withPage(() => async () => 'ok', { timeout: TIMEOUT_MS })()
  mock.timers.tick(TIMEOUT_MS * 2)

  t.is(result, 'ok')
  t.is(closeCalls, 1)
})

test('withPage does not retry non-transient errors', async t => {
  const { browser } = createFakeBrowser(t, { timeout: 500 })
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

const TRANSIENT_FAILURES = [
  ['withPage retries transient context disconnections', () => contextDisconnected()],
  [
    'withPage retries a raw ConnectionClosedError',
    () => Object.assign(new Error('Connection closed.'), { name: 'ConnectionClosedError' })
  ],
  ['withPage retries transient protocol errors', () => protocolError({ message: 'Target closed' })],
  [
    'withPage retries on "Session closed" error',
    () => new Error('Session closed. Most likely the page has been closed.')
  ],
  [
    'withPage retries on "Attempted to use detached Frame" error',
    () => new Error("Attempted to use detached Frame 'BF1FB34FC20107D5D21C354065F61277'.")
  ]
]

for (const [title, createFailure] of TRANSIENT_FAILURES) {
  test(title, async t => {
    const { browser, state } = createFakeBrowser(t)
    const browserless = await browser.createContext({ retry: 1 })

    let attempts = 0
    const evaluate = browserless.withPage(
      () => async () => {
        attempts += 1
        if (attempts === 1) throw createFailure()
        return 'ok'
      },
      { timeout: 3000 }
    )

    t.is(await evaluate(), 'ok')
    t.is(attempts, 2)
    t.is(state.contextsOpened, 2)
    t.is(state.contextsClosed, 1)

    await browserless.destroyContext()
    t.is(state.contextsClosed, 2)
  })
}

const failOnce = () => {
  let attempts = 0
  const call = () => async () => {
    if (attempts++ === 0) throw contextDisconnected()
    return 'retried'
  }
  return { call, attempts: () => attempts }
}

test('a page lost in one call does not close the context another call is using', async t => {
  const { browser, state } = createFakeBrowser(t)
  const browserless = await browser.createContext({ retry: 1 })
  let finishSibling
  const siblingRunning = new Promise(resolve => {
    finishSibling = resolve
  })
  let siblingStarted
  const started = new Promise(resolve => {
    siblingStarted = resolve
  })

  const sibling = browserless.withPage(page => async () => {
    siblingStarted()
    await siblingRunning
    return page.isClosed()
  })()
  await started

  t.is(await browserless.withPage(failOnce().call)(), 'retried')
  const closedWhileSiblingRan = state.contextsClosed
  finishSibling()

  t.false(await sibling)
  t.is(closedWhileSiblingRan, 0)
  t.is(state.contextsClosed, 1)
})

const deferred = () => {
  let resolve
  const promise = new Promise(_resolve => {
    resolve = _resolve
  })
  return { promise, resolve }
}

test('a call that loses its page after another call replaced the context keeps the replacement', async t => {
  const { browser, state } = createFakeBrowser(t)
  const browserless = await browser.createContext({ retry: 1 })
  const lateStarted = deferred()
  const retryStarted = deferred()
  const retryMayFinish = deferred()
  let earlyAttempts = 0
  let lateAttempts = 0

  const late = browserless.withPage(() => async () => {
    if (lateAttempts++ > 0) return 'retried'
    lateStarted.resolve()
    await retryStarted.promise
    throw contextDisconnected()
  })()
  await lateStarted.promise

  const early = browserless.withPage(() => async () => {
    if (earlyAttempts++ === 0) throw contextDisconnected()
    retryStarted.resolve()
    await retryMayFinish.promise
    return 'retried'
  })()

  const lateOutcome = await late
  retryMayFinish.resolve()

  t.deepEqual([await early, lateOutcome], ['retried', 'retried'])
  t.is(state.contextsOpened, 2)
})

test('a replacement context that fails to open leaves the handle usable', async t => {
  let allocations = 0
  const { browser } = createFakeBrowser(t, {
    createBrowserContext: ({ newContext }) =>
      ++allocations === 2
        ? Promise.reject(new Error('allocation failed'))
        : Promise.resolve(newContext())
  })
  const browserless = await browser.createContext({ retry: 1 })

  const error = await t.throwsAsync(browserless.withPage(failOnce().call)())
  t.is(error.message, 'allocation failed')
  t.is(await browserless.withPage(() => async () => 'ok')(), 'ok')
})

test('a context that fails to open is opened again by the next call', async t => {
  let allocations = 0
  const { browser } = createFakeBrowser(t, {
    createBrowserContext: ({ newContext }) =>
      ++allocations === 1
        ? Promise.reject(new Error('allocation failed'))
        : Promise.resolve(newContext())
  })
  const browserless = await browser.createContext({ retry: 0 })

  const error = await t.throwsAsync(browserless.withPage(() => async () => 'ok')())
  t.is(error.message, 'allocation failed')
  t.is(await browserless.withPage(() => async () => 'ok')(), 'ok')
})

const runFailingCall = browserless => browserless.withPage(failOnce().call)()

test('a page from page() keeps its context open until it closes', async t => {
  const { browser, state } = createFakeBrowser(t)
  const browserless = await browser.createContext({ retry: 1 })
  const page = await browserless.page()

  await runFailingCall(browserless)
  const closedWhilePageOpen = state.contextsClosed
  await page.close()
  await setImmediate()

  t.is(closedWhilePageOpen, 0)
  t.is(state.contextsClosed, 1)
})

test('a page() that fails to open does not keep its context', async t => {
  let pages = 0
  const { browser, state } = createFakeBrowser(t, {
    newPage: browser => {
      if (pages++ === 0) throw new Error('no page')
      return fakePage(browser)
    }
  })
  const browserless = await browser.createContext({ retry: 1 })

  await t.throwsAsync(browserless.page(), { message: 'no page' })
  await runFailingCall(browserless)

  t.is(state.contextsClosed, 1)
})

test('pages loading at once each get a window of their own size', async t => {
  const browserless = await getBrowserContext(t)
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end('<h1>ok</h1>')
  })
  const viewports = [
    { width: 800, height: 600 },
    { width: 1280, height: 800 },
    { width: 1600, height: 900 }
  ]
  const allLoaded = Promise.withResolvers()
  let loaded = 0

  const readWindow = browserless.withPage((page, goto) => async viewport => {
    await goto(page, { url, viewport, waitUntil: 'load', adblock: false })
    if (++loaded === viewports.length) allLoaded.resolve()
    await allLoaded.promise
    await page.waitForFunction(
      width => window.outerWidth === width,
      { timeout: 5000 },
      viewport.width
    )
    return page.evaluate(() => ({
      visibility: document.visibilityState,
      width: window.outerWidth,
      holdsThePage: window.outerHeight >= window.innerHeight
    }))
  })

  const windows = await Promise.all(viewports.map(viewport => readWindow(viewport)))
  t.deepEqual(
    windows,
    viewports.map(({ width }) => ({ visibility: 'visible', width, holdsThePage: true }))
  )
})

test('every page opens through the newPage of its context', async t => {
  const browserless = await getBrowserContext(t)
  const context = await browserless.context()
  const newPage = context.newPage.bind(context)
  const opened = []
  const requested = []
  context.newPage = async (...args) => {
    const page = await newPage(...args)
    opened.push(page)
    requested.push(...args)
    return page
  }

  const held = await browserless.page()
  const evaluated = await browserless.withPage(page => async () => page)()

  t.is(opened.length, 2)
  t.is(opened[0], held)
  t.is(opened[1], evaluated)
  t.deepEqual(requested, [{ type: 'window' }, { type: 'window' }])
})

test('a call that times out while it waits for its turn opens no page', async t => {
  const secondOpening = Promise.withResolvers()
  let calls = 0
  const { browser } = createFakeBrowser(t, {
    newPage: () => {
      if (++calls === 2) secondOpening.resolve()
      return new Promise(() => {})
    }
  })
  const browserless = await browser.createContext()
  browserless.page().catch(() => {})
  browserless.page().catch(() => {})

  await t.throwsAsync(browserless.withPage(() => async () => {}, { timeout: 1500 })(), {
    code: 'EBRWSRTIMEOUT'
  })
  await secondOpening.promise
  await setTimeout(1100)

  t.is(calls, 2)
})

const createLoggingBrowser = async (t, { failingCall } = {}) => {
  const events = []
  let calls = 0
  const { browser } = createFakeBrowser(t, {
    newPage: async browser => {
      const call = ++calls
      events.push(`opening ${call}`)
      await setImmediate()
      events.push(`settled ${call}`)
      if (call === failingCall) throw new Error('no page')
      return fakePage(browser)
    }
  })
  return { events, browserless: await browser.createContext() }
}

test('a context with no page opens them one at a time until one holds', async t => {
  const { events, browserless } = await createLoggingBrowser(t, { failingCall: 1 })

  const results = await Promise.allSettled([1, 2, 3, 4].map(() => browserless.page()))

  t.deepEqual(events, [
    'opening 1',
    'settled 1',
    'opening 2',
    'settled 2',
    'opening 3',
    'opening 4',
    'settled 3',
    'settled 4'
  ])
  t.deepEqual(
    results.map(({ status }) => status),
    ['rejected', 'fulfilled', 'fulfilled', 'fulfilled']
  )
})

test('pages of a context that has one open at once', async t => {
  const { events, browserless } = await createLoggingBrowser(t)
  await browserless.page()
  events.length = 0

  await Promise.all([browserless.page(), browserless.page()])

  t.deepEqual(events, ['opening 2', 'opening 3', 'settled 2', 'settled 3'])
})

test('pages opened next to a held one each get a window of their own', async t => {
  const browserless = await getBrowserContext(t)
  const windowId = async page => {
    const session = await page.createCDPSession()
    const { windowId } = await session.send('Browser.getWindowForTarget')
    return windowId
  }
  const held = await browserless.page()

  const pages = [held, ...(await Promise.all([1, 2, 3].map(() => browserless.page())))]
  const windowIds = await Promise.all(pages.map(windowId))
  await Promise.all(pages.map(page => page.close()))

  t.is(new Set(windowIds).size, pages.length)
})

test('a page still opening in one context does not hold back another', async t => {
  const stuck = Promise.withResolvers()
  let calls = 0
  const { browser } = createFakeBrowser(t, {
    newPage: browser => {
      if (++calls > 1) return fakePage(browser)
      stuck.resolve()
      return new Promise(() => {})
    }
  })
  const [first, second] = [await browser.createContext(), await browser.createContext()]
  await Promise.all([first.context(), second.context()])

  first.page().catch(() => {})
  await stuck.promise
  second.page().catch(() => {})
  await setImmediate()

  t.is(calls, 2)
})

test('a page() still waiting for its turn when the context is destroyed opens no page', async t => {
  const started = Promise.withResolvers()
  let calls = 0
  const { browser } = createFakeBrowser(t, {
    newPage: () => {
      calls++
      started.resolve()
      return new Promise(() => {})
    }
  })
  const browserless = await browser.createContext()
  browserless.page().catch(() => {})
  const waiting = browserless.page()
  await started.promise

  await browserless.destroyContext()

  await t.throwsAsync(waiting, { code: 'EBRWSRCONTEXTCONNRESET' })
  t.is(calls, 1)
})

test('a page() whose context is destroyed while it is created opens no page', async t => {
  const created = Promise.withResolvers()
  let calls = 0
  const { browser } = createFakeBrowser(t, {
    createBrowserContext: async ({ newContext }) => {
      await created.promise
      return newContext()
    },
    newPage: browser => {
      calls++
      return fakePage(browser)
    }
  })
  const browserless = await browser.createContext()
  const opening = browserless.page()

  const destroying = browserless.destroyContext()
  created.resolve()

  await t.throwsAsync(opening, { code: 'EBRWSRCONTEXTCONNRESET' })
  await destroying
  t.is(calls, 0)
})

test('page() rejects once the context is destroyed', async t => {
  const { browser, state } = createFakeBrowser(t)
  const browserless = await browser.createContext()
  await browserless.destroyContext()

  await t.throwsAsync(browserless.page(), { code: 'EBRWSRCONTEXTCONNRESET' })
  t.is(state.contextsOpened, 1)
})

const keepOnePage = async (browserless, { timeout, closeIt = false } = {}) => {
  let retained
  await browserless.withPage(
    page => async () => {
      retained = page
      if (closeIt) await page.close()
    },
    { keepPage: true, timeout }
  )()
  return retained
}

test('a kept page keeps its context open until it closes', async t => {
  const { browser, state } = createFakeBrowser(t)
  const browserless = await browser.createContext({ retry: 1 })
  const page = await keepOnePage(browserless)

  await runFailingCall(browserless)
  const closedWhilePageKept = state.contextsClosed
  await page.close()
  await setImmediate()

  t.is(closedWhilePageKept, 0)
  t.is(state.contextsClosed, 1)
})

test('a kept page the function already closed does not keep its context', async t => {
  const { browser, state } = createFakeBrowser(t)
  const browserless = await browser.createContext({ retry: 1 })
  await keepOnePage(browserless, { closeIt: true })

  await runFailingCall(browserless)

  t.is(state.contextsClosed, 1)
})

test('a call that never settles releases its context when it times out', async t => {
  const { browser, state } = createFakeBrowser(t)
  const browserless = await browser.createContext({ retry: 1 })
  const started = deferred()
  const hung = browserless.withPage(
    () => async () => {
      started.resolve()
      await new Promise(() => {})
    },
    { timeout: 2500 }
  )()
  await started.promise

  await runFailingCall(browserless)
  const closedWhileRunning = state.contextsClosed
  await t.throwsAsync(hung, { code: 'EBRWSRTIMEOUT' })
  await setTimeout(50)

  t.is(closedWhileRunning, 0)
  t.is(state.contextsClosed, 1)
})

test('a call that settles after its timeout releases its context only once', async t => {
  const { browser, state } = createFakeBrowser(t)
  const browserless = await browser.createContext({ retry: 1 })
  const siblingStarted = deferred()
  const siblingMayFinish = deferred()
  const lateMayFinish = deferred()
  const sibling = browserless.withPage(() => async () => {
    siblingStarted.resolve()
    await siblingMayFinish.promise
  })()
  await siblingStarted.promise
  await t.throwsAsync(browserless.withPage(() => () => lateMayFinish.promise, { timeout: 100 })(), {
    code: 'EBRWSRTIMEOUT'
  })
  await setTimeout(50)
  lateMayFinish.resolve()
  await setImmediate()

  await runFailingCall(browserless)
  const closedWhileSiblingRan = state.contextsClosed
  siblingMayFinish.resolve()
  await sibling

  t.is(closedWhileSiblingRan, 0)
})

test('a call that times out while its page opens releases its context and never runs', async t => {
  const firstPage = deferred()
  let pages = 0
  let latePage
  const { browser, state } = createFakeBrowser(t, {
    newPage: browser => {
      if (pages++ > 0) return fakePage(browser)
      latePage = fakePage(browser)
      return firstPage.promise.then(() => latePage)
    }
  })
  const browserless = await browser.createContext({ retry: 1 })
  let ran = false
  const stuck = browserless.withPage(
    () => async () => {
      ran = true
    },
    { timeout: 2500 }
  )()

  await runFailingCall(browserless)
  const closedWhileOpening = state.contextsClosed
  await t.throwsAsync(stuck, { code: 'EBRWSRTIMEOUT' })
  const closedAfterTimeout = state.contextsClosed
  firstPage.resolve()
  await setImmediate()

  t.deepEqual([closedWhileOpening, closedAfterTimeout], [0, 1])
  t.false(ran)
  t.true(latePage.isClosed())
})

test('a call that times out between attempts does not start another', async t => {
  const { browser, state } = createFakeBrowser(t)
  const browserless = await browser.createContext({ retry: 1 })
  const lost = failOnce()

  await t.throwsAsync(browserless.withPage(lost.call, { timeout: 100 })(), {
    code: 'EBRWSRTIMEOUT'
  })
  await setTimeout(2500)

  t.is(lost.attempts(), 1)
  t.is(state.contextsOpened, 1)
})

const createUnlaunchableBrowser = t => {
  let launches = 0
  const { browser } = createFakeBrowser(t, {
    spawnDelay: () => {
      launches++
      throw new Error('launch failed')
    }
  })
  return { browser, launches: () => launches }
}

test('destroyContext resolves when the browser never launched', async t => {
  const { browser } = createUnlaunchableBrowser(t)
  const browserless = await browser.createContext()

  await t.notThrowsAsync(browserless.destroyContext())
})

test('destroyContext does not relaunch for a context that never opened', async t => {
  const { browser, launches } = createUnlaunchableBrowser(t)
  const browserless = await browser.createContext()
  await t.throwsAsync(browserless.context(), { message: 'launch failed' })
  const launchesBefore = launches()

  await browserless.destroyContext()

  t.is(launches(), launchesBefore)
})

test('destroyContext does not relaunch a disconnected browser', async t => {
  const { browser, state } = createFakeBrowser(t)
  const browserless = await browser.createContext()
  await browserless.context()
  state.connected = false

  await browserless.destroyContext()

  t.is(state.spawned, 1)
})

test('destroyContext does not wait for a relaunch no context needs', async t => {
  let isLaunchSlow = false
  const { browser } = createFakeBrowser(t, {
    spawnDelay: () => {
      if (!isLaunchSlow) throw new Error('launch failed')
      return 2000
    }
  })
  const browserless = await browser.createContext()
  await t.throwsAsync(browserless.context(), { message: 'launch failed' })
  isLaunchSlow = true
  const relaunch = browser.browser()
  await setImmediate()

  const outcome = await Promise.race([
    browserless.destroyContext().then(() => 'destroyed'),
    setTimeout(500, 'waiting')
  ])
  await relaunch

  t.is(outcome, 'destroyed')
})

test('a handle rejects page() and context() once the browser is closed', async t => {
  const { browser, state } = createFakeBrowser(t)
  const browserless = await browser.createContext()
  await browserless.context()
  await browser.close()

  await t.throwsAsync(browserless.context(), { code: 'EBRWSRCONTEXTCONNRESET' })
  await t.throwsAsync(browserless.page(), { code: 'EBRWSRCONTEXTCONNRESET' })
  t.is(state.contextsOpened, 1)
})

test('a closed browser opens no context', async t => {
  const { browser, state } = createFakeBrowser(t)
  await browser.close()
  const browserless = await browser.createContext({
    proxyServer: 'http://user:secret@127.0.0.1:8080'
  })

  await t.throwsAsync(browserless.context(), { code: 'EBRWSRCONTEXTCONNRESET' })
  await setTimeout(50)
  t.is(state.contextsOpened, 0)
})

test('a second destroyContext waits for the first', async t => {
  const closing = deferred()
  const { browser } = createFakeBrowser(t, {
    createBrowserContext: ({ newContext }) =>
      Promise.resolve({ ...newContext(), close: () => closing.promise })
  })
  const browserless = await browser.createContext()

  const first = browserless.destroyContext()
  let isSecondDone = false
  const second = browserless.destroyContext().then(() => {
    isSecondDone = true
  })
  await setTimeout(50)
  const doneWhileClosing = isSecondDone
  closing.resolve()
  await Promise.all([first, second])

  t.false(doneWhileClosing)
})

test('destroyContext waits for a retired context that is still closing', async t => {
  const closing = deferred()
  const closeStarted = deferred()
  let contexts = 0
  let closeCalls = 0
  const { browser } = createFakeBrowser(t, {
    createBrowserContext: ({ newContext }) => {
      const context = newContext()
      if (contexts++ === 0) {
        context.close = () => {
          closeCalls++
          closeStarted.resolve()
          return closing.promise
        }
      }
      return Promise.resolve(context)
    }
  })
  const browserless = await browser.createContext({ retry: 1 })
  const failing = runFailingCall(browserless)
  await closeStarted.promise

  let isDestroyed = false
  const destroying = browserless.destroyContext().then(() => {
    isDestroyed = true
  })
  await setTimeout(50)
  const destroyedWhileClosing = isDestroyed
  closing.resolve()
  await destroying
  await t.throwsAsync(failing)

  t.false(destroyedWhileClosing)
  t.is(closeCalls, 1)
})

test('destroyContext resolves when the context is already destroyed', async t => {
  const { browser, state } = createFakeBrowser(t)
  const browserless = await browser.createContext()

  await browserless.destroyContext()
  await browserless.destroyContext()

  t.is(state.contextsClosed, 1)
})

test('closing a page after the browser disconnected does not respawn the browser', async t => {
  const { browser, state } = createFakeBrowser(t, {
    timeout: 500,
    newPage: (browser, state) => {
      state.connected = false
      return fakePage(browser)
    }
  })
  const browserless = await browser.createContext({ retry: 0 })

  t.is(await browserless.withPage(() => async () => 'ok', { timeout: 500 })(), 'ok')
  t.is(state.spawned, 1)
})

test('creating a page after the browser disconnected does not respawn the browser', async t => {
  const { browser, state } = createFakeBrowser(t, { timeout: 500 })
  const browserless = await browser.createContext({ retry: 0 })
  await browserless.context()
  state.connected = false

  t.is(await browserless.withPage(() => async () => 'ok', { timeout: 500 })(), 'ok')
  t.is(state.spawned, 1)
})

test('lock is scoped per browserless instance', async t => {
  const SLOW_SPAWN_MS = 500
  const { launch } = installFakeDriver(t, {
    spawnDelay: ({ instance }) => (instance === 'slow' ? SLOW_SPAWN_MS : 0)
  })

  const slow = launch({ instance: 'slow' })
  const fast = launch({ instance: 'fast' })

  const slowBrowser = slow.browser()
  await setTimeout(50)
  const startedAt = Date.now()
  await fast.browser()
  const elapsed = Date.now() - startedAt
  await slowBrowser

  t.true(elapsed < 150, `fast instance was blocked for ${elapsed}ms`)
})
