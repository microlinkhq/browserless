'use strict'

const { spawnSync } = require('child_process')
const path = require('path')
const { default: test } = require('ava')

const { PuppeteerBlocker } = require('@ghostery/adblocker-puppeteer')
const { runServer, getBrowserContext } = require('@browserless/test')
const {
  AUTOCONSENT_WORLD,
  AUTOCONSENT_BINDING,
  runAutoConsent,
  waitForPopupHidden,
  toPrehideScript
} = require('../../../src/adblock')

const TEST_RULES = [
  '###browserless-test-ad',
  '##.browserless-test-ad',
  '||framed-ad.localhost^$subdocument',
  '||partner-ad.localhost^$subdocument,third-party'
]

let testEngine

const { deserialize } = PuppeteerBlocker
PuppeteerBlocker.deserialize = function (...args) {
  const engine = deserialize.apply(this, args)
  testEngine = engine
  engine.updateFromDiff({ added: TEST_RULES })
  return engine
}

const getUrl = t =>
  runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end('<html><body><h1>hello</h1></body></html>')
  })

const getUrlWithFrame = t =>
  runServer(t, ({ req, res }) => {
    res.setHeader('content-type', 'text/html')
    if (req.url === '/frame') return res.end('<html><body></body></html>')
    res.end('<html><body><iframe src="/frame"></iframe></body></html>')
  })

const evaluateInAutoconsentWorld = async (page, fn, frame = page.mainFrame(), args = []) => {
  const client = page._client()
  const { executionContextId } = await client.send('Page.createIsolatedWorld', {
    frameId: frame._id,
    worldName: AUTOCONSENT_WORLD
  })
  const { result, exceptionDetails } = await client.send('Runtime.evaluate', {
    expression: `(${fn})(...${JSON.stringify(args)})`,
    contextId: executionContextId,
    awaitPromise: true,
    returnByValue: true
  })
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description)
  return result.value
}

const isAutoconsentRunning = page =>
  evaluateInAutoconsentWorld(page, () => typeof window.autoconsentReceiveMessage === 'function')

const waitForInitDone = async page => {
  for (let attempts = 0; attempts < 50; attempts++) {
    if (await isAutoconsentRunning(page)) return true
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  return false
}

const isContentScript = expression => expression?.includes(AUTOCONSENT_BINDING)

const isPrehideScript = expression =>
  expression?.includes('autoconsent-prehide') && !isContentScript(expression)

const autoconsentGlobals = () =>
  Object.getOwnPropertyNames(window).filter(name => /autoconsent|puppeteer_/i.test(name))

test('adblock assets are not read until blocking is enabled', t => {
  const adblockPath = path.resolve(__dirname, '../../../src/adblock.js')
  const script = `
    const fs = require('fs')
    const fsp = require('fs/promises')
    const path = require('path')
    const targetFiles = new Set(['engine.bin', 'engine-source.json.gz', 'autoconsent.playwright.js', 'compact-rules.json'])
    let targetedReads = 0
    const count = (target, method) => {
      const original = target[method]
      target[method] = (...args) => {
        if (targetFiles.has(path.basename(String(args[0])))) targetedReads += 1
        return original.apply(target, args)
      }
    }
    count(fs, 'readFileSync')
    count(fs, 'readFile')
    count(fsp, 'readFile')
    require(${JSON.stringify(adblockPath)})
    process.stdout.write(String(targetedReads))
  `

  const { status, stdout, stderr } = spawnSync(process.execPath, ['-e', script], {
    encoding: 'utf8'
  })

  t.is(status, 0, stderr)
  t.is(stdout.trim(), '0')
})

test('pre-warm rules failure does not crash the process', t => {
  const adblockPath = path.resolve(__dirname, '../../../src/adblock.js')
  const script = `
    const fsp = require('fs/promises')
    const origReadFile = fsp.readFile
    fsp.readFile = (...args) => {
      const filePath = typeof args[0] === 'string' ? args[0] : String(args[0])
      if (filePath.includes('compact-rules.json')) {
        return Promise.reject(new Error('simulated ENOENT'))
      }
      return origReadFile(...args)
    }
    const adblock = require(${JSON.stringify(adblockPath)})
    const client = { on: () => {}, off: () => {}, send: async () => ({}) }
    const page = { _client: () => client, mainFrame: () => ({ _id: 'main' }), on: () => {}, off: () => {} }
    const { autoconsent, engine } = adblock.enableBlockingInPage(page, 5000)
    autoconsent.catch(() => {})
    engine.catch(() => {})
    setTimeout(() => { process.stdout.write('ok'); process.exit(0) }, 500)
  `

  const { status, stdout, stderr } = spawnSync(process.execPath, ['-e', script], {
    encoding: 'utf8',
    timeout: 5000
  })

  t.is(status, 0, `process crashed: ${stderr}`)
  t.is(stdout.trim(), 'ok')
})

test('a failed rules read is retried by the next setup', t => {
  const adblockPath = path.resolve(__dirname, '../../../src/adblock.js')
  const script = `
    const fsp = require('fs/promises')
    const readFile = fsp.readFile
    let rulesReads = 0
    fsp.readFile = (...args) =>
      String(args[0]).includes('compact-rules.json') && rulesReads++ === 0
        ? Promise.reject(new Error('simulated ENOENT'))
        : readFile(...args)
    const adblock = require(${JSON.stringify(adblockPath)})
    const createPage = () => {
      const handlers = {}
      const evaluations = []
      const client = {
        on: (event, handler) => { handlers[event] = handler },
        off: () => {},
        send: async (method, params) => {
          if (method === 'Page.createIsolatedWorld') return { executionContextId: 7 }
          if (method === 'Runtime.evaluate') evaluations.push(params.expression)
          return {}
        }
      }
      const page = { _client: () => client, mainFrame: () => ({ _id: 'main' }), on: () => {}, off: () => {} }
      const { autoconsent, engine } = adblock.enableBlockingInPage(page, 5000)
      autoconsent.catch(() => {})
      engine.catch(() => {})
      return { handlers, evaluations }
    }
    createPage()
    setTimeout(() => {
      const { handlers, evaluations } = createPage()
      const startedAt = Date.now()
      const poll = setInterval(() => {
        handlers['Runtime.executionContextCreated']({
          context: { id: 1, auxData: { isDefault: true, frameId: 'main' } }
        })
        if (evaluations.length === 0 && Date.now() - startedAt < 10000) return
        clearInterval(poll)
        process.stdout.write(evaluations.length > 0 ? 'ok' : 'stuck')
        process.exit(0)
      }, 20)
    }, 500)
  `

  const { status, stdout, stderr } = spawnSync(process.execPath, ['-e', script], {
    encoding: 'utf8',
    timeout: 20000
  })

  t.is(status, 0, stderr)
  t.is(stdout.trim(), 'ok', 'a rejected rules read must not be cached')
})

test('a failed autoconsent setup is retried on the same page', t => {
  const adblockPath = path.resolve(__dirname, '../../../src/adblock.js')
  const script = `
    const fsp = require('fs/promises')
    const readFile = fsp.readFile
    let rulesReads = 0
    fsp.readFile = (...args) =>
      String(args[0]).includes('compact-rules.json') && rulesReads++ === 0
        ? Promise.reject(new Error('simulated ENOENT'))
        : readFile(...args)
    const adblock = require(${JSON.stringify(adblockPath)})
    const handlers = {}
    const evaluations = []
    const client = {
      on: (event, handler) => { handlers[event] = handler },
      off: () => {},
      send: async (method, params) => {
        if (method === 'Page.createIsolatedWorld') return { executionContextId: 7 }
        if (method === 'Runtime.evaluate') evaluations.push(params.expression)
        return {}
      }
    }
    const page = { _client: () => client, mainFrame: () => ({ _id: 'main' }), on: () => {}, off: () => {} }
    const enable = () => {
      const { autoconsent, engine } = adblock.enableBlockingInPage(page, 5000)
      engine.catch(() => {})
      return autoconsent
    }
    enable().then(
      () => { process.stdout.write('first setup did not fail'); process.exit(0) },
      () => enable().then(() => {
        handlers['Runtime.executionContextCreated']({
          context: { id: 1, auxData: { isDefault: true, frameId: 'main' } }
        })
        setTimeout(() => {
          process.stdout.write(evaluations.length > 0 ? 'ok' : 'stuck')
          process.exit(0)
        }, 200)
      }, error => { process.stdout.write('retry failed: ' + error.message); process.exit(0) })
    )
  `

  const { status, stdout, stderr } = spawnSync(process.execPath, ['-e', script], {
    encoding: 'utf8',
    timeout: 20000
  })

  t.is(status, 0, stderr)
  t.is(stdout.trim(), 'ok')
})

test('runAutoConsent on a page that never set up autoconsent does nothing', async t => {
  const page = {
    _client: () => t.fail('no CDP session is needed'),
    mainFrame: () => t.fail('no frame is needed')
  }

  t.is(await runAutoConsent(page), undefined)
})

test('a failing autoconsent message handler does not raise an unhandled rejection', t => {
  const adblockPath = path.resolve(__dirname, '../../../src/adblock.js')
  const script = `
    const fsp = require('fs/promises')
    const readFile = fsp.readFile
    fsp.readFile = (...args) =>
      String(args[0]).includes('compact-rules.json')
        ? Promise.reject(new Error('simulated ENOENT'))
        : readFile(...args)
    const adblock = require(${JSON.stringify(adblockPath)})
    const handlers = {}
    const client = { on: (event, handler) => { handlers[event] = handler }, off: () => {}, send: async () => ({}) }
    const page = { _client: () => client, mainFrame: () => ({ _id: 'main' }), on: () => {}, off: () => {} }
    process.on('unhandledRejection', error => {
      process.stdout.write('unhandled: ' + error.message)
      process.exit(2)
    })
    const { autoconsent, engine } = adblock.enableBlockingInPage(page, 5000)
    autoconsent.catch(() => {})
    engine.catch(() => {})
    handlers['Runtime.executionContextCreated']({
      context: { id: 1, name: adblock.AUTOCONSENT_WORLD, auxData: { frameId: 'main' } }
    })
    handlers['Runtime.bindingCalled']({
      name: adblock.AUTOCONSENT_BINDING,
      executionContextId: 1,
      payload: JSON.stringify({ type: 'init' })
    })
    setTimeout(() => { process.stdout.write('ok'); process.exit(0) }, 500)
  `

  const { status, stdout, stderr } = spawnSync(process.execPath, ['-e', script], {
    encoding: 'utf8',
    timeout: 15000
  })

  t.is(status, 0, `${stdout} ${stderr}`)
  t.is(stdout.trim(), 'ok')
})

test('the content script terminates the wrapper so future bundles starting with a parenthesis still run', t => {
  const adblockPath = path.resolve(__dirname, '../../../src/adblock.js')
  const script = `
    const fsp = require('fs/promises')
    const vm = require('vm')
    const readFile = fsp.readFile
    fsp.readFile = (...args) =>
      String(args[0]).includes('autoconsent.playwright.js')
        ? Promise.resolve('(() => { window.__bundleStarted = true })()')
        : readFile(...args)
    const adblock = require(${JSON.stringify(adblockPath)})
    const handlers = {}
    let expression
    const client = {
      on: (event, handler) => { handlers[event] = handler },
      off: () => {},
      send: async (method, params) => {
        if (method === 'Page.createIsolatedWorld') return { executionContextId: 7 }
        if (method === 'Runtime.evaluate' && params.expression.includes(adblock.AUTOCONSENT_BINDING)) {
          expression = params.expression
        }
        return {}
      }
    }
    const page = { _client: () => client, mainFrame: () => ({ _id: 'main' }), on: () => {}, off: () => {} }
    const { autoconsent, engine } = adblock.enableBlockingInPage(page, 5000)
    autoconsent.catch(() => {})
    engine.catch(() => {})
    const startedAt = Date.now()
    const poll = setInterval(() => {
      handlers['Runtime.executionContextCreated']({
        context: { id: 1, auxData: { isDefault: true, frameId: 'main' } }
      })
      if (!expression && Date.now() - startedAt < 10000) return
      clearInterval(poll)
      const sandbox = { JSON }
      sandbox.window = sandbox
      vm.runInNewContext(expression || '', sandbox)
      process.stdout.write(String(sandbox.__bundleStarted === true))
      process.exit(0)
    }, 20)
  `

  const { status, stdout, stderr } = spawnSync(process.execPath, ['-e', script], {
    encoding: 'utf8',
    timeout: 15000
  })

  t.is(status, 0, stderr)
  t.is(stdout.trim(), 'true', 'the bundle must execute after the wrapper assignment')
})

test('test servers close after the browser context that holds their connections', async t => {
  let onPendingRequest
  const pendingRequest = new Promise(resolve => {
    onPendingRequest = resolve
  })
  const url = await runServer(t, ({ req, res }) => {
    if (req.url === '/pending') return onPendingRequest()
    res.setHeader('content-type', 'text/html')
    res.end("<html><body><h1>hello</h1><script>fetch('/pending')</script></body></html>")
  })
  const browserless = await getBrowserContext(t)
  const page = await browserless.page()

  await browserless.goto(page, { url, waitUntil: 'load' })
  await pendingRequest

  t.is(await page.evaluate(() => document.querySelector('h1').textContent), 'hello')
})

test('setup autoconsent when `adblock` is enabled', async t => {
  const url = await getUrl(t)
  const browserless = await getBrowserContext(t)

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, { url })
    return waitForInitDone(page)
  })

  t.true(await run(), 'autoconsent must complete the init handshake')
})

