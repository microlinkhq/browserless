'use strict'

const { getPage, runServer } = require('@browserless/test')
const { default: test } = require('ava')
const sharp = require('sharp')

const { takeScreenshot } = require('..')

const RASTER_NOISE = 2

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
  [1, { fullPage: true }],
  [2, { fullPage: true, captureBeyondViewport: false }],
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
    { type: 'png', quality: 80 },
    { clip: { x: 0, y: 0, width: 0, height: 10 } },
    { clip: { x: 0, y: 0, width: 10, height: -1 } },
    { clip: { x: 0, y: 0, width: 10, height: 10 }, fullPage: true }
  ]) {
    const expected = await t.throwsAsync(page.screenshot(opts))
    const actual = await t.throwsAsync(takeScreenshot(page, opts))
    t.is(actual.message, expected.message, JSON.stringify(opts))
  }
})

test('a transparent capture leaves the next capture on the background it had before', async t => {
  const page = await getPage(t)
  await page.setContent('<html style="background:transparent"><body></body></html>')
  const firstPixel = async opts => [
    ...(await decode(await takeScreenshot(page, opts))).data.subarray(0, 4)
  ]

  const before = await firstPixel()
  const transparent = await firstPixel({ omitBackground: true })
  const after = await firstPixel()

  t.is(before[3], 255)
  t.is(transparent[3], 0)
  t.deepEqual(after, before)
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
