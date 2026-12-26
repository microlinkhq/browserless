'use strict'

const { EventEmitter } = require('node:events')

const { createGoto } = require('@browserless/test/fake')
const { default: test } = require('ava')

const sharp = require('sharp')

const paintOffscreenFrames = require('../src/paint-offscreen-frames')
const timeSpan = require('../src/time-span')
const { placeSnapshots, scaleWithinRaster } = paintOffscreenFrames

const contentBox = { x: 10, y: 800, width: 100, height: 80 }

const elementHandle = element => ({
  asElement: () => element,
  dispose: async () => {
    element.disposed += 1
  }
})

const createElement = () => ({
  disposed: 0,
  evaluate: async fn => {
    if (fn.name === 'readContentBox') return contentBox
    if (fn.name === 'scrollToFirstRow') return true
    throw new Error(`unexpected evaluate ${fn.name}`)
  },
  contentFrame: async () => ({
    isolatedRealm: () => ({
      evaluate: async fn => fn.name === 'nextPaint'
    })
  })
})

const listeningClient = { on: () => {}, off: () => {} }

const createPage = ({ frames, screenshot, getProperties }) => {
  const elements = frames.map(createElement)
  const handles = elements.map(elementHandle)
  const length = { disposed: 0 }
  handles.push({
    asElement: () => null,
    dispose: async () => {
      length.disposed += 1
    }
  })
  const list = {
    disposed: 0,
    getProperties:
      getProperties ||
      (async () => new Map(handles.map((handle, index) => [String(index), handle]))),
    dispose: async () => {
      list.disposed += 1
    }
  }
  const scrolls = []
  const bypass = []
  const backgrounds = []
  const page = {
    screenshot,
    _client: () => listeningClient,
    createCDPSession: async () => ({
      send: async (method, params) => {
        if (method === 'Page.captureScreenshot') return { data: await screenshot(params) }
        backgrounds.push(params.color)
      },
      detach: async () => {}
    }),
    setBypassCSP: async value => {
      bypass.push(value)
    },
    mainFrame: () => ({
      isolatedRealm: () => ({
        evaluateHandle: async () => list,
        evaluate: async fn => {
          scrolls.push(fn.name)
        }
      })
    })
  }
  return { page, list, handles, length, scrolls, bypass, backgrounds }
}

test('a paint disposes every handle, restores scroll, and copies the clip', async t => {
  const shots = []
  const { page, list, handles, length, scrolls, bypass, backgrounds } = createPage({
    frames: [0, 1, 2],
    screenshot: async opts => {
      shots.push(opts)
      return 'aW1n'
    }
  })
  t.deepEqual(
    await paintOffscreenFrames(page, {
      goto: createGoto(),
      timeout: 5000,
      omitBackground: true
    }),
    [
      { image: 'aW1n', clip: contentBox },
      { image: 'aW1n', clip: contentBox },
      { image: 'aW1n', clip: contentBox }
    ]
  )
  t.is(shots.length, 3)
  t.deepEqual(backgrounds, Array(3).fill({ r: 0, g: 0, b: 0, a: 0 }))
  t.true(shots.every(opts => opts.captureBeyondViewport === true))
  t.true(shots.every(opts => opts.format === 'png'))
  t.deepEqual(
    shots.map(opts => opts.clip),
    Array(3).fill({ ...contentBox, scale: 1 })
  )
  t.deepEqual(scrolls, ['scrollToTop', 'nextPaint'])
  t.deepEqual(bypass, [])
  t.is(list.disposed, 1)
  t.is(length.disposed, 1)
  t.true(handles.slice(0, 3).every(handle => handle.asElement().disposed === 1))
})

test('a hung handle dispose does not hold the capture', async t => {
  const { page, list } = createPage({ frames: [] })
  let started = false
  list.dispose = () => {
    started = true
    return new Promise(() => {})
  }
  const result = await Promise.race([
    paintOffscreenFrames(page, {
      goto: createGoto(),
      timeout: 30,
      omitBackground: false,
      clock: () => () => 0
    }),
    new Promise(resolve => setTimeout(() => resolve('hung'), 400))
  ])
  t.deepEqual(result, [])
  t.true(started)
})