test('skip autoconsent setup when `adblock` is false', async t => {
  const url = await getUrl(t)
  const browserless = await getBrowserContext(t)

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, { url, adblock: false })
    await new Promise(resolve => setTimeout(resolve, 500))
    return isAutoconsentRunning(page)
  })

  t.false(await run())
})

test('autoconsent leaves no globals in the main world of any frame', async t => {
  const url = await getUrlWithFrame(t)
  const browserless = await getBrowserContext(t)

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, { url, waitUntil: 'load' })
    const initDone = await waitForInitDone(page)
    const iframe = await (await page.waitForSelector('iframe')).contentFrame()
    return {
      initDone,
      mainFrame: await page.evaluate(autoconsentGlobals),
      childFrame: await iframe.evaluate(autoconsentGlobals)
    }
  })

  const { initDone, mainFrame, childFrame } = await run()
  t.true(initDone)
  t.deepEqual(mainFrame, [])
  t.deepEqual(childFrame, [])
})

test('autoconsent creates its isolated world only in the top frame', async t => {
  const url = await runServer(t, ({ req, res }) => {
    res.setHeader('content-type', 'text/html')
    if (req.url.startsWith('/leaf')) return res.end('<html><body><p>leaf</p></body></html>')
    const iframes = Array.from(
      { length: 5 },
      (_, index) => `<iframe src="/leaf?i=${index}"></iframe>`
    )
    res.end(`<html><body><h1>top</h1>${iframes.join('')}</body></html>`)
  })
  const browserless = await getBrowserContext(t)

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, { url, waitUntil: 'load' })
    const initDone = await waitForInitDone(page)
    for (let attempts = 0; attempts < 50 && page.frames().length < 6; attempts++) {
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    const session = await page.createCDPSession()
    const contexts = []
    session.on('Runtime.executionContextCreated', ({ context }) => contexts.push(context))
    await session.send('Runtime.enable')
    await new Promise(resolve => setTimeout(resolve, 300))
    await session.detach()
    return {
      initDone,
      frames: page.frames().length,
      autoconsentContexts: contexts.filter(context => context.name === AUTOCONSENT_WORLD).length
    }
  })

  const { initDone, frames, autoconsentContexts } = await run()
  t.true(initDone)
  t.is(frames, 6)
  t.is(autoconsentContexts, 1, 'child frames must not get an autoconsent world')
})

test('autoconsent evaluates its content script once per document', async t => {
  const url = await getUrl(t)
  const browserless = await getBrowserContext(t)

  const run = browserless.withPage((page, goto) => async () => {
    const client = page._client()
    let evaluations = 0
    const send = client.send.bind(client)
    client.send = (method, params, ...rest) => {
      if (method === 'Runtime.evaluate' && isContentScript(params?.expression)) {
        evaluations += 1
      }
      return send(method, params, ...rest)
    }

    await goto(page, { url })
    await waitForInitDone(page)
    await new Promise(resolve => setTimeout(resolve, 500))
    return evaluations
  })

  t.is(await run(), 1, 'the fallback must not re-evaluate a successful injection')
})

test('autoconsent initializes from the injected script without an initResp round trip', async t => {
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(consentBanner(REJECT_BANNER_BUTTONS))
  })
  const browserless = await getBrowserContext(t)

  const run = browserless.withPage((page, goto) => async () => {
    const client = page._client()
    const events = []

    client.on('Runtime.bindingCalled', ({ payload }) => {
      if (payload.includes('"type":"init"')) {
        events.push({ type: 'init', preinitialized: JSON.parse(payload).preinitialized === true })
      }
    })

    const send = client.send.bind(client)
    client.send = (method, params, ...rest) => {
      if (
        method === 'Runtime.callFunctionOn' &&
        params?.arguments?.[0]?.value?.type === 'initResp'
      ) {
        events.push({ type: 'initResp' })
      }
      return send(method, params, ...rest)
    }

    await goto(page, { url })
    await waitForInitDone(page)
    const clicked = await waitForClicked(page)
    await new Promise(resolve => setTimeout(resolve, 300))
    return { clicked, events }
  })

  const { clicked, events } = await run()
  t.is(clicked, 'reject', 'autoconsent must initialize and opt out')
  t.deepEqual(
    events,
    [{ type: 'initResp' }, { type: 'init', preinitialized: true }],
    'initResp must be queued before autoconsent sends init, and sent only once'
  )
})

