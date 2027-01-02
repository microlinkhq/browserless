'use strict'

const { contextDisconnected } = require('@browserless/errors')
const { getBrowser, runServer } = require('@browserless/test')
const path = require('path')
const { default: test } = require('ava')
const { setTimeout: delay } = require('timers/promises')

const browserlessFunction = require('..')()

const browserless = getBrowser()

const fileUrl = `file://${path.join(__dirname, './fixtures/example.html')}`

const TITLE_FN = '({ page }) => page.title()'

const spyContext = context => {
  let destroyed = 0
  return {
    calls: () => destroyed,
    context: {
      ...context,
      destroyContext: (...args) => {
        destroyed++
        return context.destroyContext(...args)
      }
    }
  }
}

const WINDOWS_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36'

test('by default the context it created is destroyed', async t => {
  const real = await browserless.createContext()
  const spy = spyContext(real)

  const result = await browserlessFunction(TITLE_FN, {
    getBrowserless: () => ({ createContext: async () => spy.context }),
    timeout: 120000
  })(fileUrl)

  t.true(result.isFulfilled)
  t.is(spy.calls(), 1)
})

test('getPage runs on the handed-over page without navigating or closing it', async t => {
  const context = await browserless.createContext()
  t.teardown(() => context.destroyContext())

  const page = await context.page('handover')
  await page.goto(fileUrl)
  // A marker only this page carries: a fresh navigation of the same fixture
  // would return the file's own title, so the assertion cannot pass by accident.
  await page.evaluate(() => {
    document.title = 'HANDOVER-MARKER'
  })

  const result = await browserlessFunction(TITLE_FN, {
    getPage: async () => ({ page }),
    timeout: 120000
  })(fileUrl)

  t.true(result.isFulfilled)
  t.is(result.value, 'HANDOVER-MARKER')
  t.false(page.isClosed())
})

test('getPage uses the supplied page when another page is open', async t => {
  const context = await browserless.createContext()
  t.teardown(() => context.destroyContext())

  const marked = await context.page('marked')
  await marked.goto(fileUrl)
  await marked.evaluate(() => {
    document.title = 'HANDOVER-MARKER'
  })

  const other = await context.page('other')
  await other.goto(fileUrl)
  await other.evaluate(() => {
    document.title = 'OTHER-PAGE'
  })

  const result = await browserlessFunction(TITLE_FN, {
    getPage: async () => ({ page: marked }),
    timeout: 120000
  })(fileUrl)

  t.true(result.isFulfilled)
  t.is(result.value, 'HANDOVER-MARKER')
  t.false(marked.isClosed())
  t.false(other.isClosed())
})

test('getPage throws when the supplied page cannot be identified', async t => {
  const context = await browserless.createContext()
  t.teardown(() => context.destroyContext())

  const marked = await context.page('marked')
  await marked.goto(fileUrl)
  await marked.evaluate(() => {
    document.title = 'HANDOVER-MARKER'
  })

  const other = await context.page('other')
  await other.goto(fileUrl)
  await other.evaluate(() => {
    document.title = 'OTHER-PAGE'
  })

  // Fails in the host, before the isolate connects. The isolate miss is the next test.
  marked._client = () => {
    throw new Error('cdp down')
  }

  const error = await t.throwsAsync(
    browserlessFunction(TITLE_FN, {
      getPage: async () => ({ page: marked }),
      timeout: 120000
    })(fileUrl)
  )

  t.is(error.message, 'Could not resolve the supplied page')
  t.false(marked.isClosed())
  t.false(other.isClosed())
})

