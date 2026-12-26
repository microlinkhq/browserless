'use strict'

const { setTimeout: delay } = require('node:timers/promises')
const { setFlagsFromString } = require('node:v8')
const { runInNewContext } = require('node:vm')

const { getPage, runServer } = require('@browserless/test')
const { createPage } = require('@browserless/test/fake')
const { default: test } = require('ava')
const sharp = require('sharp')

const { takeScreenshot } = require('..')

const RASTER_NOISE = 2
const GC_PASSES = 20

const servePage = t =>
  runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(
      '<html><body style="margin:0"><div style="width:1500px;height:2600px;background:linear-gradient(red,blue)"><h1>parity</h1></div></body></html>'
    )
  })

const decode = image => sharp(image).ensureAlpha().raw().toBuffer({ resolveWithObject: true })

const largestChannelDifference = (a, b) => {
  let largest = 0
  for (let index = 0; index < a.length; index++) {
    largest = Math.max(largest, Math.abs(a[index] - b[index]))
  }
  return largest
}

const PARITY_CASES = [
  [1, {}],
  [2, { type: 'jpeg', quality: 70 }],
  [1, { type: 'jpeg', quality: 0 }],
  [1, { type: 'jpeg', quality: 100 }],
  [1, { fullPage: true }],
  [2, { fullPage: true, captureBeyondViewport: false }],
  [1, { fullPage: true, captureBeyondViewport: null }],
  [1, { clip: { x: 10.4, y: 20.6, width: 300.3, height: 200.2 } }],
  [
    1,
    { clip: { x: 700, y: 500, width: 300, height: 300, scale: 0.5 }, captureBeyondViewport: false }
  ],
  [2, { clip: { x: 0, y: 1000, width: 300, height: 300, scale: 0.5 } }],
  [1, { omitBackground: true }],
  [1, { omitBackground: true, type: 'webp', quality: 90 }],
  [1, { optimizeForSpeed: true, type: 'jpeg', quality: 30.4 }],
  [1, { type: null, optimizeForSpeed: null, fromSurface: null, fullPage: null, clip: null }]
]

test('a capture is the image page.screenshot takes for the same options', async t => {
  const page = await getPage(t)
  const url = await servePage(t)

  for (const [deviceScaleFactor, opts] of PARITY_CASES) {
    await page.setViewport({ width: 800, height: 600, deviceScaleFactor })
    await page.goto(url)
    await page.screenshot(opts)
    const expected = await decode(Buffer.from(await page.screenshot(opts)))
    const actual = await decode(await takeScreenshot(page, opts))
    const label = `${JSON.stringify(opts)} at ${deviceScaleFactor}x`

    t.deepEqual(actual.info, expected.info, label)
    const difference = largestChannelDifference(actual.data, expected.data)
    t.true(difference <= RASTER_NOISE, `${label} differs by ${difference}`)
    t.deepEqual(page.viewport(), { width: 800, height: 600, deviceScaleFactor }, label)
  }
})

test('a capture refuses the options page.screenshot refuses, with the same message', async t => {
  const page = await getPage(t)
  await page.goto(await servePage(t))

  for (const opts of [
    { type: 'jpeg', quality: 101 },
    { type: 'jpeg', quality: -1 },
    { quality: 80 },
    { quality: null },
    { type: 'png', quality: 80 },
    { clip: { x: 0, y: 0, width: 0, height: 10 } },
    { clip: { x: 0, y: 0, width: 10, height: 0 } },
    { clip: { x: 0, y: 0, width: 10, height: -1 } },
    { clip: { x: 5000, y: 0, width: 10, height: 10 }, captureBeyondViewport: false },
    { clip: { x: 0, y: 5000, width: 10, height: 10 }, captureBeyondViewport: false },
    { clip: { x: 0, y: 0, width: 10, height: 10 }, fullPage: true }
  ]) {
    const expected = await t.throwsAsync(page.screenshot(opts))
    const actual = await t.throwsAsync(takeScreenshot(page, opts))
    t.is(actual.message, expected.message, JSON.stringify(opts))
  }
})