test('autoconsent prehides consent popups before its bundle runs and cleans up alone', async t => {
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end('<html><body><h1>hello</h1><div id="didomi-popup">consent popup</div></body></html>')
  })
  const browserless = await getBrowserContext(t)

  const run = browserless.withPage((page, goto) => async () => {
    const client = page._client()
    const send = client.send.bind(client)
    client.send = (method, params, ...rest) =>
      method === 'Runtime.evaluate' && isContentScript(params?.expression)
        ? Promise.resolve({})
        : send(method, params, ...rest)

    const popupState = () =>
      page.evaluate(() => ({
        opacity: window.getComputedStyle(document.getElementById('didomi-popup')).opacity,
        prehideStyle: !!document.getElementById('autoconsent-prehide')
      }))

    await goto(page, { url })
    const prehidden = await popupState()
    await new Promise(resolve => setTimeout(resolve, 2500))
    return { prehidden, afterTimeout: await popupState() }
  })

  const { prehidden, afterTimeout } = await run()
  t.deepEqual(
    prehidden,
    { opacity: '0', prehideStyle: true },
    'the early prehide must hide the popup'
  )
  t.deepEqual(
    afterTimeout,
    { opacity: '1', prehideStyle: false },
    'an unclaimed prehide must be removed'
  )
})

test('a prehide selector the browser rejects does not stop the others from hiding', async t => {
  const browserless = await getBrowserContext(t)
  const opacity = await browserless.withPage(page => async () => {
    await page.setContent('<div id="didomi-popup">consent popup</div>')
    await page.evaluate(toPrehideScript('div:has(> div:has(> a)),#didomi-popup', []))
    return page.evaluate(
      () => window.getComputedStyle(document.getElementById('didomi-popup')).opacity
    )
  })()
  t.is(opacity, '0')
})

test('initResp includes rules', async t => {
  const url = await getUrl(t)
  const browserless = await getBrowserContext(t)

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, { url })

    return evaluateInAutoconsentWorld(page, () => {
      return new Promise(resolve => {
        const timeout = setTimeout(() => resolve('TIMEOUT'), 5000)
        const messages = []
        window.autoconsentReceiveMessage = msg => {
          messages.push(msg && typeof msg === 'object' ? msg.type : String(msg))
          if (msg && msg.type === 'initResp') {
            clearTimeout(timeout)
            resolve({
              msgKeys: Object.keys(msg).sort().join(','),
              hasRules: !!msg.rules,
              hasR: !!(msg.rules && msg.rules.compact && msg.rules.compact.r),
              hasIndex: !!(msg.rules && msg.rules.compact && msg.rules.compact.index),
              messages: messages.join(';')
            })
          }
        }
        window.autoconsentSendMessage({ type: 'init' })
      })
    })
  })

  const received = await run()
  t.truthy(received, 'initResp should be received')
  t.not(received, 'TIMEOUT', 'timed out, no initResp received')
  /* `messages` records autoconsent's internal message ordering, which is
     timing-dependent and shifts across dependency bumps; keep it in the
     failure diagnostics below but out of the snapshot */
  const { messages } = received
  t.is(received.msgKeys, 'config,rules,type')
  t.true(
    received.hasRules,
    `initResp must include rules (keys: ${received.msgKeys}, messages: ${messages})`
  )
  t.true(received.hasR, 'compact rules must contain r (rules) field')
  t.true(received.hasIndex, 'compact rules must contain index field')
})

const CONSENT_CLOSE_MS = 800

const siteRuleBanner = closeAfterMs => `<!doctype html><html><body style="margin:0">
<h1>hello</h1>
<ytd-consent-bump-v2-lightbox style="position:fixed;inset:0;display:block;background:rgba(0,0,0,.6)">
  <tp-yt-paper-dialog style="display:block;width:600px;margin:80px auto;padding:24px;background:#fff">
    <p>Before you continue</p>
    <a href="https://consent.youtube.com/d">More options</a>
    <div class="eom-buttons">
      <div class="eom-button-row">
        <ytd-button-renderer><button id="decline">Nope</button></ytd-button-renderer>
        <ytd-button-renderer><button id="accept">Accept all</button></ytd-button-renderer>
      </div>
    </div>
  </tp-yt-paper-dialog>
</ytd-consent-bump-v2-lightbox>
<script>
  const banner = document.querySelector('ytd-consent-bump-v2-lightbox')
  for (const button of document.querySelectorAll('button')) {
    button.addEventListener('click', () => {
      window.consentChoice = button.id
      document.cookie = 'SOCS=CAE' + button.id
      setTimeout(() => banner.remove(), ${closeAfterMs})
    })
  }
</script>
</body></html>`

const PAGE_LOAD_MS = 600

const getSiteRuleBannerUrl = (t, closeAfterMs = 0) =>
  runServer(t, async ({ req, res }) => {
    if (req.url === '/slow.gif') {
      await new Promise(resolve => setTimeout(resolve, PAGE_LOAD_MS))
      res.setHeader('content-type', 'image/gif')
      return res.end(
        Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')
      )
    }
    res.setHeader('content-type', 'text/html')
    res.end(siteRuleBanner(closeAfterMs).replace('</body>', '<img src="/slow.gif"></body>'))
  })

test('autoconsent applies the site rule that matches a banner', async t => {
  const url = await getSiteRuleBannerUrl(t)
  const browserless = await getBrowserContext(t)
  const choice = await browserless.withPage((page, goto) => async () => {
    await goto(page, { url, waitUntil: 'load' })
    return page.evaluate(() => window.consentChoice)
  })()
  t.is(choice, 'decline')
})

test('goto returns once the banner a site rule handled has closed', async t => {
  const url = await getSiteRuleBannerUrl(t, CONSENT_CLOSE_MS)
  const browserless = await getBrowserContext(t)
  const { choice, bannerShown } = await browserless.withPage((page, goto) => async () => {
    await goto(page, { url, waitUntil: 'load' })
    return page.evaluate(() => ({
      choice: window.consentChoice,
      bannerShown: !!document.querySelector('ytd-consent-bump-v2-lightbox')
    }))
  })()
  t.is(choice, 'decline')
  t.false(bannerShown)
})

test('goto does not wait for a banner on a page without one', async t => {
  const url = await getUrl(t)
  const browserless = await getBrowserContext(t)
  const elapsed = await browserless.withPage((page, goto) => async () => {
    const start = Date.now()
    await goto(page, { url, waitUntil: 'load' })
    return Date.now() - start
  })()
  t.true(elapsed < CONSENT_CLOSE_MS, `goto took ${elapsed}ms`)
})

const BANNER_WAIT_LIMIT_MS = 5000

const closedBanner = async (t, url, stillOpen, limit = BANNER_WAIT_LIMIT_MS) => {
  const browserless = await getBrowserContext(t)
  const state = await browserless.withPage((page, goto) => async () => {
    const start = Date.now()
    await goto(page, { url, waitUntil: 'load' })
    const open = await page.evaluate(stillOpen)
    return {
      choice: await page.evaluate(() => window.consentChoice),
      open,
      elapsed: Date.now() - start
    }
  })()
  t.is(state.choice, 'decline')
  t.false(state.open)
  t.true(state.elapsed < limit, `goto took ${state.elapsed}ms`)
}

test('goto waits for a banner found through a shadow selector chain', async t => {
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(`<!doctype html><html><head><script>
customElements.define('beetle-tracking-consent-modal', class extends HTMLElement {
  connectedCallback() {
    if (this.shadowRoot) return
    const root = this.attachShadow({ mode: 'open' })
    root.innerHTML = '<div class="consent"><div class="consent__dialog-wrapper" style="position:fixed;inset:0;background:#111;color:#fff;padding:24px">Consent <button class="consent__button-decline-all">Decline</button></div></div>'
    root.querySelector('button').addEventListener('click', () => {
      window.consentChoice = 'decline'
      setTimeout(() => root.querySelector('.consent__dialog-wrapper').remove(), 5500)
    })
  }
})
</script></head><body><beetle-tracking-consent-modal></beetle-tracking-consent-modal></body></html>`)
  })
  await closedBanner(
    t,
    url,
    () =>
      !!document
        .querySelector('beetle-tracking-consent-modal')
        ?.shadowRoot?.querySelector('.consent__dialog-wrapper'),
    8000
  )
})

test('goto waits for a banner found through an xpath selector', async t => {
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(`<!doctype html><body>
<div class="cookie-box__in" style="position:fixed;inset:0;background:#111;color:#fff;padding:24px">
  <button class="cookie-box__btn">OK</button>
</div>
<script>
document.querySelector('button').addEventListener('click', () => {
  window.consentChoice = 'decline'
  setTimeout(() => document.querySelector('.cookie-box__in').remove(), ${CONSENT_CLOSE_MS})
})
</script>
</body>`)
  })
  await closedBanner(t, url, () => !!document.querySelector('.cookie-box__in'))
})

test('goto waits for a banner whose selector is nested in then', async t => {
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(`<!doctype html><body>
<div id="cookie-consent-banner" style="display:none"><div data-id="cookie-consent-banner-modal"></div></div>
<div id="ccpa-consent-banner" style="position:fixed;inset:0;background:#111;color:#fff;padding:24px">
  <button data-id="btn-close-ccpa">Close</button>
</div>
<script>
document.querySelector('[data-id="btn-close-ccpa"]').addEventListener('click', () => {
  window.consentChoice = 'decline'
  setTimeout(() => document.querySelector('#ccpa-consent-banner').remove(), 3400)
})
</script>
</body>`)
  })
  await closedBanner(t, url, () => !!document.querySelector('#ccpa-consent-banner'), 7000)
})

