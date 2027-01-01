'use strict'

const { getBrowserContext, runServer } = require('@browserless/test')
const { createGoto, createPage, images } = require('@browserless/test/fake')
const { default: test } = require('ava')
const { setTimeout: delay } = require('node:timers/promises')
const sharp = require('sharp')

const createScreenshot = require('..')
const paintOffscreenFrames = require('../src/paint-offscreen-frames')
const reapplyMediaType = require('../src/reapply-media-type')

const GREEN_WHEN_PRINTED = `<!DOCTYPE html>
<html>
<head><style>body { margin: 0; background: #00f } @media print { body { background: #0f0 } }</style></head>
<body>
  <canvas id="canvas" width="600" height="300"></canvas>
  <p>hello</p>
  <script>
    const context = document.getElementById('canvas').getContext('2d')
    context.fillStyle = '#c00'
    context.fillRect(0, 0, 600, 300)
  </script>
</body>
</html>`

const PRINT_BACKGROUND = [0, 255, 0]

const FRAME_SIZE = { width: 600, height: 200 }
const FRAME_TOPS = [3000, 3220]

const PRINTABLE_FRAME = `<!DOCTYPE html>
<style>body { margin: 0; height: ${FRAME_SIZE.height}px; background: #00f } @media print { body { background: #0f0 } }</style>
<body></body>`

const framesBelowTheFold = frameUrl => {
  const frame = `<iframe src="${frameUrl}" style="display:block;border:0;width:${FRAME_SIZE.width}px;height:${FRAME_SIZE.height}px;margin-bottom:20px"></iframe>`
  return GREEN_WHEN_PRINTED.replace(
    '</body>',
    `<div style="position:absolute;top:${FRAME_TOPS[0]}px;left:0">${frame}${frame}</div></body>`
  )
}

const pixelAt = async (image, left, top) => [
  ...(await sharp(image).extract({ left, top, width: 1, height: 1 }).removeAlpha().raw().toBuffer())
]

const bottomRightPixel = async image => {
  const { width, height } = await sharp(image).metadata()
  return pixelAt(image, width - 1, height - 1)
}

const serveHtml = (t, html) =>
  runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(html)
  })

const capturePrintPage = async (t, opts, html = GREEN_WHEN_PRINTED) => {
  const url = await serveHtml(t, html)

  const browserless = await getBrowserContext(t)
  const page = await browserless.page()
  t.teardown(() => page.close())

  const screenshot = createScreenshot({ goto: browserless.goto })
  return screenshot(page)(url, { mediaType: 'print', timeout: 15000, ...opts(page) })
}

test('a full page screenshot keeps mediaType print after the settle probe detaches its session', async t => {
  const image = await capturePrintPage(t, () => ({ fullPage: true }))

  t.deepEqual(await bottomRightPixel(image), PRINT_BACKGROUND)
})

test('a probe reused as the screenshot keeps mediaType print after a session detaches', async t => {
  let attempts = 0

  const image = await capturePrintPage(t, page => ({
    isPageReady: async () => {
      if (++attempts > 1) return true
      const session = await page.createCDPSession()
      await session.detach()
      return false
    }
  }))

  t.is(attempts, 2)
  t.deepEqual(await bottomRightPixel(image), PRINT_BACKGROUND)
})

test('offscreen cross-origin iframes are painted with mediaType print', async t => {
  const frameUrl = await serveHtml(t, PRINTABLE_FRAME)
  const html = framesBelowTheFold(frameUrl.replace('127.0.0.1', 'localhost'))
  const viewport = { width: 800, height: 600, deviceScaleFactor: 1 }

  const image = await capturePrintPage(t, () => ({ fullPage: true, viewport }), html)

  for (const top of FRAME_TOPS) {
    t.deepEqual(await pixelAt(image, 100, top + 100), PRINT_BACKGROUND)
  }
  t.deepEqual(await pixelAt(image, 700, FRAME_TOPS[0]), PRINT_BACKGROUND)
})