test('getPage throws when the isolate cannot find the supplied target', async t => {
  const context = await browserless.createContext()
  t.teardown(() => context.destroyContext())

  const marked = await context.page('marked')
  await marked.goto(fileUrl)
  await marked.evaluate(() => {
    document.title = 'HANDOVER-MARKER'
  })

  // The host resolves this id. The isolate then connects to the real browser
  // and finds no such page, so the miss happens after connect, inside the
  // try/finally that disconnects. Using the open page instead would return
  // its title.
  const ghost = {
    browser: () => marked.browser(),
    _client: () => ({ send: async () => ({ targetInfo: { targetId: 'missing-target' } }) })
  }

  const error = await t.throwsAsync(
    browserlessFunction(TITLE_FN, {
      getPage: async () => ({ page: ghost }),
      timeout: 120000
    })(fileUrl)
  )

  t.is(error.message, 'Could not resolve the supplied page')
  t.false(marked.isClosed())
})

test('getPage rejects on timeout and leaves the page open', async t => {
  const context = await browserless.createContext()
  t.teardown(() => context.destroyContext())

  const page = await context.page('hang')
  await page.goto(fileUrl)

  const error = await t.throwsAsync(
    browserlessFunction('({ page }) => page.waitForSelector("#never-matches", { timeout: 0 })', {
      getPage: async () => ({ page }),
      timeout: 500
    })(fileUrl)
  )

  // The timeout ends the wait. The snippet is still blocked on the selector,
  // and the isolate subprocess stays up until the page is closed.
  t.is(error.code, 'EBRWSRTIMEOUT')
  t.false(page.isClosed())
})

test('getPage rejects with EBRWSRTIMEOUT under a zero timeout', async t => {
  const error = await t.throwsAsync(
    browserlessFunction(TITLE_FN, {
      getPage: () => new Promise(() => {}),
      timeout: 0
    })(fileUrl)
  )

  t.is(error.code, 'EBRWSRTIMEOUT')
})

test('a supplied page that has gone is asked for again, and the retry succeeds', async t => {
  const context = await browserless.createContext()
  t.teardown(() => context.destroyContext())

  const dead = await context.page('dead')
  await dead.goto(fileUrl)
  await dead.close()

  const live = await context.page('live')
  await live.goto(fileUrl)
  await live.evaluate(() => {
    document.title = 'SECOND-ATTEMPT'
  })

  let calls = 0
  const result = await browserlessFunction(TITLE_FN, {
    getPage: async () => ({ page: calls++ === 0 ? dead : live }),
    retry: 2,
    timeout: 120000
  })(fileUrl)

  t.is(calls, 2)
  t.true(result.isFulfilled)
  t.is(result.value, 'SECOND-ATTEMPT')
  t.false(live.isClosed())
})

test('a transient browser error is retried, and the retry succeeds', async t => {
  const context = await browserless.createContext()
  t.teardown(() => context.destroyContext())

  const live = await context.page('after-disconnect')
  await live.goto(fileUrl)

  let calls = 0
  const result = await browserlessFunction(TITLE_FN, {
    getPage: async () => {
      if (calls++ === 0) throw contextDisconnected()
      return { page: live }
    },
    retry: 2,
    timeout: 120000
  })(fileUrl)

  t.is(calls, 2)
  t.true(result.isFulfilled)
})

test('retry is bounded by the retry option', async t => {
  const context = await browserless.createContext()
  t.teardown(() => context.destroyContext())

  const dead = await context.page('always-dead')
  await dead.goto(fileUrl)
  await dead.close()

  let calls = 0
  await t.throwsAsync(
    browserlessFunction(TITLE_FN, {
      getPage: async () => {
        calls++
        return { page: dead }
      },
      retry: 1,
      timeout: 120000
    })(fileUrl)
  )

  t.is(calls, 2)
})

test('a supplied-page timeout does not start another attempt', async t => {
  const context = await browserless.createContext()
  t.teardown(() => context.destroyContext())

  const dead = await context.page('timed-out')
  await dead.goto(fileUrl)
  await dead.close()

  let release
  const gate = new Promise(resolve => {
    release = resolve
  })
  t.teardown(() => release())

  let calls = 0
  const error = await t.throwsAsync(
    browserlessFunction(TITLE_FN, {
      getPage: async () => {
        calls++
        if (calls === 1) await gate
        return { page: dead }
      },
      retry: 2,
      timeout: 500
    })(fileUrl)
  )

  t.is(error.code, 'EBRWSRTIMEOUT')
  release()

  // The first attempt fails as soon as the gate opens. Without the timeout
  // stop, the retry asks for the page again inside this window, which has to
  // outlast p-retry's backoff before the second attempt is observable: at 500ms
  // this passed with the stop removed, because the retry had not fired yet.
  await new Promise(resolve => setTimeout(resolve, 2500))
  t.is(calls, 1)
})