test('goto waits for a banner whose selector is nested in else', async t => {
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(`<!doctype html><body>
<div id="cookie-consent-banner" style="position:fixed;inset:0;background:#111;color:#fff;padding:24px">
  <div data-id="cookie-consent-banner-modal">Cookies</div>
  <div id="gdpr-modal">Preferences</div>
  <button data-id="btnGdprRejectAll">Reject</button>
</div>
<script>
document.querySelector('[data-id="btnGdprRejectAll"]').addEventListener('click', () => {
  window.consentChoice = 'decline'
  setTimeout(() => document.querySelector('#cookie-consent-banner').remove(), 3400)
})
</script>
</body>`)
  })
  await closedBanner(t, url, () => !!document.querySelector('#cookie-consent-banner'), 7000)
})

test('goto waits for a banner whose selector is nested in any', async t => {
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(`<!doctype html><body>
<div class="disclaimer-opened">
  <div id="disclaimer-cookies" style="position:fixed;inset:0;background:#111;color:#fff;padding:24px">
    Cookies <button id="disclaimer-reject_cookies">Reject</button>
  </div>
</div>
<script>
document.querySelector('#disclaimer-reject_cookies').addEventListener('click', () => {
  window.consentChoice = 'decline'
  setTimeout(() => document.querySelector('#disclaimer-cookies').remove(), ${CONSENT_CLOSE_MS})
})
</script>
</body>`)
  })
  await closedBanner(t, url, () => !!document.querySelector('#disclaimer-cookies'))
})

test('goto waits for a banner found through an iframe selector chain', async t => {
  const url = await runServer(t, ({ req, res }) => {
    res.setHeader('content-type', 'text/html')
    if (req.url.startsWith('/widget')) {
      return res.end(`<!doctype html><body>
<div id="cmp-accept-all" style="position:fixed;inset:0;background:#111;color:#fff">Banner</div>
<button id="cmp-reject-all">Reject</button>
<script>
document.querySelector('#cmp-reject-all').addEventListener('click', () => {
  parent.consentChoice = 'decline'
  setTimeout(() => document.querySelector('#cmp-accept-all').remove(), ${CONSENT_CLOSE_MS})
})
</script>
</body>`)
    }
    res.end(`<!doctype html><body>
<iframe id="bigidcmp-banner-widget" src="/widget" style="position:fixed;inset:40px;width:640px;height:480px;border:0"></iframe>
</body>`)
  })
  await closedBanner(
    t,
    url,
    () =>
      !!document
        .querySelector('#bigidcmp-banner-widget')
        ?.contentDocument?.querySelector('#cmp-accept-all')
  )
})

test('a failed popup probe keeps waiting until the deadline', async t => {
  const rejected = { send: () => Promise.reject(new Error('context gone')) }
  const rejectedAt = Date.now()
  await waitForPopupHidden(rejected, 1, ['.banner'], 160)
  t.true(Date.now() - rejectedAt >= 140, 'rejection')

  const exception = {
    send: () => Promise.resolve({ exceptionDetails: { text: 'boom' }, result: { value: false } })
  }
  const exceptionAt = Date.now()
  await waitForPopupHidden(exception, 1, ['.banner'], 160)
  t.true(Date.now() - exceptionAt >= 140, 'exception')
})

test('a hidden popup probe returns without waiting', async t => {
  const client = { send: () => Promise.resolve({ result: { value: false } }) }
  const started = Date.now()
  await waitForPopupHidden(client, 1, ['.banner'], 500)
  t.true(Date.now() - started < 100)
})

test('autoconsent is configured to opt out from its isolated world', async t => {
  const url = await getUrl(t)
  const browserless = await getBrowserContext(t)

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, { url })

    return evaluateInAutoconsentWorld(page, () => {
      return new Promise(resolve => {
        const timeout = setTimeout(() => resolve('TIMEOUT'), 5000)
        window.autoconsentReceiveMessage = msg => {
          if (msg && msg.type === 'initResp') {
            clearTimeout(timeout)
            resolve(msg.config)
          }
        }
        window.autoconsentSendMessage({ type: 'init' })
      })
    })
  })

  const config = await run()
  t.not(config, 'TIMEOUT', 'timed out, no initResp received')
  t.is(config.autoAction, 'optOut')
  t.is(config.isMainWorld, false)
})

const suppressAutoconsentInjection = (client, { suppressed = true } = {}) => {
  const state = { suppressed }
  const on = client.on.bind(client)
  client.on = (event, handler) => {
    if (
      event !== 'Runtime.executionContextCreated' ||
      !new Error().stack.includes('/src/adblock.js')
    ) {
      return on(event, handler)
    }
    return on(event, payload => {
      if (!(state.suppressed && payload.context.auxData?.isDefault)) handler(payload)
    })
  }
  state.suppress = () => {
    state.suppressed = true
  }
  return state
}

test('runAutoConsent fallback initializes autoconsent when injection did not run', async t => {
  const url = await getUrl(t)
  const browserless = await getBrowserContext(t)

  const run = browserless.withPage((page, goto) => async () => {
    const client = page._client()
    suppressAutoconsentInjection(client)
    let prehideEvaluations = 0
    const send = client.send.bind(client)
    client.send = (method, params, ...rest) => {
      if (method === 'Runtime.evaluate' && isPrehideScript(params?.expression)) {
        prehideEvaluations += 1
      }
      return send(method, params, ...rest)
    }
    await goto(page, { url })
    return { initDone: await waitForInitDone(page), prehideEvaluations }
  })

  const { initDone, prehideEvaluations } = await run()
  t.true(initDone, 'fallback injection must complete the init handshake')
  t.true(prehideEvaluations >= 1, 'fallback injection must apply the early prehide too')
})

test('runAutoConsent fallback initializes every new document on a reused page', async t => {
  const url = await getUrl(t)
  const browserless = await getBrowserContext(t)

  const run = browserless.withPage((page, goto) => async () => {
    const client = page._client()
    const initContextIds = []
    const injection = suppressAutoconsentInjection(client, { suppressed: false })

    client.on('Runtime.bindingCalled', ({ payload, executionContextId }) => {
      if (payload.includes('"type":"init"')) initContextIds.push(executionContextId)
    })

    await goto(page, { url: `${url}one` })
    await waitForInitDone(page)

    await injection.suppress()
    await goto(page, { url: `${url}two` })
    await waitForInitDone(page)
    return initContextIds.length
  })

  t.is(await run(), 2, 'the fallback must initialize the second document')
})

const hideFirstInitFromAdblock = client => {
  let hidden = false
  const on = client.on.bind(client)
  client.on = (event, handler) => {
    if (event !== 'Runtime.bindingCalled' || !new Error().stack.includes('/src/adblock.js')) {
      return on(event, handler)
    }
    return on(event, payload => {
      if (!hidden && payload.payload.includes('"type":"init"')) {
        hidden = true
        return
      }
      handler(payload)
    })
  }
}

const reportFirstContentScriptAsFailed = client => {
  const contentScriptContextIds = []
  const send = client.send.bind(client)
  client.send = async (method, params, ...rest) => {
    const result = await send(method, params, ...rest)
    if (method !== 'Runtime.evaluate' || !isContentScript(params?.expression)) return result
    contentScriptContextIds.push(params.contextId)
    return contentScriptContextIds.length === 1
      ? { ...result, exceptionDetails: { text: 'reported as failed' } }
      : result
  }
  return contentScriptContextIds
}

test('runAutoConsent fallback joins the autoconsent already running in the page', async t => {
  const url = await getUrl(t)
  const browserless = await getBrowserContext(t)

  const run = browserless.withPage((page, goto) => async () => {
    const client = page._client()
    const initContextIds = []
    client.on('Runtime.bindingCalled', ({ payload, executionContextId }) => {
      if (payload.includes('"type":"init"')) initContextIds.push(executionContextId)
    })
    hideFirstInitFromAdblock(client)
    const contentScriptContextIds = reportFirstContentScriptAsFailed(client)

    await goto(page, { url })
    await new Promise(resolve => setTimeout(resolve, 500))
    return { initContextIds, contentScriptContextIds }
  })

  const { initContextIds, contentScriptContextIds } = await run()
  t.true(contentScriptContextIds.length >= 2, 'the fallback must run')
  t.is(initContextIds.length, 1, 'the fallback must not start a second autoconsent instance')
  t.deepEqual(
    [...new Set(contentScriptContextIds)],
    initContextIds,
    'the fallback must evaluate in the world that already runs autoconsent'
  )
})

const spyAdblockListeners = client => {
  const added = []
  const removed = new Set()
  const on = client.on.bind(client)
  const off = client.off.bind(client)
  client.on = (event, handler) => {
    if (new Error().stack.includes('/src/adblock.js')) added.push(handler)
    return on(event, handler)
  }
  client.off = (event, handler) => {
    removed.add(handler)
    return off(event, handler)
  }
  return { added, removed }
}