test('a frame that crosses the page edge is stamped on the visible part', async t => {
  const shots = []
  const scrolled = []
  const cases = [
    {
      box: { x: -19, y: 900, width: 20, height: 40 },
      clip: { x: 0, y: 900, width: 1, height: 40 }
    },
    { box: { x: -20, y: 900, width: 20, height: 40 } },
    { box: { x: 4, y: -5, width: 6, height: 20 }, clip: { x: 4, y: 0, width: 6, height: 15 } },
    { box: { x: 8, y: 10, width: 0, height: 4 } },
    { box: { x: 8, y: 10, width: 4, height: 0 } },
    { box: { x: 8, y: 10, width: 1, height: 1 }, clip: { x: 8, y: 10, width: 1, height: 1 } },
    { box: { x: 4, y: -20, width: 6, height: 20 } },
    { box: { x: 4, y: -0.5, width: 2, height: 1.5 }, clip: { x: 4, y: 0, width: 2, height: 1 } },
    {
      box: { x: 10.7, y: 3.2, width: 4.4, height: 5.1 },
      clip: { x: 11, y: 3, width: 4, height: 5 }
    },
    { box: { x: 12, y: 10, width: 4, height: 4 }, dropSecondRead: true }
  ]
  const { page, handles } = createPage({
    frames: cases.map((_, index) => index),
    screenshot: async opts => {
      shots.push(opts.clip)
      return 'aW1n'
    }
  })
  handles.slice(0, cases.length).forEach((handle, index) => {
    const item = cases[index]
    let reads = 0
    handle.asElement().evaluate = async fn => {
      if (fn.name === 'readContentBox') {
        reads += 1
        if (item.dropSecondRead && reads > 1) return null
        return item.box
      }
      if (fn.name === 'scrollToFirstRow') {
        scrolled.push(index)
        return true
      }
      throw new Error(`unexpected evaluate ${fn.name}`)
    }
  })
  const clips = cases.filter(item => item.clip).map(item => item.clip)
  t.deepEqual(
    await paintOffscreenFrames(page, { goto: createGoto(), timeout: 5000, omitBackground: false }),
    clips.map(clip => ({ image: 'aW1n', clip }))
  )
  t.deepEqual(
    shots,
    clips.map(clip => ({ ...clip, scale: 1 }))
  )
  t.deepEqual(scrolled, [0, 1, 2, 5, 6, 7, 8, 9])
})

test('a frame capture lost to a navigation does not spend the paint budget', async t => {
  const { page } = createPage({ frames: [0] })
  const client = new EventEmitter()
  page._client = () => client
  page.createCDPSession = async () => ({
    send: () => {
      client.emit('Page.frameNavigated', { frame: { id: 'main' } })
      return new Promise(() => {})
    },
    detach: async () => {}
  })
  const elapsed = timeSpan()
  t.deepEqual(
    await paintOffscreenFrames(page, { goto: createGoto(), timeout: 5000, omitBackground: false }),
    []
  )
  t.true(elapsed() < 1000)
})

test('a huge iframe is captured below the raster budget', async t => {
  const shots = []
  const box = { x: 0, y: 900, width: 5000, height: 20000 }
  const { page, handles } = createPage({
    frames: [0],
    screenshot: async opts => {
      shots.push(opts.clip)
      return 'aW1n'
    }
  })
  handles[0].asElement().evaluate = async fn => {
    if (fn.name === 'readContentBox') return box
    if (fn.name === 'scrollToFirstRow') return true
    throw new Error(`unexpected evaluate ${fn.name}`)
  }
  page.viewport = () => ({ deviceScaleFactor: 2 })
  const [frame] = await paintOffscreenFrames(page, {
    goto: createGoto(),
    timeout: 5000,
    omitBackground: false
  })
  t.deepEqual(frame.clip, box)
  const { scale } = shots[0]
  t.true(scale < 1)
  const pixels = Math.ceil(box.width * 2 * scale) * Math.ceil(box.height * 2 * scale)
  t.true(pixels <= 40000000)
  t.true(pixels > 39000000)
})

test('a stalled raster scale stays inside the pixel budget', t => {
  const width = 1616
  const height = 24791
  const scale = scaleWithinRaster(width, height, 1)
  const pixels = Math.ceil(width * scale) * Math.ceil(height * scale)
  t.true(scale < 1)
  t.true(pixels <= 40000000)
  t.true(pixels > 39000000)
})