const ANDROID_AGENT =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36'

const windowsPage = async t => {
  const context = await browserless.createContext()
  t.teardown(() => context.destroyContext())
  const page = await context.page('platform')
  await context.goto(page, { url: fileUrl, headers: { 'user-agent': WINDOWS_AGENT } })
  return page
}

const readPlatform = page => page.evaluate(() => navigator.platform)

const runOnSupplied = (page, fn) =>
  browserlessFunction(fn, { getPage: async () => ({ page }), retry: 0, timeout: 120000 })(fileUrl)

const runTitle = async (t, page) => {
  const { isFulfilled } = await runOnSupplied(page, ({ page }) => page.title())
  t.true(isFulfilled)
}

test.serial('a supplied page keeps the platform of its user agent across functions', async t => {
  const page = await windowsPage(t)

  for (let run = 0; run < 3; run++) {
    const { value } = await runOnSupplied(page, ({ page }) =>
      page.evaluate(() => navigator.platform)
    )
    t.is(value, 'Win32')
    t.is(await readPlatform(page), 'Win32')
  }
})

test.serial('a function that fails leaves the platform of the user agent', async t => {
  const page = await windowsPage(t)

  const { isFulfilled } = await runOnSupplied(page, ({ page }) => {
    page.url()
    throw new Error('nope')
  })

  t.false(isFulfilled)
  t.is(await readPlatform(page), 'Win32')
})

test.serial('a function whose process dies leaves the platform of the user agent', async t => {
  const page = await windowsPage(t)

  await t.throwsAsync(
    runOnSupplied(page, ({ page }) => {
      page.url()
      process.exit(1)
    }),
    { message: /exited with/ }
  )

  t.is(await readPlatform(page), 'Win32')
})

test.serial('a supplied page with no viewport keeps the platform of its user agent', async t => {
  const page = await windowsPage(t)
  await page.setViewport(null)

  await runTitle(t, page)

  t.is(await readPlatform(page), 'Win32')
})

test.serial('a page `goto` loads again during a function keeps the newer user agent', async t => {
  const context = await browserless.createContext()
  t.teardown(() => context.destroyContext())
  const page = await context.page('reload')
  await context.goto(page, { url: fileUrl, headers: { 'user-agent': WINDOWS_AGENT } })

  const { isFulfilled } = await browserlessFunction(
    async ({ page }) => {
      await page.load()
      return page.url()
    },
    {
      getPage: async () => ({ page }),
      hostPage: {
        load: async () => {
          await context.goto(page, { url: fileUrl, headers: { 'user-agent': ANDROID_AGENT } })
        }
      },
      retry: 0,
      timeout: 120000
    }
  )(fileUrl)

  t.true(isFulfilled)
  t.deepEqual(await page.evaluate(() => [navigator.userAgent, navigator.userAgentData.platform]), [
    ANDROID_AGENT,
    'Android'
  ])
  t.is(await readPlatform(page), page[Symbol.for('browserless.userAgentOverride')].platform)
})

const OVERRIDE = Symbol.for('browserless.userAgentOverride')

const androidOptions = () => ({
  userAgent: ANDROID_AGENT,
  platform: 'Linux armv8l',
  userAgentMetadata: {
    platform: 'Android',
    platformVersion: '14.0.0',
    architecture: '',
    model: 'Pixel 8',
    mobile: true
  }
})

test.serial('a user agent Chromium rejects does not replace the record', async t => {
  const page = await windowsPage(t)

  await t.throwsAsync(page.setUserAgent({ userAgent: ANDROID_AGENT, platform: 5 }))
  t.is(page[OVERRIDE].userAgent, WINDOWS_AGENT)
})