test('the full document is scrolled with mediaType print', async t => {
  const printMatches = []

  await capturePrintPage(t, page => ({
    fullPage: true,
    beforeScroll: async () =>
      printMatches.push(await page.evaluate(() => window.matchMedia('print').matches))
  }))

  t.deepEqual(printMatches, [true])
})

const TALL_WHEN_PRINTED = GREEN_WHEN_PRINTED.replace(
  '</body>',
  '<div style="height:3000px"></div></body>'
)

const detachSession = async page => {
  const session = await page.createCDPSession()
  await session.detach()
}

const printMatches = page => page.evaluate(() => window.matchMedia('print').matches)

test('the hydrate scroll runs with mediaType print after isPageReady detaches a session', async t => {
  const matches = []
  let attempts = 0

  await capturePrintPage(
    t,
    page => ({
      fullPage: true,
      isPageReady: async () => {
        if (++attempts > 1) return true
        await detachSession(page)
        return false
      },
      beforeScroll: async () => matches.push(await printMatches(page))
    }),
    TALL_WHEN_PRINTED
  )

  t.true(matches.length > 0)
  t.false(matches.includes(false))
})

test('the scroll runs with mediaType print after beforeScroll detaches a session', async t => {
  const matches = []

  await capturePrintPage(
    t,
    page => ({
      fullPage: true,
      beforeScroll: () => detachSession(page),
      onScrollStep: async () => matches.push(await printMatches(page))
    }),
    TALL_WHEN_PRINTED
  )

  t.true(matches.length > 0)
  t.false(matches.includes(false))
})

test('the scroll keeps mediaType print after onScrollStep detaches a session', async t => {
  const matches = []

  await capturePrintPage(
    t,
    page => ({
      fullPage: true,
      onScrollStep: async () => {
        matches.push(await printMatches(page))
        if (matches.length === 1) await detachSession(page)
      }
    }),
    TALL_WHEN_PRINTED
  )

  t.true(matches.length > 1)
  t.false(matches.includes(false))
})

const recordingPage = (calls, evaluate) => ({
  evaluate: async () => {
    calls.push('round trip')
    await evaluate()
  },
  emulateMediaType: async mediaType => calls.push(mediaType)
})

test('mediaType is restored after a round trip with the renderer', async t => {
  const calls = []

  await reapplyMediaType(
    recordingPage(calls, async () => {}),
    'print'
  )

  t.deepEqual(calls, ['round trip', 'print'])
})

test('mediaType is restored when the round trip fails', async t => {
  const calls = []

  await reapplyMediaType(
    recordingPage(calls, async () => {
      throw new Error('Execution context was destroyed')
    }),
    'print'
  )

  t.deepEqual(calls, ['round trip', 'print'])
})

const REATTEMPTS = 300

const keepBusy = () => {
  const spin = () => {
    const start = performance.now()
    while (performance.now() - start < 8);
    setTimeout(spin, 0)
  }
  spin()
}

test('mediaType survives a detach on a busy page', async t => {
  const browserless = await getBrowserContext(t)
  const page = await browserless.page()
  t.teardown(() => page.close())
  await page.evaluate(keepBusy)
  let lost = 0

  for (let attempt = 0; attempt < REATTEMPTS; attempt++) {
    await reapplyMediaType(page, 'print')
    await detachSession(page)
    await reapplyMediaType(page, 'print')
    if (!(await printMatches(page))) lost++
  }

  t.is(lost, 0)
})

const openFramesPage = async (t, transform = html => html) => {
  const frameUrl = await serveHtml(t, PRINTABLE_FRAME)
  const html = framesBelowTheFold(frameUrl.replace('127.0.0.1', 'localhost'))
  const url = await serveHtml(t, transform(html))
  const browserless = await getBrowserContext(t)
  const page = await browserless.page()
  t.teardown(() => page.close())
  await page.setViewport({ width: 800, height: 600, deviceScaleFactor: 1 })
  await page.goto(url, { waitUntil: 'load' })
  await page.emulateMediaType('print')
  return { page, goto: browserless.goto }
}

