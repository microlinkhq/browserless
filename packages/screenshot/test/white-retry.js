'use strict'

const { mkdtemp, rm } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { isDeepStrictEqual } = require('node:util')

const { default: test } = require('ava')

const createScreenshot = require('..')
const { CONTEXT_DESTROYED, createGoto, createPage, images } = require('@browserless/test/fake')

const privateFile = async (t, name) => {
  const dir = await mkdtemp(join(tmpdir(), `white-${process.pid}-`))
  t.teardown(() => rm(dir, { recursive: true, force: true }))
  return join(dir, name)
}

const sequence = shots => {
  let calls = 0
  const screenshot = async () => shots[Math.min(calls++, shots.length - 1)]
  screenshot.calls = () => calls
  return screenshot
}

const recordOptions = (shot, seen = []) => {
  const screenshot = async opts => {
    seen.push(opts)
    return shot
  }
  screenshot.seen = seen
  return screenshot
}

const TRANSPARENT = { r: 0, g: 0, b: 0, a: 0 }

const backgroundAroundCaptures = page =>
  page.sent.map(({ method, params }) => {
    if (method === 'Page.captureScreenshot') return 'capture'
    return isDeepStrictEqual(params.color, TRANSPARENT) ? 'transparent' : 'opaque'
  })

test('retries capture when navigation destroys the execution context', async t => {
  const { red } = await images()
  let calls = 0
  const page = createPage({
    screenshot: async () => {
      if (calls++ === 0) throw new Error(CONTEXT_DESTROYED)
      return red
    }
  })
  const goto = createGoto()

  const result = await createScreenshot({ goto })(page)('https://example.com', {
    codeScheme: false
  })

  t.deepEqual(result, red)
  t.is(calls, 2)
  t.is(goto.waits.length, 1)
  t.true(goto.waits.every(opts => opts.credit === false))
})

test('does not retry capture on a non-navigation error', async t => {
  const page = createPage({
    screenshot: async () => {
      throw new Error('boom')
    }
  })
  const goto = createGoto()

  await t.throwsAsync(
    createScreenshot({ goto })(page)('https://example.com', { codeScheme: false }),
    { message: 'boom' }
  )
  t.is(goto.waits.length, 0)
})

test('retries white screenshots until non-white image', async t => {
  const { white, green } = await images()
  const goto = createGoto()
  const page = createPage({ screenshot: sequence([white, white, green]) })

  const result = await createScreenshot({ goto })(page)('https://example.com', {
    codeScheme: false
  })

  t.deepEqual(result, green)
  t.is(goto.waits.length, 2)
  t.true(goto.waits.every(opts => opts.credit === false))
})

test('stops white screenshot retries after timeout', async t => {
  const { white } = await images()
  const goto = createGoto({ action: 25, waitUntilAutoDelay: 10 })
  const screenshot = sequence([white])
  const page = createPage({ screenshot })

  const result = await createScreenshot({ goto })(page)('https://example.com', {
    codeScheme: false
  })

  t.deepEqual(result, white)
  t.true(goto.waits.length >= 1)
  t.true(goto.waits.every(opts => opts.timeout > 0))
  t.is(screenshot.calls(), goto.waits.length + 1)
})

const COMPLETE_SCROLL = { hasOverflow: true, pageHeight: 5000, viewport: 800, scrolledPx: 4200 }

test('a fullPage capture hydrates once while the viewport is still white', async t => {
  const { white, red } = await images()
  const goto = createGoto({ action: 5000 })
  const page = createPage({
    screenshot: sequence([white, red]),
    pageFunctions: { scrollDocument: () => COMPLETE_SCROLL }
  })

  const result = await createScreenshot({ goto })(page)('https://example.com', {
    fullPage: true,
    codeScheme: false
  })

  t.deepEqual(result, red)
  t.is(page.evaluated.filter(name => name === 'scrollDocument').length, 1)
})