test.serial('a rejected user agent does not undo a later one', async t => {
  const page = await windowsPage(t)

  const rejected = page.setUserAgent({ userAgent: WINDOWS_AGENT, platform: 5 })
  const accepted = page.setUserAgent(ANDROID_AGENT)
  await t.throwsAsync(rejected)
  await accepted

  t.is(page[OVERRIDE].userAgent, ANDROID_AGENT)
})

test.serial('two rejected user agents in a row leave the accepted one', async t => {
  const page = await windowsPage(t)

  const rejected = [ANDROID_AGENT, WINDOWS_AGENT].map(userAgent =>
    page.setUserAgent({ userAgent, platform: 5 })
  )
  await Promise.all(rejected.map(promise => t.throwsAsync(promise)))

  t.is(page[OVERRIDE].userAgent, WINDOWS_AGENT)
  t.is(page[OVERRIDE].platform, 'Win32')
})

test.serial('the browser gets the options as they were when the call was made', async t => {
  const page = await windowsPage(t)
  const options = { platform: 'Linux armv8l' }

  const pending = page.setUserAgent(options)
  options.platform = 'Win32'
  await pending

  t.is(await readPlatform(page), 'Linux armv8l')
})

test.serial('options with no user agent keep their platform', async t => {
  const page = await windowsPage(t)
  await page.setUserAgent({ platform: 'Linux armv8l' })

  await runTitle(t, page)

  t.is(page[OVERRIDE].userAgent, await page.browser().userAgent())
  t.is(await readPlatform(page), 'Linux armv8l')
})

test.serial('options the caller changes afterwards are not replayed', async t => {
  const page = await windowsPage(t)
  const options = androidOptions()
  await page.setUserAgent(options)
  options.platform = 'Win32'
  options.userAgentMetadata.platform = 'Windows'

  await runTitle(t, page)

  t.deepEqual(await page.evaluate(() => [navigator.platform, navigator.userAgentData.platform]), [
    'Linux armv8l',
    'Android'
  ])
})

test.serial('a supplied page that goto never loaded runs a function', async t => {
  const context = await browserless.createContext()
  t.teardown(() => context.destroyContext())
  const page = await context.page('raw')
  await page.goto(fileUrl)
  const sent = []
  const client = page._client()
  const send = client.send.bind(client)
  client.send = (method, ...args) => {
    sent.push(method)
    return send(method, ...args)
  }

  const { isFulfilled } = await runOnSupplied(page, ({ page }) => page.title())

  t.true(isFulfilled)
  t.false(sent.includes('Emulation.setUserAgentOverride'))
})

const readIdentity = page => page.evaluate(() => [navigator.userAgent, navigator.platform])

for (const [name, args, platform] of [
  ['a string', [ANDROID_AGENT]],
  ['options', [{ userAgent: ANDROID_AGENT, platform: 'Linux armv8l' }], 'Linux armv8l']
]) {
  test.serial(`a user agent set with ${name} after the page load is not replaced`, async t => {
    const page = await windowsPage(t)
    await page.setUserAgent(...args)
    t.is(page[Symbol.for('browserless.userAgentOverride')].userAgent, ANDROID_AGENT)

    await runTitle(t, page)

    const [userAgent, platformAfter] = await readIdentity(page)
    t.is(userAgent, ANDROID_AGENT)
    if (platform) t.is(platformAfter, platform)
  })
}

const KEYS_FN = '({ page, ...args }) => page && Object.keys(args).sort().join(",")'

test('a snippet sees the same arguments on either path', async t => {
  const context = await browserless.createContext()
  t.teardown(() => context.destroyContext())

  const page = await context.page('arg-surface')
  await page.goto(fileUrl)

  const supplied = await browserlessFunction(KEYS_FN, {
    getPage: async () => ({ page }),
    timeout: 120000
  })(fileUrl)

  const navigated = await browserlessFunction(KEYS_FN, {
    getBrowserless: () => browserless,
    timeout: 120000
  })(fileUrl)

  // Internals stay internal: `targetId` and `strictTarget` are how the isolate
  // finds the page, not part of what a snippet is handed.
  t.is(supplied.value, 'device,response,url')
  t.is(supplied.value, navigated.value)
})