const framesShownOnlyWhenPrinted = html =>
  html
    .replaceAll('display:block;', '')
    .replace(
      '<head>',
      '<head><style>iframe { display: none } @media print { iframe { display: block } }</style>'
    )

test('iframes shown only by mediaType print are painted after a caller detaches a session', async t => {
  const { page, goto } = await openFramesPage(t, framesShownOnlyWhenPrinted)
  await detachSession(page)

  const image = await createScreenshot
    .createCapture(goto)
    .output(
      page,
      { expand: true, paint: true, take: () => page.screenshot({ fullPage: true }) },
      { mediaType: 'print' }
    )

  for (const top of FRAME_TOPS) {
    t.deepEqual(await pixelAt(image, 100, top + 100), PRINT_BACKGROUND)
  }
})

const wrapDetach = (page, wrap) => {
  const create = page.createCDPSession.bind(page)
  page.createCDPSession = async () => {
    const session = await create()
    const detach = session.detach.bind(session)
    session.detach = () => wrap(detach)
    return session
  }
}

test('the document is captured with mediaType print when a paint session detach never resolves', async t => {
  const { page, goto } = await openFramesPage(t)
  wrapDetach(page, detach => {
    detach()
    return new Promise(() => {})
  })

  const image = await createScreenshot
    .createCapture(goto)
    .output(
      page,
      { expand: true, paint: true, take: () => page.screenshot({ fullPage: true }) },
      { mediaType: 'print' }
    )

  t.deepEqual(await pixelAt(image, 700, FRAME_TOPS[0]), PRINT_BACKGROUND)
})

test('the next iframe keeps mediaType print when a paint session fails to detach', async t => {
  const { page, goto } = await openFramesPage(t)
  wrapDetach(page, async detach => {
    await detach()
    throw new Error('Session already detached')
  })

  const snapshots = await paintOffscreenFrames(page, { goto, timeout: 10000, mediaType: 'print' })

  const pixels = await Promise.all(
    snapshots.map(({ image }) => pixelAt(Buffer.from(image, 'base64'), 100, 100))
  )
  t.deepEqual(pixels, [PRINT_BACKGROUND, PRINT_BACKGROUND])
})

test('an iframe is captured with mediaType print after a session detaches during its paint', async t => {
  const { page, goto } = await openFramesPage(t)
  const create = page.createCDPSession.bind(page)
  page.createCDPSession = async () => {
    const other = await create()
    await other.detach()
    return create()
  }

  const snapshots = await paintOffscreenFrames(page, { goto, timeout: 10000, mediaType: 'print' })

  const pixels = await Promise.all(
    snapshots.map(({ image }) => pixelAt(Buffer.from(image, 'base64'), 100, 100))
  )
  t.deepEqual(pixels, [PRINT_BACKGROUND, PRINT_BACKGROUND])
})

test('an iframe whose paint deadline passes while mediaType is restored is not captured', async t => {
  const { page, goto } = await openFramesPage(t)
  const emulate = page.emulateMediaType.bind(page)
  page.emulateMediaType = async mediaType => {
    await delay(2000)
    return emulate(mediaType)
  }
  const sent = []
  const create = page.createCDPSession.bind(page)
  page.createCDPSession = async () => {
    const session = await create()
    const send = session.send.bind(session)
    session.send = (method, ...args) => {
      sent.push(method)
      return send(method, ...args)
    }
    return session
  }

  const snapshots = await paintOffscreenFrames(page, { goto, timeout: 2000, mediaType: 'print' })
  await delay(3000)

  t.deepEqual(snapshots, [])
  t.false(sent.includes('Page.captureScreenshot'))
})