test('concurrent goto calls on the same page set up autoconsent once', async t => {
  const url = await getUrl(t)
  const browserless = await getBrowserContext(t)

  const run = browserless.withPage((page, goto) => async () => {
    const { added } = spyAdblockListeners(page._client())
    await Promise.all([goto(page, { url: `${url}1` }), goto(page, { url: `${url}2` })])
    return added.length
  })

  t.is(await run(), 3, 'one listener per CDP event, registered once')
})

test('autoconsent session listeners are removed when the page closes', async t => {
  const url = await getUrl(t)
  const browserless = await getBrowserContext(t)

  const run = browserless.withPage((page, goto) => async () => {
    const { added, removed } = spyAdblockListeners(page._client())
    await goto(page, { url })
    await page.close()
    return { added: added.length, detached: added.filter(handler => removed.has(handler)).length }
  })

  const { added, detached } = await run()
  t.is(added, 3)
  t.is(detached, 3)
})

test('autoconsent ignores messages from other worlds even when the binding reaches them', async t => {
  const url = await getUrl(t)
  const browserless = await getBrowserContext(t)

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, { url })
    await waitForInitDone(page)
    await page._client().send('Runtime.addBinding', { name: AUTOCONSENT_BINDING })
    await page.evaluate(binding => {
      window.__forged = false
      window[binding](
        JSON.stringify({ type: 'eval', id: 'forged', code: 'window.__forged = true' })
      )
    }, AUTOCONSENT_BINDING)
    await new Promise(resolve => setTimeout(resolve, 1000))
    return page.evaluate(() => window.__forged)
  })

  t.false(await run(), 'main-world messages must not reach the autoconsent handler')
})

test('autoconsent keeps messaging after a back/forward cache restore', async t => {
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(
      "<html><head><script>window.__persisted = []; addEventListener('pageshow', event => window.__persisted.push(event.persisted))</script></head><body><h1>hello</h1></body></html>"
    )
  })
  const browserless = await getBrowserContext(t)

  const run = browserless.withPage((page, goto) => async () => {
    const injection = suppressAutoconsentInjection(page._client(), { suppressed: false })
    await goto(page, { url })
    await goto(page, { url: url.replace('127.0.0.1', 'localhost') })
    await injection.suppress()
    await page.goBack({ waitUntil: 'load' })
    const restoredFromCache = await page.evaluate(() => window.__persisted.includes(true))

    let reply = 'NO_REPLY'
    for (let attempts = 0; attempts < 20 && reply === 'NO_REPLY'; attempts++) {
      reply = await evaluateInAutoconsentWorld(page, () => {
        return new Promise(resolve => {
          const timeout = setTimeout(() => resolve('NO_REPLY'), 500)
          window.autoconsentReceiveMessage = msg => {
            if (msg.type === 'evalResp' && msg.id === 'bfcache') {
              clearTimeout(timeout)
              resolve(msg.result)
            }
          }
          try {
            window.autoconsentSendMessage({ type: 'eval', id: 'bfcache', code: '40 + 2' })
          } catch (error) {
            clearTimeout(timeout)
            resolve(`THREW ${error.message}`)
          }
        })
      })
    }

    return { restoredFromCache, reply }
  })

  const { restoredFromCache, reply } = await run()
  t.true(restoredFromCache, 'the page must be restored from the back/forward cache')
  t.is(reply, 42)
})

const consentBanner = buttons => `<html><body>
  <h1>hello</h1>
  <div id="consent-fixture" style="position:fixed;bottom:0;left:0;right:0;background:#fff;padding:16px;z-index:9999">
    <p>We use cookies on this website to improve your experience.</p>
    ${buttons}
  </div>
</body></html>`

/* poll from Node: in-page timers/rAF can be throttled for background pages */
const waitForClicked = async page => {
  for (let attempts = 0; attempts < 150; attempts++) {
    const clicked = await page.evaluate(() => window.__clicked || false).catch(() => false)
    if (clicked) return clicked
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  return false
}

const REJECT_BANNER_BUTTONS =
  "<button onclick=\"window.__clicked='reject';document.getElementById('consent-fixture').remove()\">Reject all</button>" +
  '<button onclick="window.__clicked=\'accept\'">Accept all</button>'

const NAMED_ELEMENT = '<div id="autoconsentReceiveMessage"></div>'

const namedElementPages = {
  'in the initial HTML': ({ res }) => {
    res.end(consentBanner(REJECT_BANNER_BUTTONS).replace('<body>', `<body>${NAMED_ELEMENT}`))
  },
  'streamed before the banner': async ({ res }) => {
    const [head, tail] = consentBanner(REJECT_BANNER_BUTTONS).split('<div id="consent-fixture"')
    res.write(head.replace('<body>', `<body>${NAMED_ELEMENT}`))
    await new Promise(resolve => setTimeout(resolve, 300))
    res.end(`<div id="consent-fixture"${tail}`)
  },
  'added by setTimeout(0) after the banner': ({ res }) => {
    const addElement = `<script>setTimeout(() => document.body.insertAdjacentHTML('beforeend', '${NAMED_ELEMENT}'), 0)</script>`
    res.end(consentBanner(REJECT_BANNER_BUTTONS).replace('</body>', `${addElement}</body>`))
  }
}

for (const [label, handler] of Object.entries(namedElementPages)) {
  test(`autoconsent opts out when an element named autoconsentReceiveMessage is ${label}`, async t => {
    const url = await runServer(t, async ({ req, res }) => {
      res.setHeader('content-type', 'text/html')
      await handler({ req, res })
    })
    const browserless = await getBrowserContext(t)

    const run = browserless.withPage((page, goto) => async () => {
      await goto(page, { url })
      return waitForClicked(page)
    })

    t.is(await run(), 'reject', 'named access must not look like a running autoconsent')
  })
}

const COOKIEBOT_PAGE = `<!doctype html><html><head><script>
window.Cookiebot = { hasResponse: false, declined: false, dialog: { visible: true }, withdraw () {}, hide () { this.declined = true; this.dialog.visible = false } }
</script></head><body><h1>cookiebot</h1>
<div id="CybotCookiebotDialog" style="position:fixed;top:0;left:0;right:0;height:200px;background:#fff;z-index:10000"><p>Cookiebot</p>
<a id="CybotCookiebotDialogBodyLevelButtonLevelOptinDeclineAll" href="#" onclick="event.preventDefault();window.__clicked='cookiebot-decline';window.Cookiebot.declined=true;window.Cookiebot.hasResponse=true;document.getElementById('CybotCookiebotDialog').remove()">Use necessary cookies only</a></div>
</body></html>`

const runPrerenderServer = (t, prerenderedPage) => {
  const beacons = new Set()
  const url = runServer(t, ({ req, res }) => {
    const { pathname, search, searchParams } = new URL(req.url, 'http://localhost')
    res.setHeader('content-type', 'text/html')
    if (pathname === '/prerender-host') {
      const target = searchParams.get('target')
      return res.end(
        `<!doctype html><html><head><script type="speculationrules">{"prerender":[{"source":"list","urls":["${target}"],"eagerness":"immediate"}]}</script></head><body><h1>host</h1></body></html>`
      )
    }
    if (pathname === '/prerender-beacon') {
      beacons.add(search)
      return res.end()
    }
    if (pathname === '/prerendered') {
      return res.end(
        prerenderedPage.replace(
          '</body>',
          "<script>fetch('/prerender-beacon' + window.location.search)</script></body>"
        )
      )
    }
    res.end(consentBanner(REJECT_BANNER_BUTTONS))
  })
  return url.then(url => ({ url, beacons }))
}

const activatePrerender = async ({ page, goto, url, beacons }) => {
  for (let attempt = 0; attempt < 3; attempt++) {
    const search = `?attempt=${attempt}`
    await goto(page, {
      url: `${url}prerender-host?target=${encodeURIComponent(`/prerendered${search}`)}`
    })
    for (let waited = 0; waited < 100 && !beacons.has(search); waited++) {
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    await Promise.all([
      page.waitForNavigation({ timeout: 10000 }).catch(() => {}),
      page.evaluate(href => {
        window.location.href = href
      }, `/prerendered${search}`)
    ])
    const activated = await page
      .evaluate(() => window.performance.getEntriesByType('navigation')[0].activationStart > 0)
      .catch(() => false)
    if (activated) return true
  }
  return false
}

test('autoconsent keeps running after a prerendered page is activated', async t => {
  const { url, beacons } = await runPrerenderServer(t, consentBanner(REJECT_BANNER_BUTTONS))
  const browserless = await getBrowserContext(t)

  const run = browserless.withPage((page, goto) => async () => {
    const firstSession = page._client()
    const activated = await activatePrerender({ page, goto, url, beacons })
    const sessionSwapped = page._client() !== firstSession
    await goto(page, { url: `${url}banner` })
    return { activated, sessionSwapped, clicked: await waitForClicked(page) }
  })

  const { activated, sessionSwapped, clicked } = await run()
  t.true(activated, 'the page must be activated from a prerender')
  t.true(sessionSwapped, 'activation must swap the CDP session')
  t.is(clicked, 'reject', 'autoconsent must run on the new CDP session')
})

test('runAutoConsent moves autoconsent to the CDP session a prerender activation swaps in', async t => {
  const { url, beacons } = await runPrerenderServer(t, COOKIEBOT_PAGE)
  const browserless = await getBrowserContext(t)

  const run = browserless.withPage((page, goto) => async () => {
    const hostSession = page._client()
    const hostListeners = () =>
      ['Runtime.executionContextCreated', 'Runtime.executionContextsCleared'].map(event =>
        hostSession.listenerCount(event)
      )
    const before = hostListeners()
    const activated = await activatePrerender({ page, goto, url, beacons })
    const sessionSwapped = page._client() !== hostSession
    await runAutoConsent(page)
    const clicked = await waitForClicked(page)
    const leftover = hostListeners().map((count, index) => count - before[index])
    return { activated, sessionSwapped, clicked, leftover }
  })

  const { activated, sessionSwapped, clicked, leftover } = await run()
  t.true(activated, 'the page must be activated from a prerender')
  t.true(sessionSwapped, 'activation must swap the CDP session')
  t.is(clicked, 'cookiebot-decline', 'eval replies must reach autoconsent on the new session')
  t.true(
    leftover.every(count => count <= 0),
    `adblock listeners must leave the old session: ${leftover}`
  )
})

test('heuristic dismisses a consent banner with only an acknowledge button', async t => {
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(
      consentBanner(
        "<button onclick=\"window.__clicked='acknowledge';document.getElementById('consent-fixture').remove()\">Got it</button>"
      )
    )
  })
  const browserless = await getBrowserContext(t)

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, { url })
    return waitForClicked(page)
  })

  t.is(await run(), 'acknowledge', 'tier1 heuristic must click the acknowledge button')
})