test('a supplied page without a device still reports one', async t => {
  const context = await browserless.createContext()
  t.teardown(() => context.destroyContext())

  const page = await context.page('device-derived')
  await page.goto(fileUrl)

  const result = await browserlessFunction(
    '({ page, device }) => page && [typeof device.userAgent, device.viewport.width].join(",")',
    { getPage: async () => ({ page }), timeout: 120000 }
  )(fileUrl)

  t.true(result.isFulfilled)
  const [userAgentType, width] = result.value.split(',')
  t.is(userAgentType, 'string')
  t.is(Number(width), page.viewport().width)
})

test('an unreadable device is omitted rather than half reported', async t => {
  const context = await browserless.createContext()
  t.teardown(() => context.destroyContext())

  const page = await context.page('device-unreadable')
  await page.goto(fileUrl)
  page.evaluate = async () => {
    throw new Error('evaluate unavailable')
  }

  const result = await browserlessFunction(KEYS_FN, {
    getPage: async () => ({ page }),
    timeout: 120000
  })(fileUrl)

  t.true(result.isFulfilled)
  t.is(result.value, 'response,url')
})

test('a timeout during the retry backoff does not start another attempt', async t => {
  const context = await browserless.createContext()
  t.teardown(() => context.destroyContext())

  const dead = await context.page('backoff-timeout')
  await dead.goto(fileUrl)
  await dead.close()

  let calls = 0
  // The first attempt fails at once, so p-retry waits its ~1s backoff before
  // asking again. The call times out inside that gap.
  const error = await t.throwsAsync(
    browserlessFunction(TITLE_FN, {
      getPage: async () => {
        calls++
        return { page: dead }
      },
      retry: 2,
      timeout: 400
    })(fileUrl)
  )

  t.is(error.code, 'EBRWSRTIMEOUT')
  await new Promise(resolve => setTimeout(resolve, 1500))
  t.is(calls, 1)
})

test('getPage keeps `args` apart from the page it runs on', async t => {
  const context = await browserless.createContext()
  t.teardown(() => context.destroyContext())

  const page = await context.page('handover-args')
  await page.goto(fileUrl)
  await page.evaluate(() => {
    document.title = 'HANDOVER-ARGS'
  })

  const result = await browserlessFunction(
    async ({ page, code, targetId }) => ({ title: await page.title(), code, targetId }),
    {
      getPage: async () => ({ page }),
      args: { code: 7, targetId: 'bogus', page: 2 },
      timeout: 120000
    }
  )(fileUrl)

  t.true(result.isFulfilled)
  t.deepEqual(result.value, { title: 'HANDOVER-ARGS', code: 7, targetId: 'bogus' })
})

test('onAttemptFailed sees every failed attempt and the retry still runs', async t => {
  const context = await browserless.createContext()
  t.teardown(() => context.destroyContext())

  const dead = await context.page('listened')
  await dead.goto(fileUrl)
  await dead.close()

  let calls = 0
  const failures = []
  await t.throwsAsync(
    browserlessFunction(TITLE_FN, {
      getPage: async () => {
        calls++
        return { page: dead }
      },
      onAttemptFailed: error => failures.push(error),
      retry: 1,
      timeout: 120000
    })(fileUrl)
  )

  t.is(calls, 2)
  t.is(failures.length, 2)
  t.true(failures.every(error => error instanceof Error))
})