test('a huge iframe on its own session stays inside the pixel budget', async t => {
  const clips = []
  const box = { x: 0, y: 900, width: 5000, height: 20000 }
  const { page, handles } = createPage({
    frames: [0],
    screenshot: async () => {
      t.fail('screenshot')
    }
  })
  handles[0].asElement().evaluate = async fn => {
    if (fn.name === 'readContentBox') return box
    if (fn.name === 'scrollToFirstRow') return true
    throw new Error(`unexpected evaluate ${fn.name}`)
  }
  page.viewport = () => ({ deviceScaleFactor: 2 })
  page.createCDPSession = async () => ({
    send: async (method, params) => {
      if (method === 'Page.captureScreenshot') {
        clips.push(params.clip)
        return { data: 'aW1n' }
      }
    },
    detach: async () => {}
  })
  const [frame] = await paintOffscreenFrames(page, {
    goto: createGoto(),
    timeout: 5000,
    omitBackground: false
  })
  t.deepEqual(frame.clip, box)
  const { scale } = clips[0]
  t.true(scale < 1)
  const pixels = Math.ceil(box.width * 2 * scale) * Math.ceil(box.height * 2 * scale)
  t.true(pixels <= 40000000)
  t.true(pixels > 39000000)
})

test('a paint stops once the time budget is spent', async t => {
  let shots = 0
  const { page, scrolls } = createPage({
    frames: [0, 1, 2],
    screenshot: async () => {
      shots += 1
      return 'aW1n'
    }
  })
  await paintOffscreenFrames(page, {
    goto: createGoto(),
    timeout: 180,
    omitBackground: false,
    clock: () => () => shots >= 2 ? 1000 : 0
  })
  t.is(shots, 2)
  t.deepEqual(scrolls, ['scrollToTop', 'nextPaint'])
})

test('a paint does not run past five seconds', async t => {
  let shots = 0
  const { page } = createPage({
    frames: [0, 1, 2],
    screenshot: async () => {
      shots += 1
      const start = Date.now()
      while (Date.now() - start < 1700) Date.now()
      return 'aW1n'
    }
  })
  const goto = createGoto()
  const timeouts = []
  const run = goto.run
  goto.run = options => {
    timeouts.push(options.timeout)
    return run(options)
  }
  await paintOffscreenFrames(page, { goto, timeout: 20000, omitBackground: false })
  t.is(shots, 2)
  t.true(timeouts.length > 0 && timeouts.every(value => value <= 5000))
  t.true(timeouts.slice(-2).every(value => value <= 1000))
})

test('a paint shorter than three milliseconds still captures and restores', async t => {
  let shots = 0
  const { page } = createPage({
    frames: [0],
    screenshot: async () => {
      shots += 1
      return 'aW1n'
    }
  })
  const goto = createGoto()
  const timeouts = []
  const run = goto.run
  goto.run = options => {
    timeouts.push(options.timeout)
    return run(options)
  }
  await paintOffscreenFrames(page, {
    goto,
    timeout: 2,
    omitBackground: false,
    clock: () => () => 0
  })
  t.is(shots, 1)
  t.true(timeouts.slice(-2).every(value => value >= 1))
})

test('a frame does not start another call once under a millisecond remains', async t => {
  let propertyReads = 0
  let shots = 0
  const { page, list } = createPage({
    frames: [0],
    screenshot: async () => {
      shots += 1
      return 'aW1n'
    }
  })
  const getProperties = list.getProperties
  list.getProperties = async () => {
    propertyReads += 1
    return getProperties()
  }
  let reads = 0
  await paintOffscreenFrames(page, {
    goto: createGoto(),
    timeout: 5,
    omitBackground: false,
    clock: () => () => {
      reads += 1
      return reads === 1 ? 0 : 2.5
    }
  })
  t.is(propertyReads, 0)
  t.is(shots, 0)
})

test('a paint keeps the rest of the cap for the frames', async t => {
  let shots = 0
  const { page } = createPage({
    frames: [0, 1, 2],
    screenshot: async () => {
      shots += 1
      const start = Date.now()
      while (Date.now() - start < 1100) Date.now()
      return 'aW1n'
    }
  })
  await paintOffscreenFrames(page, { goto: createGoto(), timeout: 20000, omitBackground: false })
  t.is(shots, 3)
})

test('a frame that never paints does not spend the whole budget', async t => {
  const { page, handles } = createPage({
    frames: [0],
    screenshot: async () => 'aW1n'
  })
  handles[0].asElement().contentFrame = async () => ({
    isolatedRealm: () => ({
      evaluate: () => new Promise(() => {})
    })
  })
  const started = Date.now()
  await paintOffscreenFrames(page, { goto: createGoto(), timeout: 3000, omitBackground: false })
  const elapsed = Date.now() - started
  t.true(elapsed < 2000, `${elapsed}`)
})

