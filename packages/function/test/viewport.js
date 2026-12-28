'use strict'

const { getBrowser, runServer } = require('@browserless/test')
const { default: test } = require('ava')
const net = require('node:net')

const browserlessFunction = require('..')()

const browserless = getBrowser()

const HTML =
  '<!doctype html><meta name="viewport" content="width=device-width"><title>viewport</title>'

const serve = async t => {
  let documents = 0
  const url = await runServer(t, ({ req, res }) => {
    if (req.url === '/') documents++
    res.setHeader('content-type', 'text/html')
    res.end(HTML)
  })
  return { url, documentsServed: () => documents }
}

const MOBILE_VIEWPORT = {
  width: 390,
  height: 844,
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true
}

const openPage = async (t, url, viewport) => {
  const context = await browserless.createContext()
  t.teardown(() => context.destroyContext())
  const page = await context.page('viewport')
  await page.setViewport(viewport)
  await page.goto(url)
  return page
}

const runWithPage = (url, code, supplied) =>
  browserlessFunction(code, { getPage: async () => supplied, timeout: 120000 })(url)

const READ_SCREEN = '({ innerWidth, width: screen.width, height: screen.height })'

const run = (url, code, gotoOpts) =>
  browserlessFunction(code, {
    getBrowserless: () => browserless,
    timeout: 120000,
    gotoOpts
  })(url)

const answerTargetInfo = (page, answer) => {
  const client = page._client()
  const send = client.send.bind(client)
  client.send = (method, ...args) =>
    method === 'Target.getTargetInfo' ? answer() : send(method, ...args)
}

const withoutTargetId = {
  createContext: async opts => {
    const context = await browserless.createContext(opts)
    const withPage = fn =>
      context.withPage((page, goto) => {
        answerTargetInfo(page, () => Promise.reject(new Error('target id unavailable')))
        return fn(page, goto)
      })
    return { ...context, withPage }
  }
}

const READ_PAGE = `async ({ page, device }) => {
  const window = await page.evaluate(() => ({
    width: innerWidth,
    height: innerHeight,
    scale: devicePixelRatio,
    touch: navigator.maxTouchPoints > 0
  }))
  return { window, viewport: page.viewport(), device: device && device.viewport }
}`

test('a function runs in the viewport the page was opened with', async t => {
  const { url } = await serve(t)
  const { value } = await run(url, READ_PAGE, { viewport: { width: 500, height: 700 } })
  t.is(value.window.width, 500)
  t.is(value.window.height, 700)
  t.is(value.viewport.width, 500)
  t.is(value.viewport.height, 700)
})

test('without a viewport a function runs in the one of the default device', async t => {
  const { url } = await serve(t)
  const { value } = await run(url, READ_PAGE)
  t.is(value.window.width, value.device.width)
  t.is(value.window.height, value.device.height)
  t.is(value.window.scale, value.device.deviceScaleFactor)
  t.deepEqual(value.viewport, value.device)
})

test('a mobile device keeps its emulation and the page is not loaded again', async t => {
  const { url, documentsServed } = await serve(t)
  const { value } = await run(url, READ_PAGE, { device: 'iPhone 13' })
  t.is(value.window.width, 390)
  t.is(value.window.scale, 3)
  t.true(value.window.touch)
  t.true(value.viewport.isMobile)
  t.deepEqual(value.viewport, value.device)
  t.is(documentsServed(), 1)
})

test('a function can still change the viewport of a mobile page', async t => {
  const { url } = await serve(t)
  const { value } = await run(
    url,
    `async ({ page }) => {
      await page.setViewport({ width: 333, height: 444 })
      return { width: await page.evaluate(() => innerWidth), viewport: page.viewport() }
    }`,
    { device: 'iPhone 13' }
  )
  t.deepEqual(value, { width: 333, viewport: { width: 333, height: 444 } })
})

test('a page the function opens takes the same viewport', async t => {
  const { url } = await serve(t)
  const { value } = await run(
    url,
    `async ({ page }) => {
      const opened = await page.browser().newPage()
      const width = await opened.evaluate(() => innerWidth)
      const viewport = opened.viewport()
      await opened.close()
      return { width, viewport }
    }`,
    { viewport: { width: 500, height: 700 } }
  )
  t.is(value.width, 500)
  t.is(value.viewport.width, 500)
})