test('heuristic prefers the reject button over acknowledge', async t => {
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(
      consentBanner(
        "<button onclick=\"window.__clicked='reject';document.getElementById('consent-fixture').remove()\">Reject all</button>" +
          "<button onclick=\"window.__clicked='acknowledge';document.getElementById('consent-fixture').remove()\">Got it</button>"
      )
    )
  })
  const browserless = await getBrowserContext(t)

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, { url })
    return waitForClicked(page)
  })

  t.is(await run(), 'reject', 'reject must win over acknowledge')
})

test('eval that succeeds returns the actual result', async t => {
  const url = await getUrl(t)
  const browserless = await getBrowserContext(t)

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, { url })

    return evaluateInAutoconsentWorld(page, () => {
      return new Promise(resolve => {
        const timeout = setTimeout(() => resolve(null), 3000)
        window.autoconsentReceiveMessage = msg => {
          if (msg.type === 'evalResp' && msg.id === 'test-ok') {
            clearTimeout(timeout)
            resolve(msg)
          }
        }
        window.autoconsentSendMessage({ type: 'eval', id: 'test-ok', code: '1 + 1 === 2' })
      })
    })
  })

  const received = await run()
  t.truthy(received, 'evalResp should be received')
  t.is(received.type, 'evalResp')
  t.is(received.id, 'test-ok')
  t.is(received.result, true)
})

test('eval snippets run in the main world', async t => {
  const url = await getUrl(t)
  const browserless = await getBrowserContext(t)

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, { url })
    await page.evaluate(() => {
      window.__pageGlobal = 'visible'
    })

    return evaluateInAutoconsentWorld(page, () => {
      return new Promise(resolve => {
        const timeout = setTimeout(() => resolve(null), 3000)
        window.autoconsentReceiveMessage = msg => {
          if (msg.type === 'evalResp' && msg.id === 'test-main-world') {
            clearTimeout(timeout)
            resolve(msg.result)
          }
        }
        window.autoconsentSendMessage({
          type: 'eval',
          id: 'test-main-world',
          code: 'window.__pageGlobal'
        })
      })
    })
  })

  t.is(await run(), 'visible')
})

test('invalid messages are silently ignored', async t => {
  const url = await getUrl(t)
  const browserless = await getBrowserContext(t)

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, { url })

    return evaluateInAutoconsentWorld(page, () => {
      return new Promise(resolve => {
        const timeout = setTimeout(() => resolve('TIMEOUT'), 5000)
        window.autoconsentReceiveMessage = msg => {
          if (msg && msg.type === 'initResp') {
            clearTimeout(timeout)
            resolve('initResp')
          }
        }
        window.autoconsentSendMessage(null)
        window.autoconsentSendMessage('string')
        window.autoconsentSendMessage(42)
        window.autoconsentSendMessage({ type: 'init' })
      })
    })
  })

  t.is(await run(), 'initResp', 'invalid messages must not break later messages')
})

test('autoconsent eval that throws still sends evalResp with result false', async t => {
  const url = await getUrl(t)
  const browserless = await getBrowserContext(t)

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, { url })

    return evaluateInAutoconsentWorld(page, () => {
      return new Promise(resolve => {
        const timeout = setTimeout(() => resolve(null), 3000)
        window.autoconsentReceiveMessage = msg => {
          if (msg.type === 'evalResp' && msg.id === 'test-throw') {
            clearTimeout(timeout)
            resolve(msg)
          }
        }
        window.autoconsentSendMessage({
          type: 'eval',
          id: 'test-throw',
          code: '(() => { throw new Error("boom") })()'
        })
      })
    })
  })

  const received = await run()
  t.truthy(received, 'evalResp should be received even when eval code throws')
  t.is(received.type, 'evalResp')
  t.is(received.id, 'test-throw')
  t.is(received.result, false)
})

test('autoconsent eval that hangs is timed out', async t => {
  const url = await getUrl(t)
  const browserless = await getBrowserContext(t)

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, { url })

    return evaluateInAutoconsentWorld(page, () => {
      return new Promise(resolve => {
        const timeout = setTimeout(() => resolve(null), 10000)
        window.autoconsentReceiveMessage = msg => {
          if (msg.type === 'evalResp' && msg.id === 'test-hang') {
            clearTimeout(timeout)
            resolve(msg)
          }
        }
        window.autoconsentSendMessage({
          type: 'eval',
          id: 'test-hang',
          code: 'new Promise(() => {})'
        })
      })
    })
  })

  const received = await run()
  t.truthy(received, 'evalResp should be received even when eval code hangs')
  t.is(received.type, 'evalResp')
  t.is(received.id, 'test-hang')
  t.is(received.result, false)
})

test('autoconsent does not run in child frames and ignores their messages', async t => {
  const url = await getUrlWithFrame(t)
  const browserless = await getBrowserContext(t)

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, { url, waitUntil: 'load' })
    await waitForInitDone(page)

    const iframe = await (await page.waitForSelector('iframe')).contentFrame()
    await page.evaluate(() => {
      window.__iframeEval = false
    })

    const childWorld = await evaluateInAutoconsentWorld(
      page,
      binding => {
        const initialized = typeof window.autoconsentReceiveMessage === 'function'
        window[binding](
          JSON.stringify({ type: 'eval', id: 'frame-eval', code: 'window.__iframeEval = true' })
        )
        return initialized
      },
      iframe,
      [AUTOCONSENT_BINDING]
    )

    await new Promise(resolve => setTimeout(resolve, 1000))
    return { childWorld, iframeEval: await page.evaluate(() => window.__iframeEval) }
  })

  const { childWorld, iframeEval } = await run()
  t.false(childWorld, 'autoconsent must not initialize in child frames')
  t.false(iframeEval, 'eval from child frame must not execute in main frame')
})

const GHOSTERY_DOM_SELECTORS = [
  '[id]:not(html):not(body),[class]:not(html):not(body),[href]:not(html):not(body)',
  'iframe[src],iframe[href]'
]

const cosmeticFixture = port => `<html><head><script>
  window.__foreignCalls = []
  const record = (api, detail) => {
    const frames = (new Error().stack || '').split('\\n').slice(3)
    if (!frames.some(frame => frame.includes(location.origin))) {
      window.__foreignCalls.push({ api, detail: String(detail), stack: frames.join('\\n') })
    }
  }
  const hookMethod = (proto, name) => {
    const original = proto[name]
    proto[name] = function (detail) {
      record(name, detail)
      return original.apply(this, arguments)
    }
  }
  const hookGetter = (proto, name) => {
    const descriptor = Object.getOwnPropertyDescriptor(proto, name)
    Object.defineProperty(proto, name, {
      ...descriptor,
      get () {
        record(name, '')
        return descriptor.get.call(this)
      }
    })
  }
  hookMethod(Document.prototype, 'querySelectorAll')
  hookMethod(Element.prototype, 'querySelectorAll')
  hookMethod(Element.prototype, 'getAttribute')
  hookGetter(Element.prototype, 'classList')
  hookGetter(Node.prototype, 'nodeName')
  hookGetter(Document.prototype, 'documentElement')
</script></head><body>
  <div id="content-box">content</div>
  <div id="browserless-test-ad">ad banner</div>
  <div class="browserless-test-ad">ad slot</div>
  <a href="/somewhere">link</a>
  <iframe id="ad-frame" src="http://framed-ad.localhost:${port}/frame"></iframe>
</body></html>`

const getCosmeticUrl = async t => {
  const frameRequests = []
  const url = new URL(
    await runServer(t, ({ req, res }) => {
      res.setHeader('content-type', 'text/html')
      if (req.url === '/frame') {
        frameRequests.push(req.headers.host)
        return res.end('<html><body>framed ad</body></html>')
      }
      res.end(cosmeticFixture(req.headers.host.split(':')[1]))
    })
  )
  url.hostname = 'ghostery.localhost'
  return { url: url.toString(), frameRequests }
}