test('a frame list that times out is disposed and does not reject', async t => {
  const { page, list, scrolls } = createPage({
    frames: [],
    screenshot: async () => {
      t.fail('screenshot')
    },
    getProperties: () => new Promise(() => {})
  })
  await paintOffscreenFrames(page, {
    goto: createGoto(),
    timeout: 30,
    omitBackground: false,
    clock: () => () => 0
  })
  t.is(list.disposed, 1)
  t.deepEqual(scrolls, [])
})

test('a frame that moves before the base capture is not stamped', async t => {
  const moves = [
    { x: contentBox.x + 5 },
    { y: contentBox.y + 40 },
    { width: contentBox.width + 3 },
    { height: contentBox.height + 3 }
  ]
  const { page, handles } = createPage({
    frames: moves.map((_, index) => index),
    screenshot: async () => 'aW1n'
  })
  handles.slice(0, moves.length).forEach((handle, index) => {
    let reads = 0
    handle.asElement().evaluate = async fn => {
      if (fn.name === 'readContentBox') {
        reads += 1
        return reads < 3 ? contentBox : { ...contentBox, ...moves[index] }
      }
      if (fn.name === 'scrollToFirstRow') return true
      throw new Error(`unexpected evaluate ${fn.name}`)
    }
  })
  t.deepEqual(
    await paintOffscreenFrames(page, { goto: createGoto(), timeout: 5000, omitBackground: false }),
    []
  )
})

test('a frame that is gone before the base capture is not stamped', async t => {
  let reads = 0
  const { page, handles } = createPage({
    frames: [0],
    screenshot: async () => 'aW1n'
  })
  handles[0].asElement().evaluate = async fn => {
    if (fn.name === 'readContentBox') {
      reads += 1
      if (reads > 2) throw new Error('detached')
      return contentBox
    }
    if (fn.name === 'scrollToFirstRow') return true
    throw new Error(`unexpected evaluate ${fn.name}`)
  }
  t.deepEqual(
    await paintOffscreenFrames(page, { goto: createGoto(), timeout: 5000, omitBackground: false }),
    []
  )
})

test('a frame whose remeasure times out still stamps', async t => {
  let reads = 0
  let shots = 0
  const { page, handles } = createPage({
    frames: [0],
    screenshot: async () => {
      shots += 1
      return 'aW1n'
    }
  })
  handles[0].asElement().evaluate = async fn => {
    if (fn.name === 'readContentBox') {
      reads += 1
      if (reads > 2) return new Promise(() => {})
      return contentBox
    }
    if (fn.name === 'scrollToFirstRow') return true
    throw new Error(`unexpected evaluate ${fn.name}`)
  }
  t.deepEqual(
    await paintOffscreenFrames(page, {
      goto: createGoto(),
      timeout: 5000,
      omitBackground: false,
      clock: () => () => shots > 0 ? 2960 : 0
    }),
    [{ image: 'aW1n', clip: contentBox }]
  )
})

test('a frame still stamps when the scroll restore leaves no time to remeasure', async t => {
  let reads = 0
  let shots = 0
  const { page, handles } = createPage({
    frames: [0],
    screenshot: async () => {
      shots += 1
      return 'aW1n'
    }
  })
  handles[0].asElement().evaluate = async fn => {
    if (fn.name === 'readContentBox') {
      reads += 1
      return contentBox
    }
    if (fn.name === 'scrollToFirstRow') return true
    throw new Error(`unexpected evaluate ${fn.name}`)
  }
  t.deepEqual(
    await paintOffscreenFrames(page, {
      goto: createGoto(),
      timeout: 5000,
      omitBackground: false,
      clock: () => () => shots > 0 ? 100000 : 0
    }),
    [{ image: 'aW1n', clip: contentBox }]
  )
  t.is(reads, 2)
})

test('a frame list that throws is empty', async t => {
  const page = {
    mainFrame: () => ({
      isolatedRealm: () => ({
        evaluateHandle () {
          throw new Error('paint failed')
        },
        evaluate: async () => {}
      })
    })
  }
  t.deepEqual(
    await paintOffscreenFrames(page, { goto: createGoto(), timeout: 5000, omitBackground: false }),
    []
  )
})