test('a page the function opens takes the emulation of a mobile page', async t => {
  const { url } = await serve(t)
  const { value } = await run(
    url,
    `async ({ page }) => {
      const read = async opened => {
        const touch = await opened.evaluate(() => navigator.maxTouchPoints > 0)
        const viewport = opened.viewport()
        await opened.close()
        return { touch, isSameViewport: JSON.stringify(viewport) === JSON.stringify(page.viewport()) }
      }
      const popup = new Promise(resolve => page.once('popup', resolve))
      await page.evaluate(() => { window.open('about:blank') })
      return [await read(await page.browser().newPage()), await read(await popup)]
    }`,
    { device: 'iPhone 13' }
  )
  const expected = { touch: true, isSameViewport: true }
  t.deepEqual(value, [expected, expected])
})

test('resizing a mobile page does not load it again', async t => {
  const { url, documentsServed } = await serve(t)
  const { value } = await run(
    url,
    `async ({ page }) => {
      await page.setViewport({ ...page.viewport(), width: 500 })
      await page.screenshot({ fullPage: true, captureBeyondViewport: false })
      return { width: await page.evaluate(() => innerWidth), viewport: page.viewport() }
    }`,
    { device: 'iPhone 13' }
  )
  t.is(value.width, 500)
  t.is(value.viewport.width, 500)
  t.is(documentsServed(), 1)
})

for (const [name, viewport] of [
  ['desktop', { width: 500, height: 700 }],
  ['mobile', MOBILE_VIEWPORT]
]) {
  test(`a function can clear the viewport of a ${name} page`, async t => {
    const { url } = await serve(t)
    const { value } = await run(
      url,
      `async ({ page }) => {
        const before = await page.evaluate('innerWidth')
        const scale = await page.evaluate('devicePixelRatio')
        await page.setViewport(null)
        await page.waitForFunction(scale => devicePixelRatio !== scale, { timeout: 5000 }, scale)
        await page.setViewport(null)
        return { before, viewport: page.viewport() }
      }`,
      { viewport }
    )
    t.deepEqual(value, { before: viewport.width, viewport: null })
  })
}

test('the screen of a page is the same inside the function and after it', async t => {
  const context = await browserless.createContext()
  t.teardown(() => context.destroyContext())
  const { url } = await serve(t)
  await context.withPage((page, goto) => async () => {
    const { device } = await goto(page, { url })
    const before = await page.evaluate(READ_SCREEN)
    const { value } = await runWithPage(url, `({ page }) => page.evaluate('${READ_SCREEN}')`, {
      page,
      device
    })
    t.deepEqual(value, before)
    t.deepEqual(await page.evaluate(READ_SCREEN), before)
  })()
})

for (const [name, viewport] of [
  ['mobile and touch', MOBILE_VIEWPORT],
  ['touch only', { width: 700, height: 844, hasTouch: true }],
  ['mobile only', { width: 390, height: 844, isMobile: true }]
]) {
  test(`a supplied page keeps its viewport: ${name}`, async t => {
    const { url, documentsServed } = await serve(t)
    const page = await openPage(t, url, viewport)
    const { value } = await runWithPage(url, READ_PAGE, { page })
    t.is(value.window.width, viewport.width)
    t.deepEqual(value.viewport, viewport)
    t.is(documentsServed(), 1)
  })
}

for (const [name, deviceViewport] of [
  ['another size', { width: 1280, height: 800 }],
  ['a mobile one', MOBILE_VIEWPORT],
  ['none', undefined]
]) {
  test(`the viewport is the one of the page when the device names ${name}`, async t => {
    const { url } = await serve(t)
    const viewport = { width: 500, height: 700 }
    const page = await openPage(t, url, viewport)
    const device = { userAgent: 'custom', viewport: deviceViewport }
    const { value } = await runWithPage(url, READ_PAGE, { page, device })
    t.is(value.window.width, 500)
    t.false(value.window.touch)
    t.deepEqual(value.viewport, viewport)
    t.deepEqual(value.device, deviceViewport)
  })
}