for (const [name, stopping] of [
  [
    'onAttemptFailed stops the retry when it throws',
    stop => () => {
      throw stop
    }
  ],
  [
    'an async onAttemptFailed that rejects stops the retry',
    stop => async () => {
      throw stop
    }
  ]
]) {
  test(name, async t => {
    const context = await browserless.createContext()
    t.teardown(() => context.destroyContext())

    const dead = await context.page(name)
    await dead.goto(fileUrl)
    await dead.close()

    let calls = 0
    const stop = new Error('denied, do not retry')
    const error = await t.throwsAsync(
      browserlessFunction(TITLE_FN, {
        getPage: async () => {
          calls++
          return { page: dead }
        },
        onAttemptFailed: stopping(stop),
        retry: 2,
        timeout: 120000
      })(fileUrl)
    )

    t.is(error, stop)
    t.is(calls, 1)
  })
}

test('a context destroyed while the function runs is the cause of the AbortError', async t => {
  const context = await browserless.createContext()
  const url = await runServer(t, ({ req, res }) => {
    if (req.url === '/running') return context.destroyContext()
    res.setHeader('content-type', 'text/html')
    res.end('<title>running</title>')
  })

  const error = await t.throwsAsync(
    browserlessFunction(
      ({ page }) =>
        page.evaluate(() => {
          fetch('/running')
          return new Promise(() => {})
        }),
      { getBrowserless: () => ({ createContext: async () => context }), timeout: 120000 }
    )(url)
  )

  t.is(error.name, 'AbortError')
  t.is(error.message, undefined)
  t.is(error.cause.message, 'EBRWSRCONTEXTCONNRESET, The browser context was destroyed.')
})

const runListening = async (error, opts) => {
  let calls = 0
  const failures = []
  const rejection = await browserlessFunction(TITLE_FN, {
    getPage: async () => {
      calls++
      throw error
    },
    onAttemptFailed: failure => failures.push(failure),
    retry: 2,
    ...opts
  })(fileUrl).catch(reason => reason)
  return { rejection, failures, calls }
}

test('onAttemptFailed sees an error that is not retried', async t => {
  const boom = new Error('boom')
  const { rejection, failures, calls } = await runListening(boom)
  t.is(rejection, boom)
  t.deepEqual(failures, [boom])
  t.is(calls, 1)
})

test('onAttemptFailed sees a network TypeError', async t => {
  const offline = new TypeError('Failed to fetch')
  const { rejection, failures } = await runListening(offline)
  t.is(rejection, offline)
  t.deepEqual(failures, [offline])
})

for (const [name, error] of [
  ['an AbortError', Object.assign(new Error('aborted'), { name: 'AbortError' })],
  ['a TypeError', new TypeError('page.title is not a function')]
]) {
  test(`onAttemptFailed is not called for ${name}`, async t => {
    const { rejection, failures, calls } = await runListening(error)
    t.is(rejection, error)
    t.deepEqual(failures, [])
    t.is(calls, 1)
  })
}

test('onAttemptFailed is not called for a thrown value that is not an Error', async t => {
  const { rejection, failures, calls } = await runListening('denied')
  t.true(rejection instanceof TypeError)
  t.deepEqual(failures, [])
  t.is(calls, 1)
})

test('onAttemptFailed is not called for an attempt that fails after the timeout', async t => {
  const failures = []
  let attemptEnded
  const ended = new Promise(resolve => {
    attemptEnded = resolve
  })
  const error = await t.throwsAsync(
    browserlessFunction(TITLE_FN, {
      getPage: async () => {
        await delay(200)
        setImmediate(attemptEnded)
        throw new Error('late')
      },
      onAttemptFailed: failure => failures.push(failure),
      timeout: 50
    })(fileUrl)
  )
  t.is(error.code, 'EBRWSRTIMEOUT')
  await ended
  t.deepEqual(failures, [])
})

test('the timeout wins over an onAttemptFailed still pending', async t => {
  const { rejection, calls } = await runListening(new Error('boom'), {
    onAttemptFailed: async () => {
      await delay(200)
      throw new Error('denied, do not retry')
    },
    timeout: 50
  })
  t.is(rejection.code, 'EBRWSRTIMEOUT')
  t.is(calls, 1)
})