test('a frame list that arrives after discovery times out is disposed', async t => {
  let resolveList
  const list = {
    disposed: 0,
    dispose: async () => {
      list.disposed += 1
    }
  }
  const page = {
    mainFrame: () => ({
      isolatedRealm: () => ({
        evaluateHandle: () =>
          new Promise(resolve => {
            resolveList = resolve
          }),
        evaluate: async () => {}
      })
    })
  }
  t.deepEqual(
    await paintOffscreenFrames(page, {
      goto: createGoto(),
      timeout: 30,
      omitBackground: false,
      clock: () => () => 0
    }),
    []
  )
  t.is(list.disposed, 0)
  resolveList(list)
  await Promise.resolve()
  t.is(list.disposed, 1)
})

test('property handles that arrive after discovery times out are disposed', async t => {
  let resolveProperties
  const handle = {
    disposed: 0,
    asElement: () => null,
    dispose: async () => {
      handle.disposed += 1
    }
  }
  const { page, list } = createPage({
    frames: [],
    screenshot: async () => {
      t.fail('screenshot')
    },
    getProperties: () =>
      new Promise(resolve => {
        resolveProperties = resolve
      })
  })
  await paintOffscreenFrames(page, {
    goto: createGoto(),
    timeout: 30,
    omitBackground: false,
    clock: () => () => 0
  })
  t.is(handle.disposed, 0)
  resolveProperties(new Map([['0', handle]]))
  await Promise.resolve()
  t.is(handle.disposed, 1)
  t.is(list.disposed, 1)
})

test('a frame list that never arrives resolves empty', async t => {
  const { page } = createPage({
    frames: [],
    screenshot: async () => {
      t.fail('screenshot')
    }
  })
  page.mainFrame = () => ({
    isolatedRealm: () => ({
      evaluateHandle: () => new Promise(() => {}),
      evaluate: async () => {}
    })
  })
  t.deepEqual(
    await paintOffscreenFrames(page, {
      goto: createGoto(),
      timeout: 30,
      omitBackground: false,
      clock: () => () => 0
    }),
    []
  )
})

const solid = (width, height, background) =>
  sharp({ create: { width, height, channels: 3, background } })
    .png()
    .toBuffer()

const pixel = async (png, x, y) => {
  const { data } = await sharp(png)
    .extract({ left: x, top: y, width: 1, height: 1 })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return [...data]
}

test('a refused frame is drawn inside the capture at its scaled box', async t => {
  const page = await solid(20, 20, { r: 255, g: 255, b: 255 })
  const red = (await solid(4, 4, { r: 255, g: 0, b: 0 })).toString('base64')
  const placed = await placeSnapshots(
    page,
    [{ image: red, clip: { x: 2, y: 3, width: 4, height: 4 } }],
    { dpr: 1, scale: 1 }
  )
  t.deepEqual(await pixel(placed, 2, 3), [255, 0, 0])
  t.deepEqual(await pixel(placed, 1, 3), [255, 255, 255])

  const cropped = await placeSnapshots(
    page,
    [{ image: red, clip: { x: -2, y: 0, width: 4, height: 4 } }],
    { dpr: 1, scale: 1 }
  )
  t.deepEqual(await pixel(cropped, 0, 0), [255, 0, 0])
  t.deepEqual(await pixel(cropped, 2, 0), [255, 255, 255])

  const croppedTop = await placeSnapshots(
    page,
    [{ image: red, clip: { x: 0, y: -2, width: 4, height: 4 } }],
    { dpr: 1, scale: 1 }
  )
  t.deepEqual(await pixel(croppedTop, 0, 0), [255, 0, 0])
  t.deepEqual(await pixel(croppedTop, 0, 2), [255, 255, 255])

  const missed = await placeSnapshots(
    page,
    [{ image: red, clip: { x: 20, y: 0, width: 4, height: 4 } }],
    { dpr: 1, scale: 1 }
  )
  t.is(missed, page)

  const scaled = await placeSnapshots(
    page,
    [{ image: red, clip: { x: 1, y: 1, width: 2, height: 2 } }],
    { dpr: 2, scale: 1 }
  )
  t.deepEqual(await pixel(scaled, 1, 2), [255, 255, 255])
  t.deepEqual(await pixel(scaled, 2, 1), [255, 255, 255])
  t.deepEqual(await pixel(scaled, 2, 2), [255, 0, 0])
  t.deepEqual(await pixel(scaled, 5, 2), [255, 0, 0])
  t.deepEqual(await pixel(scaled, 2, 5), [255, 0, 0])
  t.deepEqual(await pixel(scaled, 6, 2), [255, 255, 255])
  t.deepEqual(await pixel(scaled, 2, 6), [255, 255, 255])

  const shrunk = await placeSnapshots(
    page,
    [{ image: red, clip: { x: 4, y: 4, width: 4, height: 4 } }],
    { dpr: 1, scale: 0.5 }
  )
  t.deepEqual(await pixel(shrunk, 2, 2), [255, 0, 0])
  t.deepEqual(await pixel(shrunk, 1, 2), [255, 255, 255])
  t.deepEqual(await pixel(shrunk, 4, 2), [255, 255, 255])
  t.deepEqual(await pixel(shrunk, 2, 1), [255, 255, 255])
  t.deepEqual(await pixel(shrunk, 2, 4), [255, 255, 255])

  const narrow = await placeSnapshots(
    page,
    [{ image: red, clip: { x: 1, y: 0, width: 3, height: 2 } }],
    { dpr: 1, scale: 0.5 }
  )
  t.deepEqual(await pixel(narrow, 1, 0), [255, 0, 0])
  t.deepEqual(await pixel(narrow, 2, 0), [255, 255, 255])

  const collapsed = await placeSnapshots(
    page,
    [{ image: red, clip: { x: 0.1, y: 0, width: 0.2, height: 2 } }],
    { dpr: 1, scale: 1 }
  )
  t.deepEqual(await pixel(collapsed, 0, 0), [255, 255, 255])
})