test('a page without a viewport is left without one', async t => {
  const { url } = await serve(t)
  const page = await openPage(t, url, null)
  const width = await page.evaluate('innerWidth')
  const { value } = await runWithPage(url, READ_PAGE, { page })
  t.is(value.viewport, null)
  t.is(value.window.width, width)
})

test('a page that cannot tell its viewport keeps its emulation', async t => {
  const { url } = await serve(t)
  const page = await openPage(t, url, { width: 500, height: 700 })
  page.viewport = undefined
  const { value } = await runWithPage(url, READ_PAGE, { page })
  t.is(value.window.width, 500)
  t.is(value.viewport, null)
})

test('a page found by scanning the browser keeps its emulation', async t => {
  const { url, documentsServed } = await serve(t)
  const browser = await browserless.browser()
  t.is((await browser.pages()).length, 0)
  const { value, profiling } = await browserlessFunction(READ_PAGE, {
    getBrowserless: () => withoutTargetId,
    timeout: 120000,
    gotoOpts: { device: 'iPhone 13' }
  })(url)
  t.is(value.window.width, 390)
  t.deepEqual(value.viewport, value.device)
  t.is(documentsServed(), 1)
  t.false('resolve' in profiling.phases)
})

test('a function can load a mobile page again', async t => {
  const { url, documentsServed } = await serve(t)
  await run(url, 'async ({ page }) => { await page.reload() }', { device: 'iPhone 13' })
  t.is(documentsServed(), 2)
})

for (const device of ['Macbook Pro 13', 'iPhone 13']) {
  test(`the last of two overlapping viewport changes wins: ${device}`, async t => {
    const { url } = await serve(t)
    const { value } = await run(
      url,
      `async ({ page }) => {
        const next = { width: 333, height: 444 }
        const read = async () => [await page.evaluate('innerWidth'), page.viewport()]
        await Promise.all([page.setViewport(null), page.setViewport(next)])
        const resized = await read()
        await Promise.all([page.setViewport(next), page.setViewport(null)])
        await page.waitForFunction('innerWidth !== 333', { timeout: 5000 })
        const cleared = page.viewport()
        const mobile = { width: 390, height: 844, isMobile: true, hasTouch: true }
        await Promise.all([mobile, null, next, mobile, next].map(viewport => page.setViewport(viewport)))
        return { resized, cleared, last: await read() }
      }`,
      { device }
    )
    t.deepEqual(value.resized, [333, { width: 333, height: 444 }])
    t.is(value.cleared, null)
    t.deepEqual(value.last, [333, { width: 333, height: 444 }])
  })
}

test('a viewport change that fails does not stop the next one', async t => {
  const { url } = await serve(t)
  const { value } = await run(
    url,
    `async ({ page }) => {
      const failed = await page.setViewport({ width: 'wide', height: 1 }).then(() => false, () => true)
      await page.setViewport({ width: 333, height: 444 })
      return { failed, width: await page.evaluate('innerWidth') }
    }`
  )
  t.deepEqual(value, { failed: true, width: 333 })
})

test('another open page is left as it is', async t => {
  const { url } = await serve(t)
  const { url: otherUrl, documentsServed } = await serve(t)
  const other = await openPage(t, otherUrl, { width: 700, height: 500 })
  const { value } = await browserlessFunction(
    `async ({ page, otherUrl }) => {
      const pages = await page.browser().pages()
      const other = pages.find(candidate => candidate.url() === otherUrl)
      const read = async () => [await other.evaluate('innerWidth'), other.viewport()]
      const before = await read()
      await other.setViewport({ width: 333, height: 444 })
      return { before, after: await read(), own: page.viewport().width }
    }`,
    {
      getBrowserless: () => browserless,
      timeout: 120000,
      gotoOpts: { device: 'iPhone 13' }
    }
  )(url, { otherUrl: other.url() })
  t.deepEqual(value, {
    before: [700, null],
    after: [333, { width: 333, height: 444 }],
    own: 390
  })
  t.is(documentsServed(), 1)
})