test('the output restores mediaType before it reads the page', async t => {
  const page = createPage({
    emulateMediaType: async mediaType => page.evaluated.push(mediaType)
  })

  await createScreenshot
    .createCapture(createGoto())
    .output(page, { expand: true, take: async () => 'image' }, { mediaType: 'print' })

  t.is(page.evaluated[0], 'print')
  t.true(page.evaluated.length > 1)
})

test('the probe restores mediaType before it reads the page and before it captures', async t => {
  const calls = []
  const { green } = await images()
  const page = createPage({
    screenshot: async () => {
      calls.push('capture')
      return green
    },
    viewport: () => {
      calls.push('read')
      return null
    },
    emulateMediaType: async mediaType => calls.push(mediaType)
  })

  await createScreenshot({ goto: createGoto() })(page)('https://example.com', {
    codeScheme: false,
    mediaType: 'print'
  })

  t.is(calls[calls.indexOf('read') - 1], 'print')
  t.is(calls[calls.indexOf('capture') - 1], 'print')
  t.is(calls.at(-1), 'capture')
})

const TALL_WITHOUT_CANVAS = TALL_WHEN_PRINTED.replace(/<canvas[^]*<\/script>/, '')

test('the full scroll runs with mediaType print after a ready isPageReady detaches a session', async t => {
  const matches = []

  await capturePrintPage(
    t,
    page => ({
      fullPage: true,
      isPageReady: async () => {
        await detachSession(page)
        return true
      },
      beforeScroll: async () => matches.push(await printMatches(page))
    }),
    TALL_WITHOUT_CANVAS
  )

  t.deepEqual(matches, [true])
})

test('a prepared page keeps mediaType print after a ready isPageReady detaches a session', async t => {
  const url = await serveHtml(t, GREEN_WHEN_PRINTED)
  const browserless = await getBrowserContext(t)
  const page = await browserless.page()
  t.teardown(() => page.close())

  await createScreenshot.createCapture(browserless.goto).prepare(page, url, {
    mediaType: 'print',
    timeout: 15000,
    isPageReady: async () => {
      await detachSession(page)
      return true
    }
  })

  t.true(await printMatches(page))
})

test('a retry waits on the page with mediaType print after isPageReady detaches a session', async t => {
  const url = await serveHtml(t, GREEN_WHEN_PRINTED)
  const browserless = await getBrowserContext(t)
  const page = await browserless.page()
  t.teardown(() => page.close())
  const matches = []
  const goto = Object.assign((...args) => browserless.goto(...args), browserless.goto, {
    waitUntilAuto: async (...args) => {
      matches.push(await printMatches(page))
      return browserless.goto.waitUntilAuto(...args)
    }
  })
  let attempts = 0

  await createScreenshot({ goto })(page)(url, {
    mediaType: 'print',
    timeout: 15000,
    isPageReady: async () => {
      if (++attempts > 1) return true
      await detachSession(page)
      return false
    }
  })

  t.true(matches.length > 0)
  t.true(matches.at(-1))
})

test('a hook that rejects is not held back by the restore', async t => {
  const calls = []
  const url = await serveHtml(t, TALL_WHEN_PRINTED)
  const browserless = await getBrowserContext(t)
  const page = await browserless.page()
  t.teardown(() => page.close())
  const emulate = page.emulateMediaType.bind(page)
  page.emulateMediaType = mediaType => {
    calls.push(mediaType)
    return emulate(mediaType)
  }

  await t.throwsAsync(
    createScreenshot({ goto: browserless.goto })(page)(url, {
      mediaType: 'print',
      waitUntil: 'load',
      fullPage: true,
      onScrollStep: () => {
        calls.push('rejected')
        throw new Error('too slow')
      }
    }),
    { message: 'too slow' }
  )

  t.deepEqual(calls.slice(calls.indexOf('rejected') + 1), [])
})