test('a composited lossy image keeps the asked quality', async t => {
  const noisy = Buffer.alloc(20 * 20 * 3)
  for (let i = 0; i < noisy.length; i++) noisy[i] = (i * 17) % 256
  const red = (await solid(4, 4, { r: 255, g: 0, b: 0 })).toString('base64')
  const frame = [{ image: red, clip: { x: 2, y: 2, width: 4, height: 4 } }]
  for (const format of ['jpeg', 'webp']) {
    const encoded = sharp(noisy, { raw: { width: 20, height: 20, channels: 3 } })
    const shot = await encoded[format]({ quality: 100 }).toBuffer()
    const high = await placeSnapshots(shot, frame, { dpr: 1, scale: 1, quality: 100 })
    const low = await placeSnapshots(shot, frame, { dpr: 1, scale: 1, quality: 30 })
    const zero = await placeSnapshots(shot, frame, { dpr: 1, scale: 1, quality: 0 })
    const fractional = await placeSnapshots(shot, frame, { dpr: 1, scale: 1, quality: 80.5 })
    const omitted = await placeSnapshots(shot, frame, { dpr: 1, scale: 1 })
    t.true(high.length > low.length, format)
    t.true(zero.length > 0, format)
    t.true(fractional.length > 0, format)
    t.true(omitted.length > 0, format)
  }
})

test('a translucent snapshot replaces the pixels under it', async t => {
  const base = await sharp({
    create: { width: 4, height: 2, channels: 4, background: { r: 0, g: 0, b: 255, alpha: 0.5 } }
  })
    .png()
    .toBuffer()
  const overlay = await sharp({
    create: { width: 2, height: 2, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 0.5 } }
  })
    .png()
    .toBuffer()
  const placed = await placeSnapshots(
    base,
    [{ image: overlay.toString('base64'), clip: { x: 0, y: 0, width: 2, height: 2 } }],
    { dpr: 1, scale: 1 }
  )
  const { data, info } = await sharp(placed)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const at = (x, y) => {
    const i = (y * info.width + x) * info.channels
    return [...data.subarray(i, i + 4)]
  }
  const stamped = at(0, 0)
  const kept = at(3, 0)
  t.deepEqual(stamped.slice(0, 3), [255, 0, 0])
  t.true(stamped[3] < 160)
  t.deepEqual(kept.slice(0, 3), [0, 0, 255])
  t.true(kept[3] < 160)
})

test('a jpeg keeps the page where the snapshot is transparent', async t => {
  const base = await sharp({
    create: { width: 32, height: 16, channels: 3, background: { r: 0, g: 0, b: 255 } }
  })
    .jpeg({ quality: 100 })
    .toBuffer()
  const red = await sharp({
    create: { width: 16, height: 16, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 1 } }
  })
    .png()
    .toBuffer()
  const overlay = await sharp({
    create: { width: 32, height: 16, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } }
  })
    .composite([{ input: red, left: 0, top: 0 }])
    .png()
    .toBuffer()
  const placed = await placeSnapshots(
    base,
    [{ image: overlay.toString('base64'), clip: { x: 0, y: 0, width: 32, height: 16 } }],
    { dpr: 1, scale: 1, quality: 100 }
  )
  t.deepEqual(await pixel(placed, 4, 8), [254, 0, 0])
  t.deepEqual(await pixel(placed, 24, 8), [0, 0, 254])
})