test('a function without a viewport can set the one of another open page', async t => {
  const { url } = await serve(t)
  const { url: otherUrl } = await serve(t)
  const page = await openPage(t, url, null)
  const other = await openPage(t, otherUrl, { width: 700, height: 500 })
  const { value } = await browserlessFunction(
    `async ({ page, otherUrl }) => {
      const pages = await page.browser().pages()
      const other = pages.find(candidate => candidate.url() === otherUrl)
      await other.setViewport({ width: 333, height: 444 })
      return [await other.evaluate('innerWidth'), other.viewport()]
    }`,
    { getPage: async () => ({ page }), timeout: 120000 }
  )(url, { otherUrl: other.url() })
  t.deepEqual(value, [333, { width: 333, height: 444 }])
})

test('a viewport changed by its owner after the call is not applied', async t => {
  const { url } = await serve(t)
  const { value } = await run(
    url,
    `async ({ page }) => {
      const viewport = { width: 333, height: 444 }
      const change = page.setViewport(viewport)
      viewport.width = 500
      await change
      return [await page.evaluate('innerWidth'), page.viewport()]
    }`
  )
  t.deepEqual(value, [333, { width: 333, height: 444 }])
})

const DESKTOP_VIEWPORT = { width: 500, height: 700, deviceScaleFactor: 2 }

const PAGE_HEIGHT = 3000

const serveTallPage = async t => {
  let documents = 0
  const url = await runServer(t, ({ req, res }) => {
    if (req.url === '/') documents++
    res.setHeader('content-type', 'text/html')
    res.end(
      `${HTML}<style>body{margin:0;height:${PAGE_HEIGHT}px}h1{margin:0;width:50px;height:40px}</style><h1></h1>`
    )
  })
  return { url, documentsServed: () => documents }
}

const READ_WINDOW = `({
  width: innerWidth,
  height: innerHeight,
  scale: devicePixelRatio,
  touch: navigator.maxTouchPoints > 0,
  screen: [screen.width, screen.height],
  orientation: [screen.orientation.type, screen.orientation.angle]
})`

const READ_SIZE = 'png => [Buffer.from(png).readUInt32BE(16), Buffer.from(png).readUInt32BE(20)]'

const withOpenedPage = async (t, viewport, run) => {
  const context = await browserless.createContext()
  t.teardown(() => context.destroyContext())
  const { url, documentsServed } = await serveTallPage(t)
  await context.withPage((page, goto) => async () => {
    const { device } = await goto(page, { url, viewport })
    const before = await page.evaluate(READ_WINDOW)
    const documents = documentsServed()
    await run({ url, page, device, before })
    t.deepEqual(await page.evaluate(READ_WINDOW), before)
    t.is(documentsServed(), documents)
  })()
}

for (const [name, viewport] of [
  ['desktop', DESKTOP_VIEWPORT],
  ['mobile', MOBILE_VIEWPORT],
  ['landscape', { ...MOBILE_VIEWPORT, width: 844, height: 390, isLandscape: true }]
]) {
  test(`a function captures at the scale of a ${name} page, which stays as it was`, async t => {
    await withOpenedPage(t, viewport, async ({ url, page, device, before }) => {
      const { value } = await runWithPage(
        url,
        `async ({ page }) => {
          const size = ${READ_SIZE}
          return {
            view: size(await page.screenshot()),
            withinViewport: size(await page.screenshot({ captureBeyondViewport: false })),
            fullPage: size(await page.screenshot({ fullPage: true })),
            clip: size(await page.screenshot({ clip: { x: 0, y: 0, width: 100, height: 60 } })),
            element: size(await (await page.$('h1')).screenshot()),
            window: await page.evaluate('${READ_WINDOW.replace(/\n\s*/g, ' ')}')
          }
        }`,
        { page, device }
      )
      const scaled = (...size) => size.map(length => length * viewport.deviceScaleFactor)
      t.deepEqual(value, {
        view: scaled(viewport.width, viewport.height),
        withinViewport: scaled(viewport.width, viewport.height),
        fullPage: scaled(viewport.width, PAGE_HEIGHT),
        clip: scaled(100, 60),
        element: scaled(50, 40),
        window: before
      })
    })
  })

  test(`a ${name} page is as it was after a function changes its viewport`, async t => {
    await withOpenedPage(t, viewport, async ({ url, page, device }) => {
      const { value } = await runWithPage(
        url,
        `async ({ page }) => {
          await page.setViewport({ ...page.viewport(), width: 333, height: 444, deviceScaleFactor: 1 })
          return (${READ_SIZE})(await page.screenshot())
        }`,
        { page, device }
      )
      t.deepEqual(value, [333, 444])
    })
  })
}

