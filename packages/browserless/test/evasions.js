'use strict'

const { getPage, runServer } = require('@browserless/test')
const { default: test } = require('ava')

const isCI = !!process.env.CI

const getBlankPageUrl = t =>
  runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end('<html><body></body></html>')
  })

const readWebGL = (page, type) =>
  page.evaluate(type => {
    const ctx = document.createElement('canvas').getContext(type)
    const debugInfo = ctx.getExtension('WEBGL_debug_renderer_info')
    return {
      vendor: ctx.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL),
      renderer: ctx.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)
    }
  }, type)

test('`window.Notification` is defined', async t => {
  const page = await getPage(t)
  t.is(await page.evaluate('typeof window.Notification'), 'function')
})

test('`window.outerHeight` is defined', async t => {
  const page = await getPage(t)
  t.true((await page.evaluate(() => window.outerHeight)) > 0)
})

test('`window.outerWidth` is defined', async t => {
  const page = await getPage(t)
  t.true((await page.evaluate(() => window.outerWidth)) > 0)
})

test('`window.navigator.deviceMemory` is present', async t => {
  const page = await getPage(t)
  await page.goto(await getBlankPageUrl(t))
  t.true((await page.evaluate('window.navigator.deviceMemory')) > 0)
})

test('`window.navigator.webdriver` is false', async t => {
  const page = await getPage(t)
  t.is(await page.evaluate('window.navigator.webdriver'), false)
})

test('`navigator.javaEnabled()` is present', async t => {
  const page = await getPage(t)
  t.is(await page.evaluate('navigator.javaEnabled()'), false)
})

test('`navigator.hardwareConcurrency` is present', async t => {
  const page = await getPage(t)
  const n = await page.evaluate('window.navigator.hardwareConcurrency')
  t.true(typeof n === 'number')
  t.true(n !== 0)
})

test('`window.chrome` is defined', async t => {
  const page = await getPage(t)
  const windowChrome = await page.evaluate('window.chrome')
  t.snapshot(windowChrome)
})

test('`navigator.permissions` is defined', async t => {
  const page = await getPage(t)

  const permissionStatusState = () =>
    page.evaluate(async () => {
      const permissionStatus = await navigator.permissions.query({
        name: 'notifications'
      })
      return permissionStatus.state
    })

  t.is(await permissionStatusState(), 'denied')
})

test('`window.navigator.plugins` is defined', async t => {
  const page = await getPage(t)
  t.snapshot(await page.evaluate('window.navigator.plugins'))
})

test('`window.navigator.mimeTypes` are correct', async t => {
  const page = await getPage(t)
  t.snapshot(await page.evaluate('window.navigator.mimeTypes'))
})

test('`navigator.languages` is defined', async t => {
  const page = await getPage(t)
  const languages = () => page.evaluate('window.navigator.languages')
  t.deepEqual(await languages(), ['en-US', 'en'])
})

test('media codecs are present', async t => {
  const page = await getPage(t)

  await page.goto(await getBlankPageUrl(t), { waitUntil: 'networkidle0' })

  const videoCodecs = () =>
    page.evaluate(() => {
      const el = document.createElement('video')
      if (!el.canPlayType) return { ogg: 'unknown', h264: 'unknown', webm: 'unknown' }
      return {
        ogg: el.canPlayType('video/ogg; codecs="theora"'),
        h264: el.canPlayType('video/mp4; codecs="avc1.42E01E"'),
        webm: el.canPlayType('video/webm; codecs="vp8, vorbis"')
      }
    })

  const audioCodecs = () =>
    page.evaluate(() => {
      const el = document.createElement('audio')
      if (!el.canPlayType) {
        return { ogg: 'unknown', mp3: 'unknown', wav: 'unknown', m4a: 'unknown', aac: 'unknown' }
      }
      return {
        ogg: el.canPlayType('audio/ogg; codecs="vorbis"'),
        mp3: el.canPlayType('audio/mpeg;'),
        wav: el.canPlayType('audio/wav; codecs="1"'),
        m4a: el.canPlayType('audio/x-m4a;'),
        aac: el.canPlayType('audio/aac;')
      }
    })

  t.deepEqual(await videoCodecs(), { ogg: '', h264: 'probably', webm: 'probably' })

  t.deepEqual(await audioCodecs(), {
    ogg: 'probably',
    mp3: 'probably',
    wav: 'probably',
    m4a: 'maybe',
    aac: 'probably'
  })
})

test('webgl vendor is not bot', async t => {
  const page = await getPage(t)
  const { vendor } = await readWebGL(page, 'webgl')
  t.true(vendor.startsWith('Google Inc.'))
})

test('webgl2 vendor is not bot', async t => {
  const page = await getPage(t)
  const { vendor } = await readWebGL(page, 'webgl2')
  t.true(vendor.startsWith('Google Inc.'))
})

test('webgl renderer goes through ANGLE (Mesa llvmpipe on CI)', async t => {
  const page = await getPage(t)

  for (const type of ['webgl', 'webgl2']) {
    const { vendor, renderer } = await readWebGL(page, type)

    // Portable: WebGL must go through ANGLE, never a SwiftShader / 2D fallback.
    t.true(vendor.startsWith('Google Inc.'), `${type}: ${vendor}`)
    t.true(renderer.startsWith('ANGLE ('), `${type}: ${renderer}`)
    t.false(renderer.includes('SwiftShader'), `${type}: ${renderer}`)

    // --use-angle=gl (Linux only) binds to the host's system GL: Mesa
    // llvmpipe on the GPU-less Linux target (CI under Xvfb), hardware GL on
    // other Linux hosts, and Chrome's default backend (Metal/D3D11) elsewhere.
    // Pin the whole llvmpipe string only on CI; the `LLVM x.y.z, N bits` and
    // `OpenGL x.y` tokens track the runner image's Mesa/LLVM build, so they are
    // normalized out, and everything else is compared exactly.
    if (isCI) {
      const expected = 'ANGLE (Mesa, llvmpipe (LLVM <llvm>), OpenGL <gl>)'
      const normalized = renderer
        .replace(/LLVM [\d.]+,? \d+ bits/, 'LLVM <llvm>')
        .replace(/OpenGL \d+(?:\.\d+)+/, 'OpenGL <gl>')
      t.is(vendor, 'Google Inc. (Mesa)', type)
      t.is(normalized, expected, `${type}: ${renderer}`)
    }
  }
})

test('broken images have dimensions', async t => {
  const page = await getPage(t)

  const dimensions = await page.evaluate(
    () =>
      new Promise(resolve => {
        const body = document.body
        const image = document.createElement('img')
        image.src = 'http://iloveponeydotcom32188.jg'
        image.setAttribute('id', 'fakeimage')
        image.onerror = () => resolve(`${image.width}x${image.height}`)
        body.appendChild(image)
      })
  )

  t.is(dimensions, '16x16')
})