const isGhosteryScan = ({ api, detail, stack }) =>
  stack.includes('extractFeaturesFromDOM') ||
  (api === 'querySelectorAll' && GHOSTERY_DOM_SELECTORS.includes(detail))

const waitForHidden = async (page, id) => {
  for (let attempts = 0; attempts < 100; attempts++) {
    const hidden = await page
      .evaluate(id => window.getComputedStyle(document.getElementById(id)).display === 'none', id)
      .catch(() => false)
    if (hidden) return true
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  return false
}

test('cosmetic filters from DOM features still hide elements and remove blocked iframes', async t => {
  const browserless = await getBrowserContext(t)
  const { url, frameRequests } = await getCosmeticUrl(t)

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, { url })
    const adBannerHidden = await waitForHidden(page, 'browserless-test-ad')
    return page.evaluate(
      adBannerHidden => ({
        adBannerHidden,
        adSlotHidden:
          window.getComputedStyle(document.getElementsByClassName('browserless-test-ad')[0])
            .display === 'none',
        contentHidden:
          window.getComputedStyle(document.getElementById('content-box')).display === 'none',
        adFramePresent: !!document.getElementById('ad-frame')
      }),
      adBannerHidden
    )
  })

  const result = await run()

  t.true(frameRequests.length > 0, 'the blocked iframe must have started loading locally')
  t.true(frameRequests.every(host => host.startsWith('framed-ad.localhost:')))
  t.deepEqual(result, {
    adBannerHidden: true,
    adSlotHidden: true,
    contentHidden: false,
    adFramePresent: false
  })
})

const consentFrameFixture = port => `<!DOCTYPE html><html><body>
  <iframe id="consent-frame" src="http://framed-ad.localhost:${port}/frame"></iframe>
<script>
  const RETRIES = 10
  const SPIN_GUARD = 1000
  const frame = document.getElementById('consent-frame')
  let attempts = 0
  const ask = (retry = 0) => {
    attempts += 1
    if (attempts > SPIN_GUARD || retry >= RETRIES) return Promise.resolve(attempts)
    return new Promise((resolve, reject) => {
      setTimeout(() => reject(retry), 0)
      frame.contentWindow.postMessage('consent?', '*')
    }).catch(reason => ask(reason + 1))
  }
  window.askConsentFrame = ask
</script></body></html>`

const getConsentFrameUrl = async t => {
  const url = new URL(
    await runServer(t, ({ req, res }) => {
      res.setHeader('content-type', 'text/html')
      if (req.url === '/frame') return res.end('<html><body>consent storage</body></html>')
      res.end(consentFrameFixture(req.headers.host.split(':')[1]))
    })
  )
  url.hostname = 'ghostery.localhost'
  return url.toString()
}

test('`hideBlockedFrames` hides a blocked iframe its page still talks to', async t => {
  const browserless = await getBrowserContext(t)
  const url = await getConsentFrameUrl(t)

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, { url, hideBlockedFrames: true })
    await page.waitForFunction(() => {
      const frame = document.getElementById('consent-frame')
      return !frame || window.getComputedStyle(frame).display === 'none'
    })
    return page.evaluate(async () => ({
      attempts: await window.askConsentFrame(),
      framePresent: !!document.getElementById('consent-frame')
    }))
  })

  t.deepEqual(await run(), { attempts: 11, framePresent: true })
})

const getBlockedFramesUrl = async (t, { csp } = {}) => {
  const adRequests = []
  const url = new URL(
    await runServer(t, ({ req, res }) => {
      res.setHeader('content-type', 'text/html')
      if (csp) res.setHeader('content-security-policy', csp)
      const { host } = req.headers
      const port = host.split(':')[1]
      if (host.startsWith('framed-ad.localhost')) {
        adRequests.push(req.url)
        return res.end('<html><body>ad</body></html>')
      }
      if (req.url === '/redirect') {
        res.writeHead(302, { location: `http://framed-ad.localhost:${port}/redirected` })
        return res.end()
      }
      if (req.url === '/nested') {
        return res.end(`<html><body><script>
          const frame = document.body.appendChild(document.createElement('iframe'))
          frame.src = 'http://framed-ad.localhost:${port}/nested-ad'
          setInterval(() => parent.postMessage(getComputedStyle(frame).display, '*'), 100)
        </script>`)
      }
      if (req.url === '/allowed') {
        return res.end(`<html><body><img src="http://framed-ad.localhost:${port}/pixel">`)
      }
      const ad = `http://framed-ad.localhost:${port}`
      res.end(`<!DOCTYPE html><html><body>
        <script>addEventListener('message', ({ data }) => { window.nestedDisplay = data })</script>
        <script>
          document.head.remove()
          const own = new CSSStyleSheet()
          own.replaceSync('body { color: rgb(1, 2, 3) }')
          document.adoptedStyleSheets = [new CSSStyleSheet(), own]
        </script>
        <iframe id="static" src="${ad}/static"></iframe>
        <iframe id="forced" style="display: block !important" src="${ad}/forced"></iframe>
        <iframe id="both" src="about:blank" href="${ad}/linked"></iframe>
        <iframe id="restyled" src="${ad}/restyled"></iframe>
        <iframe id="lazy" loading="lazy" style="margin-top: 20000px" src="${ad}/lazy"></iframe>
        <iframe id="linked" href="${ad}/linked"></iframe>
        <iframe id="empty" src=""></iframe>
        <iframe id="allowed" src="/allowed"></iframe>
        <iframe id="redirected" src="/redirect"></iframe>
        <object id="object" data="${ad}/object" type="text/html"></object>
        <iframe id="cross-site" src="http://other.localhost:${port}/nested"></iframe>
        <div id="host"></div>
        <script>
          const add = (id, parent = document.body) =>
            parent.appendChild(Object.assign(document.createElement('iframe'), { id }))
          const shadow = document.getElementById('host').attachShadow({ mode: 'open' })
          window.addLateFrames = () => {
            add('late').src = '${ad}/late'
            const deferred = add('deferred')
            setTimeout(() => { deferred.src = '${ad}/deferred' }, 100)
            add('shadowed', shadow).src = '${ad}/shadowed'
          }
          window.findFrame = id => document.getElementById(id) || shadow.getElementById(id)
        </script></body></html>`)
    })
  )
  url.hostname = 'ghostery.localhost'
  return { url: url.toString(), adRequests }
}

const EARLY_FRAMES = [
  'static',
  'forced',
  'both',
  'restyled',
  'lazy',
  'linked',
  'redirected',
  'object'
]

const LATE_FRAMES = ['late', 'deferred', 'shadowed']

const getFrameDisplays = (page, ids) =>
  page.evaluate(
    ids =>
      Object.fromEntries(
        ids.map(id => {
          const frame = window.findFrame(id)
          return [id, frame ? window.getComputedStyle(frame).display : 'removed']
        })
      ),
    ids
  )

const waitForFrameDisplays = async (page, ids, display) => {
  const expected = Object.fromEntries(ids.map(id => [id, display]))
  let displays
  for (let attempts = 0; attempts < 50; attempts++) {
    displays = await getFrameDisplays(page, ids)
    if (ids.every(id => displays[id] === display)) break
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  return { displays, expected }
}

test('`hideBlockedFrames` hides blocked iframes without requesting them', async t => {
  const browserless = await getBrowserContext(t)
  const { url, adRequests } = await getBlockedFramesUrl(t)

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, { url, hideBlockedFrames: true })
    const early = await waitForFrameDisplays(page, EARLY_FRAMES, 'none')
    await page.evaluate(() => window.addLateFrames())
    const late = await waitForFrameDisplays(page, LATE_FRAMES, 'none')
    await page.waitForFunction(() => window.nestedDisplay === 'none')
    await page.evaluate(
      ids => {
        for (const id of ids) window.findFrame(id).setAttribute('style', 'display: block')
      },
      ['restyled', 'shadowed']
    )
    return {
      early,
      late,
      restyled: await getFrameDisplays(page, ['restyled', 'shadowed']),
      allowed: await getFrameDisplays(page, ['allowed', 'empty']),
      forced: await page.evaluate(async () => {
        const frame = window.findFrame('static')
        const displays = []
        const nextTask = () => new Promise(resolve => setTimeout(resolve, 0))
        for (let write = 0; write < 11; write++) {
          frame.style.color = `rgb(${write}, 0, 0)`
          await nextTask()
        }
        for (let write = 0; write < 11; write++) {
          frame.style.display = 'block'
          await nextTask()
        }
        for (let write = 0; write < 11; write++) {
          frame.style.setProperty('display', 'block', 'important')
          await nextTask()
          displays.push(window.getComputedStyle(frame).display)
        }
        return displays
      }),
      rehiddenClone: await page.evaluate(async () => {
        const clone = window.findFrame('forced').cloneNode()
        clone.id = 'clone'
        document.body.appendChild(clone)
        let rehidden = 0
        for (let attempts = 0; attempts < 50 && rehidden < 2; attempts++) {
          clone.style.setProperty('display', 'block', 'important')
          await new Promise(resolve => setTimeout(resolve, 100))
          rehidden = window.getComputedStyle(clone).display === 'none' ? rehidden + 1 : 0
        }
        return rehidden
      }),
      color: await page.evaluate(() => window.getComputedStyle(document.body).color),
      sheets: await page.evaluate(() => ({
        page: document.adoptedStyleSheets.length,
        shadow: document.getElementById('host').shadowRoot.adoptedStyleSheets.length,
        allowedFrame: document.getElementById('allowed').contentDocument.adoptedStyleSheets.length
      }))
    }
  })

  const { early, late, restyled, allowed, forced, rehiddenClone, color, sheets } = await run()

  t.deepEqual(early.displays, early.expected)
  t.deepEqual(late.displays, late.expected)
  t.deepEqual(restyled, { restyled: 'none', shadowed: 'none' })
  t.deepEqual(allowed, { allowed: 'inline', empty: 'inline' })
  t.deepEqual(forced, [...Array(10).fill('none'), 'block'])
  t.is(rehiddenClone, 2)
  t.is(color, 'rgb(1, 2, 3)')
  t.deepEqual(sheets, { page: 3, shadow: 1, allowedFrame: 0 })
  t.deepEqual(adRequests, ['/pixel'])
})