test('a page is as it was after a function that captures it fails', async t => {
  await withOpenedPage(t, DESKTOP_VIEWPORT, async ({ url, page, device }) => {
    const { isFulfilled } = await runWithPage(
      url,
      `async ({ page }) => {
        await page.screenshot({ fullPage: true })
        throw new Error('failed after the capture')
      }`,
      { page, device }
    )
    t.false(isFulfilled)
  })
})

for (const [name, code] of [
  [
    'a viewport change that fails',
    "await page.setViewport({ width: 'wide', height: 1 }).catch(() => {})"
  ],
  [
    'its screen cannot be read',
    "page.mainFrame().isolatedRealm().evaluate = async () => { throw new Error('no context') }"
  ]
]) {
  test(`a function captures at the scale of the page after ${name}`, async t => {
    await withOpenedPage(t, DESKTOP_VIEWPORT, async ({ url, page, device }) => {
      const { value } = await runWithPage(
        url,
        `async ({ page }) => { ${code}; return (${READ_SIZE})(await page.screenshot()) }`,
        { page, device }
      )
      t.deepEqual(value, [1000, 1400])
    })
  })
}

test('a function takes the metrics of the page over once', async t => {
  await withOpenedPage(t, DESKTOP_VIEWPORT, async ({ url, page, device }) => {
    const { value } = await runWithPage(
      url,
      `async ({ page }) => {
        const client = page._client()
        const { send } = client
        let overrides = 0
        client.send = (method, ...args) => {
          if (method === 'Emulation.setDeviceMetricsOverride') overrides++
          return send.call(client, method, ...args)
        }
        const captures = await Promise.all([page.screenshot(), page.screenshot()])
        return { overrides, sizes: captures.map(${READ_SIZE}) }
      }`,
      { page, device }
    )
    t.deepEqual(value, {
      overrides: 1,
      sizes: [
        [1000, 1400],
        [1000, 1400]
      ]
    })
  })
})

for (const [name, viewport, resized] of [
  ['desktop', DESKTOP_VIEWPORT, { width: 333, height: 444, deviceScaleFactor: 3 }],
  ['mobile', MOBILE_VIEWPORT, { ...MOBILE_VIEWPORT, width: 333, height: 444 }]
]) {
  test(`a function captures a ${name} page as its owner resized it meanwhile`, async t => {
    const { url } = await serveTallPage(t)
    const page = await openPage(t, url, viewport)
    const pending = runWithPage(
      url,
      `async ({ page }) => {
        await page.evaluate("document.title = 'started'")
        await page.waitForFunction('innerWidth === 333')
        return (${READ_SIZE})(await page.screenshot())
      }`,
      { page }
    )
    await page.waitForFunction("document.title === 'started'")
    await page.setViewport(resized)
    const { value } = await pending
    t.deepEqual(value, [999, 1332])
    t.is(await page.evaluate('innerWidth'), 333)
  })
}

for (const deviceScaleFactor of [1.1, 1.3, 2.625]) {
  test(`a function captures at scale ${deviceScaleFactor} as the owner of the page does`, async t => {
    const viewport = { width: 501, height: 703, deviceScaleFactor }
    await withOpenedPage(t, viewport, async ({ url, page, device }) => {
      const { value } = await runWithPage(
        url,
        `async ({ page }) => (${READ_SIZE})(await page.screenshot())`,
        { page, device }
      )
      const png = Buffer.from(await page.screenshot())
      t.deepEqual(value, [png.readUInt32BE(16), png.readUInt32BE(20)])
    })
  })
}

test('a function captures the screen of a mobile page with wider content', async t => {
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(`${HTML}<div style="width:1500px;height:3000px"></div>`)
  })
  const page = await openPage(t, url, MOBILE_VIEWPORT)
  t.true((await page.evaluate('innerWidth')) > MOBILE_VIEWPORT.width)
  const { value } = await runWithPage(
    url,
    `async ({ page }) => (${READ_SIZE})(await page.screenshot())`,
    { page }
  )
  t.deepEqual(value, [1170, 2532])
})