test('waits for verification interstitial to resolve before screenshot', async t => {
  const { red, green, blue } = await images()
  const verifying = {
    title: 'Verifying you are human',
    bodyText: 'Please wait while we verify that you are not a robot.',
    url: 'https://augen.pro/'
  }
  const metas = [
    verifying,
    verifying,
    { title: 'AUGEN', bodyText: 'Beyond Humanware.', url: 'https://augen.pro/' }
  ]
  const goto = createGoto({ action: 10000 })
  const screenshot = sequence([red, green, blue])
  const page = createPage({ screenshot, pageFunctions: { readPageMeta: () => metas.shift() } })

  const result = await createScreenshot({ goto })(page)('https://example.com', {
    codeScheme: false,
    isPageReady: ({ title = '', bodyText = '', url = '' } = {}) => {
      const haystack = `${title}\n${bodyText}\n${url}`.toLowerCase()
      return !haystack.includes('verifying you are human')
    }
  })

  t.deepEqual(result, blue)
  t.is(goto.waits.length, 2)
  t.is(screenshot.calls(), 3)
  t.true(goto.waits.every(opts => opts.credit === false))
})

test('a fullPage readiness probe is a cheap viewport jpeg that writes no file, the output keeps its options', async t => {
  const { red } = await images()
  const screenshot = recordOptions(red)
  const page = createPage({ screenshot })

  await createScreenshot({ goto: createGoto() })(page)('https://example.com', {
    codeScheme: false,
    fullPage: true,
    path: await privateFile(t, 'out.jpg'),
    quality: 80
  })

  const [probe, output] = screenshot.seen
  t.is(screenshot.seen.length, 2)
  t.deepEqual(probe, {
    format: 'jpeg',
    optimizeForSpeed: true,
    fromSurface: true,
    quality: 30,
    captureBeyondViewport: false
  })
  t.deepEqual(output, {
    format: 'jpeg',
    optimizeForSpeed: false,
    fromSurface: true,
    quality: 80,
    captureBeyondViewport: true
  })
})

test('a fullPage probe keeps a transparent background, which a jpeg cannot hold', async t => {
  const { red } = await images()
  const screenshot = recordOptions(red)
  const page = createPage({ screenshot })

  await createScreenshot({ goto: createGoto() })(page)('https://example.com', {
    codeScheme: false,
    fullPage: true,
    omitBackground: true,
    path: await privateFile(t, 'out.png')
  })

  t.deepEqual(screenshot.seen[0], {
    format: 'png',
    optimizeForSpeed: false,
    fromSurface: true,
    captureBeyondViewport: false
  })
  t.is(screenshot.seen[1].captureBeyondViewport, true)
  t.is(screenshot.seen[1].clip, undefined)
  t.deepEqual(backgroundAroundCaptures(page), [
    'transparent',
    'capture',
    'opaque',
    'transparent',
    'capture',
    'opaque'
  ])
})

test('a transparent fullPage probe keeps the capture options a jpeg would drop', async t => {
  const { red } = await images()
  const clip = { x: 1, y: 2, width: 3, height: 4, scale: 2 }
  const kept = {
    captureBeyondViewport: false,
    clip,
    fromSurface: false,
    optimizeForSpeed: false
  }

  for (const type of ['png', 'webp']) {
    const screenshot = recordOptions(red)

    const error = await t.throwsAsync(
      createScreenshot({ goto: createGoto() })(createPage({ screenshot }))('https://example.com', {
        codeScheme: false,
        fullPage: true,
        omitBackground: true,
        path: await privateFile(t, `out-${type}.png`),
        quality: 80,
        type,
        ...kept
      })
    )

    t.deepEqual(screenshot.seen, [
      {
        format: 'png',
        optimizeForSpeed: false,
        fromSurface: false,
        clip: { x: 1, y: 2, width: 3, height: 4, scale: 1 },
        captureBeyondViewport: false
      }
    ])
    t.is(error.message, "'clip' and 'fullPage' are mutually exclusive")
  }
})