test('a clip capture waits until the background override is cleared', async t => {
  let finish
  const gate = new Promise(resolve => {
    finish = resolve
  })
  const { page } = createPage({
    frames: [0],
    screenshot: async () => {
      t.fail('screenshot')
    }
  })
  page._client = () => ({
    ...listeningClient,
    send: () => gate
  })
  page.createCDPSession = async () => ({
    send: async method => {
      if (method === 'Page.captureScreenshot') return { data: 'aW1n' }
    },
    detach: async () => {}
  })
  const paint = paintOffscreenFrames(page, {
    goto: createGoto(),
    timeout: 5000,
    omitBackground: true,
    clock: () => () => 0
  })
  const winner = await Promise.race([
    paint.then(() => 'returned'),
    new Promise(resolve => setTimeout(() => resolve('waiting'), 80))
  ])
  t.is(winner, 'waiting')
  finish()
  t.deepEqual(await paint, [{ image: 'aW1n', clip: contentBox }])
})

test('a clip capture ignores a browser client that cannot send', async t => {
  const { page } = createPage({
    frames: [0],
    screenshot: async () => {
      t.fail('screenshot')
    }
  })
  page._client = () => ({ ...listeningClient })
  page.createCDPSession = async () => ({
    send: async method => {
      if (method === 'Page.captureScreenshot') return { data: 'aW1n' }
    },
    detach: async () => {}
  })
  t.deepEqual(
    await paintOffscreenFrames(page, { goto: createGoto(), timeout: 5000, omitBackground: true }),
    [{ image: 'aW1n', clip: contentBox }]
  )
})

test('a clip capture uses its own session and detaches it', async t => {
  const commands = []
  let detached = 0
  const { page } = createPage({
    frames: [0],
    screenshot: async () => {
      t.fail('screenshot')
    }
  })
  page._client = () => ({
    ...listeningClient,
    send: async method => {
      commands.push(`primary:${method}`)
    }
  })
  page.createCDPSession = async () => ({
    send: async method => {
      commands.push(method)
      if (method === 'Page.captureScreenshot') return { data: 'aW1n' }
    },
    detach: async () => {
      detached += 1
    }
  })
  t.deepEqual(
    await paintOffscreenFrames(page, { goto: createGoto(), timeout: 5000, omitBackground: true }),
    [{ image: 'aW1n', clip: contentBox }]
  )
  t.is(detached, 1)
  t.deepEqual(commands, [
    'Emulation.setDefaultBackgroundColorOverride',
    'Page.captureScreenshot',
    'primary:Emulation.setDefaultBackgroundColorOverride'
  ])
})

test('a timed out clip capture is detached before the painter returns', async t => {
  let detached = false
  const cleared = []
  const { page } = createPage({
    frames: [0],
    screenshot: async () => {
      t.fail('screenshot')
    }
  })
  page._client = () => ({
    ...listeningClient,
    send: async method => {
      cleared.push(method)
    }
  })
  let sessionSends = 0
  page.createCDPSession = async () => ({
    send: () => {
      sessionSends += 1
      if (sessionSends > 1) return new Promise(() => {})
      return Promise.resolve()
    },
    detach: async () => {
      detached = true
    }
  })
  const started = Date.now()
  const shots = await paintOffscreenFrames(page, {
    goto: createGoto(),
    timeout: 400,
    omitBackground: true,
    clock: () => () => 0
  })
  t.true(Date.now() - started < 2000, String(Date.now() - started))
  t.deepEqual(shots, [])
  t.true(detached)
  t.deepEqual(cleared, ['Emulation.setDefaultBackgroundColorOverride'])
})

test('a clip capture without a transparent background still returns the image', async t => {
  const cleared = []
  let detached = 0
  const { page } = createPage({
    frames: [0],
    screenshot: async () => {
      t.fail('screenshot')
    }
  })
  page._client = () => ({
    ...listeningClient,
    send: async method => {
      cleared.push(method)
    }
  })
  page.createCDPSession = async () => ({
    send: async method => {
      if (method === 'Page.captureScreenshot') return { data: 'aW1n' }
      t.fail(method)
    },
    detach: async () => {
      detached += 1
    }
  })
  t.deepEqual(
    await paintOffscreenFrames(page, { goto: createGoto(), timeout: 5000, omitBackground: false }),
    [{ image: 'aW1n', clip: contentBox }]
  )
  t.is(detached, 1)
  t.deepEqual(cleared, [])
})