test('`hideBlockedFrames` hides blocked iframes on a page whose CSP forbids styles', async t => {
  const browserless = await getBrowserContext(t)
  const { url } = await getBlockedFramesUrl(t, { csp: "style-src 'none'" })

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, { url, hideBlockedFrames: true })
    const hidden = await waitForFrameDisplays(page, ['static'], 'none')
    await page.evaluate(() => {
      window.findFrame('static').style.display = 'block'
    })
    return { hidden, restyled: await getFrameDisplays(page, ['static']) }
  })

  const { hidden, restyled } = await run()

  t.deepEqual(hidden.displays, hidden.expected)
  t.deepEqual(restyled, { static: 'none' })
})

test('`hideBlockedFrames` only applies to the goto that asks for it', async t => {
  const browserless = await getBrowserContext(t)
  const hiding = await getBlockedFramesUrl(t)
  const removing = await getBlockedFramesUrl(t)

  const visit =
    (page, goto, { url }, hideBlockedFrames, display) =>
      async () => {
        await goto(page, { url, hideBlockedFrames })
        return (await waitForFrameDisplays(page, ['static'], display)).displays.static
      }

  const hidingPage = browserless.withPage((page, goto) => async () => {
    const first = await visit(page, goto, hiding, true, 'none')()
    const second = await visit(page, goto, removing, false, 'removed')()
    return [first, second]
  })
  const otherPage = browserless.withPage((page, goto) =>
    visit(page, goto, removing, false, 'removed')
  )

  const [reused, concurrent] = await Promise.all([hidingPage(), otherPage()])

  t.deepEqual(reused, ['none', 'removed'])
  t.is(concurrent, 'removed')
  t.false(hiding.adRequests.includes('/static'))
  t.is(removing.adRequests.filter(path => path === '/static').length, 2)
})

test('`hideBlockedFrames` still navigates to a blocked address', async t => {
  const browserless = await getBrowserContext(t)
  const { url, adRequests } = await getBlockedFramesUrl(t)

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, { url: url.replace('ghostery', 'framed-ad'), hideBlockedFrames: true })
    return page.evaluate(() => document.body.textContent)
  })

  t.is(await run(), 'ad')
  t.true(adRequests.includes('/'))
})

test('the frame document hook releases the element handle it adopts', async t => {
  const browserless = await getBrowserContext(t)
  const url = await getUrl(t)

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, { url, hideBlockedFrames: true })
    return new Promise(resolve => {
      const parent = {
        url: () => url,
        parentFrame: () => null,
        _client: () => ({ send: async () => ({ backendNodeId: 1 }) }),
        isolatedRealm: () => ({
          adoptBackendNode: async () => ({ dispose: async () => resolve('disposed') }),
          evaluate: () => Promise.reject(new Error('Execution context was destroyed'))
        })
      }
      testEngine.onRequest({
        url: () => 'http://framed-ad.localhost/frame',
        resourceType: () => 'document',
        isInterceptResolutionHandled: () => false,
        abort: () => {},
        frame: () => ({ page: () => page, parentFrame: () => parent })
      })
    })
  })

  t.is(await run(), 'disposed')
})

test('the frame document hook leaves handled and frameless requests to the engine', async t => {
  const browserless = await getBrowserContext(t)
  const url = await getUrl(t)
  const aborted = []
  const calls = []
  let page

  const run = browserless.withPage((currentPage, goto) => async () => {
    page = currentPage
    await goto(page, { url, hideBlockedFrames: true })

    const request = ({ handled = false, frame }) => ({
      url: () => 'http://framed-ad.localhost/frame',
      resourceType: () => 'document',
      isInterceptResolutionHandled: () => handled,
      continueRequestOverrides: () => ({}),
      continue: () => {},
      abort: (...args) => {
        calls.push('abort')
        aborted.push(args)
      },
      frame: () => frame
    })
    const childOf = parent => ({ url: () => url, page: () => page, parentFrame: () => parent })
    const detachedParent = {
      url: () => '',
      parentFrame: () => ({ url: () => url, parentFrame: () => null }),
      _client: () => ({
        send: method => {
          calls.push(method)
          return Promise.reject(new Error('Target closed'))
        }
      })
    }

    testEngine.onRequest(request({ handled: true, frame: childOf(detachedParent) }))
    testEngine.onRequest(request({ frame: null }))
    const skipped = aborted.length

    testEngine.onRequest({
      ...request({ frame: childOf(detachedParent) }),
      url: () => 'http://partner-ad.localhost/frame'
    })
    const thirdParty = aborted.splice(0).length

    let evaluations = 0
    await testEngine.removeBlockedFrames({
      page: () => page,
      url: () => url,
      parentFrame: () => null,
      evaluate: async () => {
        evaluations += 1
        return []
      }
    })

    testEngine.setRequestInterceptionPriority(7)
    testEngine.onRequest(request({ frame: childOf(detachedParent) }))
    testEngine.priority = undefined
    await new Promise(resolve => setImmediate(resolve))
    return { skipped, thirdParty, evaluations }
  })

  t.deepEqual(await run(), { skipped: 0, thirdParty: 1, evaluations: 1 })
  t.deepEqual(aborted, [['blockedbyclient', 7]])
  t.deepEqual(calls.slice(-2), ['DOM.getFrameOwner', 'abort'])
})

const ghosteryScansStayIsolated = async (t, hideBlockedFrames) => {
  const browserless = await getBrowserContext(t)
  const { url } = await getCosmeticUrl(t)

  const run = browserless.withPage((page, goto) => async () => {
    await goto(page, { url, hideBlockedFrames })
    const adBannerHidden = await waitForHidden(page, 'browserless-test-ad')
    if (hideBlockedFrames) t.true(await waitForHidden(page, 'ad-frame'))
    const foreignCalls = await page.evaluate(() => window.__foreignCalls)
    return { adBannerHidden, foreignCalls }
  })

  const { adBannerHidden, foreignCalls } = await run()

  t.true(adBannerHidden, 'DOM features must have been scanned')
  t.deepEqual(
    [...new Set(foreignCalls.filter(isGhosteryScan).map(({ api, detail }) => `${api} ${detail}`))],
    []
  )
}

test('ghostery DOM scans do not run in the page main world', ghosteryScansStayIsolated, false)

test(
  'ghostery DOM scans do not run in the page main world with `hideBlockedFrames`',
  ghosteryScansStayIsolated,
  true
)

test('`disableAdblock` removes blocker listeners and keeps request interception enabled', async t => {
  const url = await getUrl(t)
  const browserless = await getBrowserContext(t)

  const run = browserless.withPage((page, goto) => async () => {
    const interceptionCalls = []
    const originalSetRequestInterception = page.setRequestInterception.bind(page)
    page.setRequestInterception = enabled => {
      interceptionCalls.push(enabled)
      return originalSetRequestInterception(enabled)
    }

    await goto(page, { url, adblock: true })

    const listenersBeforeDisable = {
      request: page.listenerCount('request'),
      frameattached: page.listenerCount('frameattached'),
      domcontentloaded: page.listenerCount('domcontentloaded')
    }

    await page.disableAdblock()
    const listenersAfterDisable = {
      request: page.listenerCount('request'),
      frameattached: page.listenerCount('frameattached'),
      domcontentloaded: page.listenerCount('domcontentloaded')
    }
    await page.disableAdblock()

    return { interceptionCalls, listenersBeforeDisable, listenersAfterDisable }
  })

  const { interceptionCalls, listenersBeforeDisable, listenersAfterDisable } = await run()

  t.true(interceptionCalls.includes(true))
  t.false(interceptionCalls.includes(false))

  t.true(listenersAfterDisable.request < listenersBeforeDisable.request)
  t.true(listenersAfterDisable.frameattached <= listenersBeforeDisable.frameattached)
  t.true(listenersAfterDisable.domcontentloaded <= listenersBeforeDisable.domcontentloaded)
})