test('a transparent fullPage probe captures in png while the output keeps its jpeg type', async t => {
  const { red } = await images()
  const screenshot = recordOptions(red)
  const page = createPage({ screenshot })

  await createScreenshot({ goto: createGoto() })(page)('https://example.com', {
    codeScheme: false,
    fullPage: true,
    omitBackground: true,
    path: await privateFile(t, 'out.jpg'),
    quality: 80,
    type: 'jpeg'
  })

  t.is(screenshot.seen[0].format, 'png')
  t.is(screenshot.seen[1].format, 'jpeg')
  t.is(screenshot.seen[1].quality, 80)
  t.deepEqual(backgroundAroundCaptures(page), ['transparent', 'capture', 'opaque', 'capture'])
})

test('a viewport screenshot is the readiness probe and keeps its path and quality', async t => {
  const { red } = await images()
  const screenshot = recordOptions(red)

  const result = await createScreenshot({ goto: createGoto() })(createPage({ screenshot }))(
    'https://example.com',
    { codeScheme: false, path: await privateFile(t, 'out.jpg'), quality: 80 }
  )

  t.deepEqual(result, red)
  t.is(screenshot.seen.length, 1)
  t.is(screenshot.seen[0].path, undefined)
  t.is(screenshot.seen[0].quality, 80)
})

test('a viewport that never settles still leaves the probe a full step budget', async t => {
  const { white, green } = await images()
  const goto = createGoto({ action: 300, waitUntilAutoDelay: 60 })
  const page = createPage({ settles: false, screenshot: sequence([white, white, green]) })

  const result = await createScreenshot({ goto })(page)('https://example.com', {
    codeScheme: false
  })

  t.deepEqual(result, green)
})

test('codeScheme prettifies a code response and leaves an html page alone', async t => {
  const capture = async ({ waitUntil = 'auto', codeScheme, body, contentType }) => {
    let rendered = 0
    const response =
      body === undefined
        ? undefined
        : {
            headers: () => ({ 'content-type': contentType }),
            text: async () => body,
            url: () => 'https://example.com'
          }
    const page = createPage({
      pageFunctions: {
        writePrettyHtml: () => {
          rendered += 1
        }
      }
    })
    await createScreenshot({ goto: createGoto({ response }) })(page)('https://example.com', {
      waitUntil,
      codeScheme
    })
    return rendered
  }
  const json = { body: '{"hello":"world"}', contentType: 'application/json' }
  const html = { body: '<!DOCTYPE html><html><body>hi</body></html>', contentType: 'text/html' }

  t.is(await capture({ ...json, codeScheme: 'ghcolors' }), 1)
  t.is(await capture({ ...json, codeScheme: 'ghcolors', waitUntil: 'load' }), 1)
  t.is(await capture({ ...json, codeScheme: false }), 0)
  t.is(await capture({ ...html, codeScheme: 'ghcolors' }), 0)
  t.is(await capture({ codeScheme: 'ghcolors' }), 0)
})

test('screenshot readiness is budgeted by the step timeout, not the load timeout', async t => {
  const { white } = await images()
  const goto = createGoto({ action: 300, loadTimeout: 20000, waitUntilAutoDelay: 50 })
  const page = createPage({ screenshot: sequence([white]) })

  const start = Date.now()
  const result = await createScreenshot({ goto })(page)('https://example.com', {
    codeScheme: false
  })

  t.deepEqual(result, white)
  t.true(Date.now() - start < 2000)
})

test('a capture with no size limit reads the viewport once, for its scale', async t => {
  let reads = 0
  const page = createPage({
    viewport: () => {
      reads++
      return { width: 64, height: 64 }
    }
  })

  await createScreenshot({ goto: createGoto() })(page)('https://example.com', {
    codeScheme: false,
    waitUntil: 'load'
  })

  t.is(reads, 1)
})