test('a capture keeps the orientation the function set', async t => {
  await withOpenedPage(t, DESKTOP_VIEWPORT, async ({ url, page, device }) => {
    const { value } = await runWithPage(
      url,
      `async ({ page }) => {
        await page.setViewport({ width: 444, height: 333, isLandscape: true })
        await page.screenshot()
        return page.evaluate('screen.orientation.type')
      }`,
      { page, device }
    )
    t.is(value, 'landscape-primary')
  })
})

test('a function that lands on another page does not emulate it', async t => {
  const { url } = await serve(t)
  const targetIsGone = {
    createContext: async opts => {
      const context = await browserless.createContext(opts)
      const withPage = fn =>
        context.withPage((page, goto) => {
          answerTargetInfo(page, async () => ({ targetInfo: { targetId: 'gone' } }))
          return fn(page, goto)
        })
      return { ...context, withPage }
    }
  }
  const { isFulfilled, profiling } = await browserlessFunction(
    'async ({ page }) => { await page.screenshot() }',
    {
      getBrowserless: () => targetIsGone,
      timeout: 120000,
      gotoOpts: { viewport: DESKTOP_VIEWPORT }
    }
  )(url)
  t.true(isFulfilled)
  t.false('release' in profiling.phases)
})

test('a capture waits for the viewport change before it', async t => {
  await withOpenedPage(t, DESKTOP_VIEWPORT, async ({ url, page, device }) => {
    const { value } = await runWithPage(
      url,
      `async ({ page }) => {
        const [, png] = await Promise.all([
          page.setViewport({ width: 333, height: 444 }),
          page.screenshot()
        ])
        return (${READ_SIZE})(png)
      }`,
      { page, device }
    )
    t.deepEqual(value, [333, 444])
  })
})

test('a function that captures nothing has no metrics to release', async t => {
  await withOpenedPage(t, DESKTOP_VIEWPORT, async ({ url, page, device }) => {
    const { isFulfilled, profiling } = await runWithPage(url, '({ page }) => page.title()', {
      page,
      device
    })
    t.true(isFulfilled)
    t.false('release' in profiling.phases)
  })
})

test('a function captures a page whose viewport has null fields', async t => {
  const { url } = await serve(t)
  const viewport = {
    width: 500,
    height: 700,
    deviceScaleFactor: null,
    isMobile: null,
    isLandscape: null
  }
  const page = await openPage(t, url, viewport)
  const { value } = await runWithPage(
    url,
    `async ({ page }) => (${READ_SIZE})(await page.screenshot())`,
    { page }
  )
  t.deepEqual(value, [500, 700])
})

for (const [name, code] of [
  ['close the page', 'page.close()'],
  ['disconnect the browser', 'page.browser().disconnect()']
]) {
  test(`a function can ${name} it captured`, async t => {
    const { url } = await serve(t)
    const page = await openPage(t, url, DESKTOP_VIEWPORT)
    const { isFulfilled } = await runWithPage(
      url,
      `async ({ page }) => { await page.screenshot(); await ${code} }`,
      { page }
    )
    t.true(isFulfilled)
  })
}

for (const [name, block] of [
  ['shows a dialog', 'alert(1)'],
  ['is busy', 'const end = Date.now() + 10000; while (Date.now() < end);']
]) {
  test(`a function that captured a page returns while the page ${name}`, async t => {
    const { url } = await serve(t)
    const page = await openPage(t, url, DESKTOP_VIEWPORT)
    const { value } = await browserlessFunction(
      `async ({ page }) => {
        await page.screenshot()
        const blocked = new Promise(resolve => page.once('console', resolve))
        page.evaluate(() => { console.log('blocked'); ${block} }).catch(() => {})
        await blocked
        return 'returned'
      }`,
      { getPage: async () => ({ page }), timeout: 8000 }
    )(url)
    t.is(value, 'returned')
  })
}

const CAPTURE_AND_EXIT = 'async ({ page }) => { await page.screenshot(); process.exit(1) }'