test('a clip session that opens after the slice does not capture', async t => {
  let open
  const opened = new Promise(resolve => {
    open = resolve
  })
  let captured = false
  let detached = false
  const { page } = createPage({
    frames: [0],
    screenshot: async () => {
      t.fail('screenshot')
    }
  })
  page.createCDPSession = () =>
    opened.then(() => ({
      send: async method => {
        if (method === 'Page.captureScreenshot') captured = true
        return { data: 'aW1n' }
      },
      detach: async () => {
        detached = true
      }
    }))
  t.deepEqual(
    await paintOffscreenFrames(page, {
      goto: createGoto(),
      timeout: 300,
      omitBackground: false,
      clock: () => () => 0
    }),
    []
  )
  open()
  await new Promise(resolve => setTimeout(resolve, 50))
  t.false(captured)
  t.true(detached)
})

test('a transparent clip that finishes after the slice does not capture', async t => {
  let finishColor
  const color = new Promise(resolve => {
    finishColor = resolve
  })
  let captured = false
  let detached = 0
  const { page } = createPage({
    frames: [0],
    screenshot: async () => {
      t.fail('screenshot')
    }
  })
  page._client = () => ({ ...listeningClient, send: async () => {} })
  page.createCDPSession = async () => ({
    send: method => {
      if (method === 'Emulation.setDefaultBackgroundColorOverride') return color
      if (method === 'Page.captureScreenshot') {
        captured = true
        return { data: 'aW1n' }
      }
    },
    detach: async () => {
      detached += 1
    }
  })
  t.deepEqual(
    await paintOffscreenFrames(page, {
      goto: createGoto(),
      timeout: 300,
      omitBackground: true,
      clock: () => () => 0
    }),
    []
  )
  finishColor()
  await new Promise(resolve => setTimeout(resolve, 50))
  t.false(captured)
  t.is(detached, 1)
})

test('a timed out clip without a transparent background does not clear it', async t => {
  const cleared = []
  let detached = false
  const { page } = createPage({
    frames: [0],
    screenshot: async () => {
      t.fail('screenshot')
    }
  })
  page._client = () => ({
    ...listeningClient,
    send: async method => {
      cleared.push(method)
    }
  })
  page.createCDPSession = async () => ({
    send: () => new Promise(() => {}),
    detach: async () => {
      detached = true
    }
  })
  const shots = await paintOffscreenFrames(page, {
    goto: createGoto(),
    timeout: 400,
    omitBackground: false,
    clock: () => () => 0
  })
  t.deepEqual(shots, [])
  t.true(detached)
  t.deepEqual(cleared, [])
})

const paintOrHung = (page, options) =>
  Promise.race([
    paintOffscreenFrames(page, options),
    new Promise(resolve => setTimeout(() => resolve('hung'), 2000))
  ])

test('a clip detach that never finishes does not hold the painter', async t => {
  const { page } = createPage({
    frames: [0],
    screenshot: async () => {
      t.fail('screenshot')
    }
  })
  page.createCDPSession = async () => ({
    send: async method => {
      if (method === 'Page.captureScreenshot') return { data: 'aW1n' }
    },
    detach: () => new Promise(() => {})
  })
  t.deepEqual(
    await paintOrHung(page, {
      goto: createGoto(),
      timeout: 5000,
      omitBackground: false,
      clock: () => () => 0
    }),
    [{ image: 'aW1n', clip: contentBox }]
  )
})

test('a clip background reset that never finishes does not hold the painter', async t => {
  const { page } = createPage({
    frames: [0],
    screenshot: async () => {
      t.fail('screenshot')
    }
  })
  page._client = () => ({
    ...listeningClient,
    send: () => new Promise(() => {})
  })
  page.createCDPSession = async () => ({
    send: async method => {
      if (method === 'Page.captureScreenshot') return { data: 'aW1n' }
    },
    detach: async () => {}
  })
  t.deepEqual(
    await paintOrHung(page, {
      goto: createGoto(),
      timeout: 5000,
      omitBackground: true,
      clock: () => () => 0
    }),
    [{ image: 'aW1n', clip: contentBox }]
  )
})