for (const type of ['png', 'webp']) {
  test(`a transparent ${type} leaves the next capture on the background it had before`, async t => {
    const page = await getPage(t)
    await page.setContent('<html style="background:transparent"><body></body></html>')
    const firstPixel = async opts => [
      ...(await decode(await takeScreenshot(page, { type, ...opts }))).data.subarray(0, 4)
    ]

    const before = await firstPixel()
    const transparent = await firstPixel({ omitBackground: true })
    const after = await firstPixel()

    t.is(before[3], 255)
    t.is(transparent[3], 0)
    t.deepEqual(after, before)
  })
}

test('a capture is returned even when the viewport and the background cannot be restored', async t => {
  let resizes = 0
  const page = createPage({
    screenshot: async () => Buffer.from('shot'),
    pageFunctions: { readDocumentScrollSize: () => ({ width: 800, height: 2000 }) },
    setViewport: async () => {
      resizes += 1
      if (resizes > 1) throw new Error('the viewport cannot be restored')
    }
  })
  const client = page._client()
  const { send } = client
  client.send = async (method, params) => {
    if (method === 'Emulation.setDefaultBackgroundColorOverride' && !params.color) {
      throw new Error('the background cannot be restored')
    }
    return send(method, params)
  }

  const image = await takeScreenshot(page, {
    fullPage: true,
    captureBeyondViewport: false,
    omitBackground: true
  })

  t.is(image.toString(), 'shot')
  t.is(resizes, 2)
})

test('overlapping captures of a page each keep their own background and size', async t => {
  const page = await getPage(t)
  await page.setViewport({ width: 800, height: 600, deviceScaleFactor: 1 })
  await page.setContent(
    '<html style="background:transparent"><body style="margin:0"><div style="width:1500px;height:2600px"></div></body></html>'
  )

  const captures = await Promise.all(
    [
      { omitBackground: true },
      {},
      { fullPage: true, captureBeyondViewport: false },
      { omitBackground: true },
      {}
    ].map(opts => takeScreenshot(page, opts).then(decode))
  )

  t.deepEqual(
    captures.map(({ data, info }) => [info.width, info.height, data[3]]),
    [
      [800, 600, 0],
      [800, 600, 255],
      [1500, 2600, 255],
      [800, 600, 0],
      [800, 600, 255]
    ]
  )
  t.deepEqual(page.viewport(), { width: 800, height: 600, deviceScaleFactor: 1 })
})

test('a capture that fails does not hold or fail the next capture of the page', async t => {
  const page = await getPage(t)
  await page.setContent('<h1>next</h1>')

  const [failed, next] = await Promise.allSettled([
    takeScreenshot(page, { type: 'gif' }),
    takeScreenshot(page)
  ])

  t.is(failed.status, 'rejected')
  t.is(next.status, 'fulfilled')
})

test('a capture that never finishes does not hold a capture of another page', async t => {
  const stalled = createPage({ screenshot: () => new Promise(() => {}) })
  const other = createPage({ screenshot: async () => Buffer.from('shot') })
  takeScreenshot(stalled)

  const image = await Promise.race([takeScreenshot(other), delay(1000, 'held')])
  t.is(image.toString(), 'shot')
})

test('a capture that waited its turn uses the client the page has by then', async t => {
  const page = createPage()
  const answerWith = (image, onSend = () => {}) => ({
    ...page._client(),
    send: async () => {
      onSend()
      return { data: Buffer.from(image).toString('base64') }
    }
  })
  const activated = answerWith('activated')
  let client = answerWith('initial', () => {
    client = activated
  })
  page._client = () => client

  const captures = await Promise.all([takeScreenshot(page), takeScreenshot(page)])
  t.deepEqual(captures.map(String), ['initial', 'activated'])
})

test('a page does not keep the last image it captured in memory', async t => {
  setFlagsFromString('--expose_gc')
  const collectGarbage = runInNewContext('gc')
  const page = createPage()
  const image = new WeakRef(await takeScreenshot(page))
  for (let pass = 0; pass < GC_PASSES && image.deref() !== undefined; pass++) {
    await delay(10)
    collectGarbage()
  }

  t.is(image.deref(), undefined)
  t.truthy(await takeScreenshot(page))
})