test('a page is as it was after the process of a function that captures it dies', async t => {
  await withOpenedPage(t, DESKTOP_VIEWPORT, async ({ url, page, device }) => {
    await t.throwsAsync(runWithPage(url, CAPTURE_AND_EXIT, { page, device }), {
      message: /exited with/
    })
  })
})

for (const [name, crash] of [
  ['throws in a timer', "setTimeout(() => { throw new Error('crashed') })"],
  ['leaves a rejection unhandled', "Promise.reject(new Error('crashed'))"]
]) {
  test(`a page is as it was after a function that captures it ${name}`, async t => {
    await withOpenedPage(t, DESKTOP_VIEWPORT, async ({ url, page, device }) => {
      const { value } = await runWithPage(
        url,
        `async ({ page }) => {
          await page.setViewport({ width: 333, height: 444 })
          await page.screenshot()
          await new Promise(() => { ${crash} })
        }`,
        { page, device }
      )
      t.is(value.message, 'crashed')
    })
  })
}

for (const [name, code, isFulfilled] of [
  ['answers', '({ page }) => page.title()', true],
  ['fails', "async ({ page }) => { await page.title(); throw new Error('failed') }", false],
  ['answers without using the page', '() => 1', true],
  ['fails without using the page', "() => { throw new Error('failed') }", false]
]) {
  test(`a page is not emulated again after a function that ${name}`, async t => {
    const { url } = await serve(t)
    const page = await openPage(t, url, DESKTOP_VIEWPORT)
    page.setViewport = async () => t.fail()
    const result = await browserlessFunction(code, {
      getPage: async () => ({ page }),
      needsBrowser: true,
      timeout: 120000
    })(url)
    t.is(result.isFulfilled, isFulfilled)
  })
}

test('a page that cannot tell its viewport keeps it when the process of a function dies', async t => {
  const { url } = await serve(t)
  const page = await openPage(t, url, DESKTOP_VIEWPORT)
  page.viewport = undefined
  await t.throwsAsync(runWithPage(url, 'async ({ page }) => process.exit(1)', { page }), {
    message: /exited with/
  })
  t.is(await page.evaluate('innerWidth'), DESKTOP_VIEWPORT.width)
})

const CLOSE_DELAY = 500

const WEBSOCKET_CLOSE_FRAME = 0x88

const relayThatClosesLate = async (t, endpoint, { latency }) => {
  const { hostname, port, pathname } = new URL(endpoint)
  const relay = net.createServer(client => {
    const browser = net.connect(Number(port), hostname)
    client.on('error', () => {})
    browser.on('error', () => {})
    client.on('data', chunk => {
      if (chunk[0] !== WEBSOCKET_CLOSE_FRAME) return setTimeout(() => browser.write(chunk), latency)
      client.end(Buffer.from([WEBSOCKET_CLOSE_FRAME, 0]))
    })
    browser.pipe(client)
    client.once('close', () => setTimeout(() => browser.destroy(), CLOSE_DELAY))
  })
  await new Promise(resolve => relay.listen(0, '127.0.0.1', resolve))
  t.teardown(() => relay.close())
  return `ws://127.0.0.1:${relay.address().port}${pathname}`
}

for (const [name, code, latency = 0] of [
  ['captures it', 'await page.screenshot()'],
  ['captures it over a slow connection', 'await page.screenshot()', 100],
  [
    'leaves viewport changes on a timer',
    `await page.screenshot()
     for (let delay = 0; delay < 200; delay += 5) {
       setTimeout(() => page.setViewport({ width: 300 + delay, height: 444 }).catch(() => {}), delay)
     }`,
    100
  ]
]) {
  test(`a page is as it was when a function that ${name} disconnects late`, async t => {
    await withOpenedPage(t, DESKTOP_VIEWPORT, async ({ url, page, device, before }) => {
      const endpoint = await relayThatClosesLate(t, page.browser().wsEndpoint(), { latency })
      page.browser = () => ({ wsEndpoint: () => endpoint })
      const { isFulfilled } = await runWithPage(url, `async ({ page }) => { ${code} }`, {
        page,
        device
      })
      t.true(isFulfilled)
      await new Promise(resolve => setTimeout(resolve, CLOSE_DELAY * 2))
      t.deepEqual(await page.evaluate(READ_WINDOW), before)
    })
  })
}
