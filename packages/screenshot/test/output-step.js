'use strict'

const { readFile, readdir, stat, writeFile } = require('node:fs/promises')
const fs = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { basename, dirname, join, resolve, sep } = require('node:path')

const debug = require('debug')
const sharp = require('sharp')
const { default: test } = require('ava')

const createScreenshot = require('..')
const {
  claimOutputPath,
  createCapture,
  outputPathClaimCount,
  publishedPathCount,
  publishOutput,
  releaseOutputPath,
  resolveOutputPath
} = createScreenshot
const { CONTEXT_DESTROYED, createGoto, createPage, images } = require('@browserless/test/fake')

const ACTION_BUDGET = 100
const SCROLL_BUDGET = 5000

const privateFile = async (t, name) => {
  const dir = await fs.mkdtemp(join(tmpdir(), `own-${process.pid}-`))
  t.teardown(() => fs.rm(dir, { recursive: true, force: true }))
  return join(dir, name)
}

const expansionsAtCapture = async opts => {
  const { red } = await images()
  let expansions
  const page = createPage({
    screenshot: async () => {
      expansions = page.evaluated.filter(name => name === 'expandTallestScroller').length
      return red
    }
  })
  const goto = createGoto({ action: ACTION_BUDGET })
  await createScreenshot({ goto })(page)('https://example.com', { codeScheme: false, ...opts })
  return expansions
}

test('a viewport capture never expands overflow scrollers', async t => {
  t.is(await expansionsAtCapture({ waitUntil: 'load' }), 0)
  t.is(await expansionsAtCapture({ waitUntil: 'auto' }), 0)
})

test('a full page capture expands overflow scrollers once more before the shot', async t => {
  t.is(await expansionsAtCapture({ waitUntil: 'load', fullPage: true }), 2)
  t.is(await expansionsAtCapture({ waitUntil: 'auto', fullPage: true }), 2)
})

test('a full page capture of a page that never became ready is not expanded', async t => {
  t.is(
    await expansionsAtCapture({ waitUntil: 'auto', fullPage: true, isPageReady: () => false }),
    0
  )
})

const retryBudget = async opts => {
  const { red } = await images()
  let failed = false
  const page = createPage({
    screenshot: async ({ fullPage }) => {
      if (Boolean(fullPage) === Boolean(opts.fullPage) && !failed) {
        failed = true
        throw new Error(CONTEXT_DESTROYED)
      }
      return red
    }
  })
  const goto = createGoto()
  goto.timeouts = { postNavigationStep: () => ACTION_BUDGET, goto: () => SCROLL_BUDGET }
  await createScreenshot({ goto })(page)('https://example.com', { codeScheme: false, ...opts })
  return goto.waits.at(-1).timeout
}

test('a capture retried after a navigation waits inside the action budget', async t => {
  const timeout = await retryBudget({ waitUntil: 'load' })
  t.true(timeout > 0 && timeout <= ACTION_BUDGET, `${timeout}`)
})

test('an auto full page capture retried after a navigation waits inside the scroll budget', async t => {
  const timeout = await retryBudget({ waitUntil: 'auto', fullPage: true })
  t.true(timeout > ACTION_BUDGET && timeout <= SCROLL_BUDGET, `${timeout}`)
})

const watchOffscreenPaint = page => {
  const seen = []
  const evaluate = page.mainFrame().isolatedRealm().evaluate
  page.mainFrame = () => ({
    isolatedRealm: () => ({
      evaluate,
      evaluateHandle: async () => {
        seen.push(page.evaluated.filter(name => name === 'expandTallestScroller').length)
        return { getProperties: async () => new Map(), dispose: async () => {} }
      }
    })
  })
  return seen
}

for (const waitUntil of ['auto', 'load']) {
  test(`a viewport capture does not paint offscreen frames (${waitUntil})`, async t => {
    const page = createPage()
    const seen = watchOffscreenPaint(page)
    const goto = createGoto({ action: ACTION_BUDGET })
    await createScreenshot({ goto })(page)('https://example.com', { codeScheme: false, waitUntil })
    t.deepEqual(seen, [])
  })

  test(`a full page capture paints offscreen frames after overflow is expanded (${waitUntil})`, async t => {
    const page = createPage()
    const seen = watchOffscreenPaint(page)
    const goto = createGoto({ action: ACTION_BUDGET })
    await createScreenshot({ goto })(page)('https://example.com', {
      codeScheme: false,
      fullPage: true,
      waitUntil
    })
    t.deepEqual(seen, [2])
  })
}

test('a full page that resizes the viewport does not paint offscreen frames', async t => {
  const page = createPage()
  const seen = watchOffscreenPaint(page)
  const goto = createGoto({ action: ACTION_BUDGET })
  await createScreenshot({ goto })(page)('https://example.com', {
    codeScheme: false,
    fullPage: true,
    captureBeyondViewport: false,
    waitUntil: 'load'
  })
  t.deepEqual(seen, [])
})

test('a full page at capture scale still paints when the viewport stays put', async t => {
  const page = createPage({
    pageFunctions: {
      readDocumentScrollSize: () => ({ width: 10000, height: 10000 })
    }
  })
  const seen = watchOffscreenPaint(page)
  const goto = createGoto({ action: ACTION_BUDGET })
  await createScreenshot({ goto })(page)('https://example.com', {
    codeScheme: false,
    fullPage: true,
    captureBeyondViewport: false,
    waitUntil: 'load'
  })
  t.deepEqual(seen, [2])
})

test('a full page the viewport can hold does not paint when the viewport will grow', async t => {
  const page = createPage({
    pageFunctions: {
      readDocumentScrollSize: () => ({ width: 800, height: 600 })
    }
  })
  const seen = watchOffscreenPaint(page)
  const goto = createGoto({ action: ACTION_BUDGET })
  await createScreenshot({ goto })(page)('https://example.com', {
    codeScheme: false,
    fullPage: true,
    captureBeyondViewport: false,
    waitUntil: 'load'
  })
  t.deepEqual(seen, [])
})

test('a clip capture still places a snapshot when the viewport stays the same size', async t => {
  const { red, white } = await images()
  const box = { x: 4, y: 0, width: 4, height: 4 }
  const element = {
    evaluate: async fn => {
      if (fn.name === 'readContentBox') return box
      if (fn.name === 'scrollToFirstRow') return true
      throw new Error(`unexpected evaluate ${fn.name}`)
    },
    contentFrame: async () => ({
      isolatedRealm: () => ({
        evaluate: async fn => fn.name === 'nextPaint'
      })
    })
  }
  const page = createPage({
    screenshot: async opts => (opts.encoding === 'base64' ? red.toString('base64') : white),
    pageFunctions: {
      readDocumentScrollSize: () => ({ width: 4000, height: 40000 })
    }
  })
  const evaluate = page.mainFrame().isolatedRealm().evaluate
  page.mainFrame = () => ({
    isolatedRealm: () => ({
      evaluate,
      evaluateHandle: async () => ({
        getProperties: async () =>
          new Map([['0', { asElement: () => element, dispose: async () => {} }]]),
        dispose: async () => {}
      })
    })
  })
  const goto = createGoto({ action: ACTION_BUDGET })
  const shot = await createScreenshot({ goto })(page)('https://example.com', {
    codeScheme: false,
    fullPage: true,
    clip: { x: 0, y: 0, width: 20, height: 20 },
    captureBeyondViewport: false,
    waitUntil: 'load'
  })
  t.deepEqual(await pixel(shot, 4, 0), [255, 0, 0])
})

test('a page that shrinks before the shot does not place snapshots on a resized viewport', async t => {
  const { red, white } = await images()
  const box = { x: 4, y: 0, width: 4, height: 4 }
  const element = {
    evaluate: async fn => {
      if (fn.name === 'readContentBox') return box
      if (fn.name === 'scrollToFirstRow') return true
      throw new Error(`unexpected evaluate ${fn.name}`)
    },
    contentFrame: async () => ({
      isolatedRealm: () => ({
        evaluate: async fn => fn.name === 'nextPaint'
      })
    })
  }
  let reads = 0
  const shots = []
  const page = createPage({
    screenshot: async opts => {
      shots.push(opts.encoding)
      return opts.encoding === 'base64' ? red.toString('base64') : white
    },
    pageFunctions: {
      readDocumentScrollSize: () => {
        reads += 1
        return reads === 1 ? { width: 4000, height: 40000 } : { width: 800, height: 600 }
      }
    }
  })
  const evaluate = page.mainFrame().isolatedRealm().evaluate
  page.mainFrame = () => ({
    isolatedRealm: () => ({
      evaluate,
      evaluateHandle: async () => ({
        getProperties: async () =>
          new Map([['0', { asElement: () => element, dispose: async () => {} }]]),
        dispose: async () => {}
      })
    })
  })
  const goto = createGoto({ action: ACTION_BUDGET })
  const shot = await createScreenshot({ goto })(page)('https://example.com', {
    codeScheme: false,
    fullPage: true,
    captureBeyondViewport: false,
    waitUntil: 'load'
  })
  t.true(shots.includes('base64'))
  t.deepEqual(await pixel(shot, 4, 0), [255, 255, 255])
})

test('a full page capture that never became ready does not paint offscreen frames', async t => {
  const page = createPage()
  const seen = watchOffscreenPaint(page)
  const goto = createGoto({ action: ACTION_BUDGET })
  await createScreenshot({ goto })(page)('https://example.com', {
    codeScheme: false,
    fullPage: true,
    waitUntil: 'auto',
    isPageReady: () => false
  })
  t.deepEqual(seen, [])
})

test('a full page capture paints offscreen frames again after a navigation retry', async t => {
  const { red } = await images()
  let failed = false
  const page = createPage({
    screenshot: async () => {
      if (!failed) {
        failed = true
        throw new Error(CONTEXT_DESTROYED)
      }
      return red
    }
  })
  const seen = watchOffscreenPaint(page)
  const goto = createGoto()
  goto.timeouts = { postNavigationStep: () => ACTION_BUDGET, goto: () => SCROLL_BUDGET }
  await createScreenshot({ goto })(page)('https://example.com', {
    codeScheme: false,
    fullPage: true,
    waitUntil: 'load'
  })
  t.deepEqual(seen, [2, 3])
})

const pixel = async (png, x, y) => {
  const { data } = await sharp(png)
    .extract({ left: x, top: y, width: 1, height: 1 })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return [...data]
}

test('a paint that throws still returns the capture', async t => {
  const { red } = await images()
  const page = createPage({ screenshot: async () => red })
  const evaluate = page.mainFrame().isolatedRealm().evaluate
  page.mainFrame = () => ({
    isolatedRealm: () => ({
      evaluate,
      evaluateHandle () {
        throw new Error('paint failed')
      }
    })
  })
  const goto = createGoto({ action: ACTION_BUDGET })
  const shot = await createScreenshot({ goto })(page)('https://example.com', {
    codeScheme: false,
    fullPage: true,
    waitUntil: 'load'
  })
  t.deepEqual(shot, red)
  t.is(page.evaluated.filter(name => name === 'readDocumentScrollSize').length, 1)
})

test('a refused frame is placed with the same scale as the full page capture', async t => {
  const { red, white } = await images()
  const box = { x: 4, y: 0, width: 4, height: 4 }
  const element = {
    evaluate: async fn => {
      if (fn.name === 'readContentBox') return box
      if (fn.name === 'scrollToFirstRow') return true
      throw new Error(`unexpected evaluate ${fn.name}`)
    },
    contentFrame: async () => ({
      isolatedRealm: () => ({
        evaluate: async fn => fn.name === 'nextPaint'
      })
    })
  }
  const handle = {
    asElement: () => element,
    dispose: async () => {}
  }
  let reads = 0
  const page = createPage({
    screenshot: async opts => (opts.encoding === 'base64' ? red.toString('base64') : white),
    pageFunctions: {
      readDocumentScrollSize: () => {
        reads += 1
        return reads === 1 ? { width: 4000, height: 40000 } : { width: 800, height: 600 }
      }
    }
  })
  const evaluate = page.mainFrame().isolatedRealm().evaluate
  page.mainFrame = () => ({
    isolatedRealm: () => ({
      evaluate,
      evaluateHandle: async () => ({
        getProperties: async () => new Map([['0', handle]]),
        dispose: async () => {}
      })
    })
  })
  const goto = createGoto({ action: ACTION_BUDGET })
  const shot = await createScreenshot({ goto })(page)('https://example.com', {
    codeScheme: false,
    fullPage: true,
    waitUntil: 'load'
  })
  t.deepEqual(await pixel(shot, 2, 0), [255, 0, 0])
  t.deepEqual(await pixel(shot, 4, 0), [255, 255, 255])
})

test('a snapshot stays at scale 1 when the document size is missing', async t => {
  const { red, white } = await images()
  const box = { x: 4, y: 0, width: 4, height: 4 }
  const element = {
    evaluate: async fn => {
      if (fn.name === 'readContentBox') return box
      if (fn.name === 'scrollToFirstRow') return true
      throw new Error(`unexpected evaluate ${fn.name}`)
    },
    contentFrame: async () => ({
      isolatedRealm: () => ({
        evaluate: async fn => fn.name === 'nextPaint'
      })
    })
  }
  const page = createPage({
    screenshot: async opts => (opts.encoding === 'base64' ? red.toString('base64') : white)
  })
  const evaluate = page.mainFrame().isolatedRealm().evaluate
  page.mainFrame = () => ({
    isolatedRealm: () => ({
      evaluate,
      evaluateHandle: async () => ({
        getProperties: async () =>
          new Map([['0', { asElement: () => element, dispose: async () => {} }]]),
        dispose: async () => {}
      })
    })
  })
  const goto = createGoto({ action: ACTION_BUDGET })
  const shot = await createScreenshot({ goto })(page)('https://example.com', {
    codeScheme: false,
    fullPage: true,
    waitUntil: 'load'
  })
  t.deepEqual(await pixel(shot, 4, 0), [255, 0, 0])
  t.deepEqual(await pixel(shot, 2, 0), [255, 255, 255])
})

test('offscreen paint uses the post-navigation budget', async t => {
  const page = createPage()
  const goto = createGoto({ action: ACTION_BUDGET })
  const timeouts = []
  const run = goto.run
  let painting = false
  const evaluate = page.mainFrame().isolatedRealm().evaluate
  page.mainFrame = () => ({
    isolatedRealm: () => ({
      evaluate,
      evaluateHandle: async () => {
        painting = true
        return { getProperties: async () => new Map(), dispose: async () => {} }
      }
    })
  })
  goto.run = options => {
    if (painting) timeouts.push(options.timeout)
    return run(options)
  }
  await createScreenshot({ goto })(page)('https://example.com', {
    codeScheme: false,
    fullPage: true,
    timeout: 20000,
    waitUntil: 'load'
  })
  t.true(timeouts.length > 0 && timeouts.every(value => value <= ACTION_BUDGET))
})

test('a composited full page replaces the file written before the snapshots', async t => {
  const { red, white } = await images()
  const box = { x: 4, y: 0, width: 4, height: 4 }
  const element = {
    evaluate: async fn => {
      if (fn.name === 'readContentBox') return box
      if (fn.name === 'scrollToFirstRow') return true
      throw new Error(`unexpected evaluate ${fn.name}`)
    },
    contentFrame: async () => ({
      isolatedRealm: () => ({
        evaluate: async fn => fn.name === 'nextPaint'
      })
    })
  }
  const page = createPage({
    screenshot: async opts => (opts.encoding === 'base64' ? red.toString('base64') : white)
  })
  const evaluate = page.mainFrame().isolatedRealm().evaluate
  page.mainFrame = () => ({
    isolatedRealm: () => ({
      evaluate,
      evaluateHandle: async () => ({
        getProperties: async () =>
          new Map([['0', { asElement: () => element, dispose: async () => {} }]]),
        dispose: async () => {}
      })
    })
  })
  const filepath = await privateFile(t, 'offscreen.png')
  const shot = await createScreenshot({ goto: createGoto({ action: ACTION_BUDGET }) })(page)(
    'https://example.com',
    { codeScheme: false, fullPage: true, path: filepath, waitUntil: 'load' }
  )
  t.deepEqual(await readFile(filepath), shot)
  t.deepEqual(await pixel(shot, 4, 0), [255, 0, 0])
})

test('a capture writes its file without giving the path to the browser', async t => {
  const { red } = await images()
  const seen = []
  const page = createPage({
    screenshot: async opts => {
      seen.push(opts.path)
      return red
    }
  })
  const filepath = await privateFile(t, 'direct.png')
  const shot = await createScreenshot({ goto: createGoto({ action: ACTION_BUDGET }) })(page)(
    'https://example.com',
    { codeScheme: false, fullPage: true, path: filepath, waitUntil: 'load' }
  )
  t.true(seen.length > 0 && seen.every(path => path === undefined))
  t.deepEqual(await readFile(filepath), shot)
})

test('a path extension selects the screenshot type', async t => {
  const { red } = await images()
  for (const [extension, type] of [
    ['png', 'png'],
    ['jpg', 'jpeg'],
    ['jpeg', 'jpeg'],
    ['webp', 'webp']
  ]) {
    const seen = []
    const page = createPage({
      screenshot: async opts => {
        seen.push(opts)
        return red
      }
    })
    const filepath = await privateFile(t, `type.${extension}`)
    await createScreenshot({ goto: createGoto() })(page)('https://example.com', {
      codeScheme: false,
      path: filepath,
      ...(type === 'png' ? {} : { quality: 80 })
    })
    t.is(seen[0].path, undefined)
    t.is(seen[0].type, type)
    if (type !== 'png') t.is(seen[0].quality, 80)
  }
})

test('a failed newer capture does not keep an older one from writing', async t => {
  const { red } = await images()
  const filepath = await privateFile(t, 'falls.png')
  let releaseOlder
  const olderGate = new Promise(resolve => {
    releaseOlder = resolve
  })
  let olderStarted
  const olderReady = new Promise(resolve => {
    olderStarted = resolve
  })
  let first = true
  const screenshot = async () => {
    if (first) {
      first = false
      olderStarted()
      await olderGate
      return red
    }
    throw new Error('newer failed')
  }
  const older = createScreenshot({ goto: createGoto() })(createPage({ screenshot }))(
    'https://example.com',
    { codeScheme: false, path: filepath }
  )
  await olderReady
  const error = await createScreenshot({ goto: createGoto() })(createPage({ screenshot }))(
    'https://example.com',
    { codeScheme: false, path: filepath }
  ).then(
    () => null,
    reason => reason
  )
  t.is(error.message, 'newer failed')
  releaseOlder()
  const shot = await older
  t.deepEqual(await readFile(filepath), shot)
})

test('an older viewport capture does not replace a newer file', async t => {
  const { red, green } = await images()
  const filepath = await privateFile(t, 'order.png')
  let releaseOlder
  const olderGate = new Promise(resolve => {
    releaseOlder = resolve
  })
  let olderStarted
  const olderReady = new Promise(resolve => {
    olderStarted = resolve
  })
  let first = true
  const screenshot = async () => {
    if (first) {
      first = false
      olderStarted()
      await olderGate
      return red
    }
    return green
  }
  const older = createScreenshot({ goto: createGoto() })(createPage({ screenshot }))(
    'https://example.com',
    { codeScheme: false, path: filepath }
  )
  await olderReady
  await createScreenshot({ goto: createGoto() })(createPage({ screenshot }))(
    'https://example.com',
    {
      codeScheme: false,
      path: filepath
    }
  )
  t.deepEqual(await readFile(filepath), green)
  releaseOlder()
  await older
  t.deepEqual(await readFile(filepath), green)
})

test('a finished middle claim does not block an older writer', async t => {
  const { red } = await images()
  const filepath = await privateFile(t, 'middle.png')
  const release = []
  const ready = []
  const gates = [0, 1, 2].map(() => new Promise(resolve => release.push(resolve)))
  const started = [0, 1, 2].map(() => new Promise(resolve => ready.push(resolve)))
  let turn = 0
  const screenshot = async () => {
    const index = turn++
    ready[index]()
    await gates[index]
    if (index === 0) return red
    throw new Error(`capture ${index} failed`)
  }
  const shoot = () =>
    createScreenshot({ goto: createGoto() })(createPage({ screenshot }))('https://example.com', {
      codeScheme: false,
      path: filepath
    })
  const older = shoot()
  await started[0]
  const middle = shoot()
  await started[1]
  const newest = shoot()
  await started[2]
  release[1]()
  const middleError = await middle.then(
    () => null,
    reason => reason
  )
  t.is(middleError.message, 'capture 1 failed')
  release[2]()
  const newestError = await newest.then(
    () => null,
    reason => reason
  )
  t.is(newestError.message, 'capture 2 failed')
  release[0]()
  const shot = await older
  t.deepEqual(await readFile(filepath), shot)
})

test('a published file stays after a newer capture fails', async t => {
  const { red, green } = await images()
  const filepath = await privateFile(t, 'stays.png')
  let releaseOlder
  const olderGate = new Promise(resolve => {
    releaseOlder = resolve
  })
  let olderStarted
  const olderReady = new Promise(resolve => {
    olderStarted = resolve
  })
  let releaseNewest
  const newestGate = new Promise(resolve => {
    releaseNewest = resolve
  })
  let newestStarted
  const newestReady = new Promise(resolve => {
    newestStarted = resolve
  })
  let turn = 0
  const screenshot = async () => {
    const index = turn++
    if (index === 0) {
      olderStarted()
      await olderGate
      return red
    }
    if (index === 1) return green
    newestStarted()
    await newestGate
    throw new Error('newest failed')
  }
  const shoot = () =>
    createScreenshot({ goto: createGoto() })(createPage({ screenshot }))('https://example.com', {
      codeScheme: false,
      path: filepath
    })
  const older = shoot()
  await olderReady
  let newest
  const realRename = fs.rename
  fs.rename = async (from, to) => {
    if (basename(String(to)) === basename(filepath) && newest === undefined) {
      newest = shoot()
      await newestReady
    }
    return realRename(from, to)
  }
  try {
    await shoot()
    t.deepEqual(await readFile(filepath), green)
    releaseNewest()
    const newestError = await newest.then(
      () => null,
      reason => reason
    )
    t.is(newestError.message, 'newest failed')
    releaseOlder()
    await older
    t.deepEqual(await readFile(filepath), green)
  } finally {
    fs.rename = realRename
  }
})

test('a finished writer does not drop a newer claim', async t => {
  const { red, green } = await images()
  const filepath = await privateFile(t, 'newer.png')
  let releaseNewest
  const newestGate = new Promise(resolve => {
    releaseNewest = resolve
  })
  let newestStarted
  const newestReady = new Promise(resolve => {
    newestStarted = resolve
  })
  let turn = 0
  const screenshot = async () => {
    const index = turn++
    if (index === 0) return green
    newestStarted()
    await newestGate
    return red
  }
  const shoot = () =>
    createScreenshot({ goto: createGoto() })(createPage({ screenshot }))('https://example.com', {
      codeScheme: false,
      path: filepath
    })
  let newest
  const realRename = fs.rename
  fs.rename = async (from, to) => {
    if (basename(String(to)) === basename(filepath) && newest === undefined) {
      newest = shoot()
      await newestReady
    }
    return realRename(from, to)
  }
  try {
    const writer = await shoot()
    t.deepEqual(writer, green)
    t.deepEqual(await readFile(filepath), green)
    releaseNewest()
    const shot = await newest
    t.deepEqual(shot, red)
    t.deepEqual(await readFile(filepath), red)
  } finally {
    fs.rename = realRename
  }
})

test('a claim that already left does not clear a newer one', async t => {
  const filepath = await privateFile(t, 'left.png')
  const claim = claimOutputPath(filepath)
  let newer
  const realRename = fs.rename
  fs.rename = async (from, to) => {
    newer = claimOutputPath(filepath)
    releaseOutputPath(filepath, claim)
    return realRename(from, to)
  }
  try {
    await publishOutput(filepath, Buffer.from('old'), claim)
    await publishOutput(filepath, Buffer.from('new'), newer)
    t.is(await readFile(filepath, 'utf8'), 'new')
  } finally {
    fs.rename = realRename
  }
})

test('a failed capture releases its claim', async t => {
  const before = outputPathClaimCount()
  const filepath = await privateFile(t, 'gone.png')
  const error = await createScreenshot({ goto: createGoto() })(
    createPage({
      screenshot: async () => {
        throw new Error('shot failed')
      }
    })
  )('https://example.com', { codeScheme: false, path: filepath }).then(
    () => null,
    reason => reason
  )
  t.is(error.message, 'shot failed')
  t.is(outputPathClaimCount(), before)
})

test('a claim released before publication does not write', async t => {
  const filepath = await privateFile(t, 'early.png')
  const claim = claimOutputPath(filepath)
  await publishOutput(filepath, Buffer.from('late'), claim, async () => {
    releaseOutputPath(filepath, claim)
  })
  const written = await readFile(filepath, 'utf8').then(
    () => true,
    () => false
  )
  t.false(written)
})

test('a claim released during rename still keeps its file', async t => {
  const filepath = await privateFile(t, 'sole.png')
  const claim = claimOutputPath(filepath)
  const realRename = fs.rename
  fs.rename = async (from, to) => {
    releaseOutputPath(filepath, claim)
    return realRename(from, to)
  }
  try {
    await publishOutput(filepath, Buffer.from('kept'), claim)
    t.is(await readFile(filepath, 'utf8'), 'kept')
  } finally {
    fs.rename = realRename
  }
})

test('a staged capture still writes when a newer claim fails', async t => {
  const filepath = await privateFile(t, 'staged.png')
  const older = claimOutputPath(filepath)
  let newer
  await publishOutput(filepath, Buffer.from('kept'), older, async () => {
    newer = claimOutputPath(filepath)
  })
  const written = await readFile(filepath, 'utf8').then(
    () => true,
    () => false
  )
  t.false(written)
  await releaseOutputPath(filepath, newer)
  t.is(await readFile(filepath, 'utf8'), 'kept')
})

test('a capture that already finished still writes when a newer claim fails', async t => {
  const { red } = await images()
  const filepath = await privateFile(t, 'held.png')
  let releaseNewer
  const newerGate = new Promise(resolve => {
    releaseNewer = resolve
  })
  let newerStarted
  const newerReady = new Promise(resolve => {
    newerStarted = resolve
  })
  let turn = 0
  const screenshot = async () => {
    const index = turn++
    if (index === 0) return red
    newerStarted()
    await newerGate
    throw new Error('newer failed')
  }
  const shoot = () =>
    createScreenshot({ goto: createGoto() })(createPage({ screenshot }))('https://example.com', {
      codeScheme: false,
      path: filepath
    })
  let newer
  const realWrite = fs.writeFile
  fs.writeFile = async (file, bytes, options) => {
    if (String(file).endsWith('.part') && newer === undefined) {
      newer = shoot()
      await newerReady
    }
    return realWrite(file, bytes, options)
  }
  try {
    const shot = await shoot()
    t.deepEqual(shot, red)
    const early = await readFile(filepath).then(
      () => true,
      () => false
    )
    t.false(early)
    releaseNewer()
    const error = await newer.then(
      () => null,
      reason => reason
    )
    t.is(error.message, 'newer failed')
    t.deepEqual(await readFile(filepath), shot)
  } finally {
    fs.writeFile = realWrite
  }
})

test('a staging file keeps a private mode when umask strips it', async t => {
  const filepath = await privateFile(t, 'umask.png')
  const claim = claimOutputPath(filepath)
  await publishOutput(filepath, Buffer.from('png'), claim, async () => {
    const directory = dirname(filepath)
    const name = (await readdir(directory)).find(entry => entry.endsWith('.part'))
    await fs.chmod(join(directory, name), 0o400)
  })
  t.is((await stat(filepath)).mode & 0o777, 0o600)
})

test('a staged publish waits for the write already in flight', async t => {
  const filepath = await privateFile(t, 'inflight.png')
  const older = claimOutputPath(filepath)
  let newer
  await publishOutput(filepath, Buffer.from('kept'), older, async () => {
    newer = claimOutputPath(filepath)
  })
  let releaseRename
  const renameGate = new Promise(resolve => {
    releaseRename = resolve
  })
  let enteredRename
  const entered = new Promise(resolve => {
    enteredRename = resolve
  })
  const realRename = fs.rename
  fs.rename = async (from, to) => {
    if (to === filepath) {
      enteredRename()
      await renameGate
    }
    return realRename(from, to)
  }
  try {
    const first = releaseOutputPath(filepath, newer)
    await entered
    let secondResolved = false
    const second = releaseOutputPath(filepath, older).then(() => {
      secondResolved = true
    })
    await new Promise(resolve => setImmediate(resolve))
    t.false(secondResolved)
    releaseRename()
    await first
    await second
    t.true(secondResolved)
    t.is(await readFile(filepath, 'utf8'), 'kept')
  } finally {
    fs.rename = realRename
  }
})

test('a long destination name still gets a staging file', async t => {
  const dir = await fs.mkdtemp(join(tmpdir(), `own-${process.pid}-long-`))
  const filepath = join(dir, `${'a'.repeat(251)}.png`)
  const claim = claimOutputPath(filepath)
  try {
    await publishOutput(filepath, Buffer.from('png'), claim)
    t.is(await readFile(filepath, 'utf8'), 'png')
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('a multibyte destination name still gets a staging file', async t => {
  const dir = await fs.mkdtemp(join(tmpdir(), `own-${process.pid}-bytes-`))
  const filepath = join(dir, `x${'🎨'.repeat(61)}.png`)
  const claim = claimOutputPath(filepath)
  const realWrite = fs.writeFile
  const stagingNames = []
  fs.writeFile = async (file, bytes, options) => {
    if (options?.flag === 'wx') stagingNames.push(basename(String(file)))
    return realWrite(file, bytes, options)
  }
  try {
    await publishOutput(filepath, Buffer.from('png'), claim)
    t.is(await readFile(filepath, 'utf8'), 'png')
    t.true(stagingNames.length > 0)
    for (const name of stagingNames) {
      t.true(Buffer.byteLength(name) <= 255)
      t.false(name.includes('\uFFFD'))
    }
  } finally {
    fs.writeFile = realWrite
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('a symlinked directory shares one claim', async t => {
  const dir = await fs.mkdtemp(join(tmpdir(), `own-${process.pid}-dirlink-`))
  const real = join(dir, 'real')
  await fs.mkdir(real)
  const link = join(dir, 'link')
  await fs.symlink(real, link)
  try {
    const viaLink = await resolveOutputPath(join(link, 'shot.png'))
    const viaReal = await resolveOutputPath(join(real, 'shot.png'))
    t.is(viaLink, viaReal)
    const older = claimOutputPath(viaLink)
    const newer = claimOutputPath(viaReal)
    await publishOutput(viaReal, Buffer.from('new'), newer)
    await publishOutput(viaLink, Buffer.from('old'), older)
    t.is(await readFile(viaReal, 'utf8'), 'new')
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('an exclusive staging collision retries', async t => {
  const filepath = await privateFile(t, 'exist.png')
  const claim = claimOutputPath(filepath)
  let exclusive = 0
  const realWrite = fs.writeFile
  fs.writeFile = async (file, bytes, options) => {
    if (options?.flag === 'wx' && exclusive++ === 0) {
      const error = new Error('exists')
      error.code = 'EEXIST'
      throw error
    }
    return realWrite(file, bytes, options)
  }
  try {
    await publishOutput(filepath, Buffer.from('png'), claim)
    t.is(await readFile(filepath, 'utf8'), 'png')
    t.true(exclusive >= 2)
  } finally {
    fs.writeFile = realWrite
  }
})

test('a file the process cannot write is left in place', async t => {
  const filepath = await privateFile(t, 'locked.png')
  await writeFile(filepath, 'kept', { mode: 0o644 })
  await fs.chmod(filepath, 0o444)
  const claim = claimOutputPath(filepath)
  try {
    const error = await publishOutput(filepath, Buffer.from('new'), claim).then(
      () => null,
      reason => reason
    )
    t.is(error?.code, 'EACCES')
    t.is(await readFile(filepath, 'utf8'), 'kept')
  } finally {
    await fs.chmod(filepath, 0o644)
  }
})

test('equivalent paths share one claim', async t => {
  const { red, green } = await images()
  const dir = await fs.mkdtemp(join(tmpdir(), `own-${process.pid}-eq-`))
  const plain = join(dir, 'shot.png')
  const dotted = `${dir}/./shot.png`
  let releaseOlder
  const olderGate = new Promise(resolve => {
    releaseOlder = resolve
  })
  let olderStarted
  const olderReady = new Promise(resolve => {
    olderStarted = resolve
  })
  let turn = 0
  const screenshot = async () => {
    const index = turn++
    if (index === 0) {
      olderStarted()
      await olderGate
      return red
    }
    return green
  }
  const shoot = file =>
    createScreenshot({ goto: createGoto() })(createPage({ screenshot }))('https://example.com', {
      codeScheme: false,
      path: file
    })
  try {
    const older = shoot(dotted)
    await olderReady
    await shoot(plain)
    t.deepEqual(await readFile(plain), green)
    releaseOlder()
    await older
    t.deepEqual(await readFile(plain), green)
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('a symlink stays and its target receives the screenshot', async t => {
  const { red } = await images()
  const dir = await fs.mkdtemp(join(tmpdir(), `own-${process.pid}-link-`))
  const target = join(dir, 'target.png')
  const link = join(dir, 'shot.png')
  await fs.symlink(target, link)
  const page = createPage({
    screenshot: async () => red
  })
  try {
    const shot = await createScreenshot({ goto: createGoto() })(page)('https://example.com', {
      codeScheme: false,
      path: link
    })
    t.true((await fs.lstat(link)).isSymbolicLink())
    t.deepEqual(await readFile(target), shot)
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('an older overlay does not replace a newer file', async t => {
  const { red, green } = await images()
  const filepath = await privateFile(t, 'overlay.png')
  let releaseOlder
  const olderGate = new Promise(resolve => {
    releaseOlder = resolve
  })
  let olderStarted
  const olderReady = new Promise(resolve => {
    olderStarted = resolve
  })
  let turn = 0
  const screenshot = async () => {
    const index = turn++
    if (index === 0) {
      olderStarted()
      await olderGate
      return red
    }
    return green
  }
  const shoot = overlay =>
    createScreenshot({ goto: createGoto() })(createPage({ screenshot }))('https://example.com', {
      codeScheme: false,
      path: filepath,
      ...(overlay ? { overlay: { background: '#fff' } } : {})
    })
  const older = shoot(true)
  await olderReady
  await shoot(false)
  t.deepEqual(await readFile(filepath), green)
  releaseOlder()
  const info = await older
  t.is(info.format, 'png')
  t.deepEqual(await readFile(filepath), green)
})

const lossyOverlay = async (t, extension, type) => {
  const { red } = await images()
  const filepath = await privateFile(t, `overlay.${extension}`)
  const info = await createScreenshot({ goto: createGoto() })(
    createPage({ screenshot: async () => red })
  )('https://example.com', {
    codeScheme: false,
    path: filepath,
    ...(type ? { type } : {}),
    overlay: { background: '#fff' }
  })
  return { info, file: await readFile(filepath) }
}

test('an overlay written to a lossy path keeps that type', async t => {
  const jpeg = buffer => buffer[0] === 0xff && buffer[1] === 0xd8
  const webp = buffer =>
    buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP'
  const jpg = await lossyOverlay(t, 'jpg')
  t.is(jpg.info.format, 'jpeg')
  t.true(jpeg(jpg.file))
  const dotted = await lossyOverlay(t, 'jpeg')
  t.is(dotted.info.format, 'jpeg')
  t.true(jpeg(dotted.file))
  const encoded = await lossyOverlay(t, 'webp')
  t.is(encoded.info.format, 'webp')
  t.true(webp(encoded.file))
})

test('an overlay type wins over the path extension', async t => {
  const shot = await lossyOverlay(t, 'png', 'webp')
  t.is(shot.info.format, 'webp')
  t.true(
    shot.file.toString('ascii', 0, 4) === 'RIFF' && shot.file.toString('ascii', 8, 12) === 'WEBP'
  )
})

test('an overlay without a path returns the image', async t => {
  const { red } = await images()
  const shot = await createScreenshot({ goto: createGoto() })(
    createPage({ screenshot: async () => red })
  )('https://example.com', { codeScheme: false, overlay: { background: '#fff' } })
  t.true(Buffer.isBuffer(shot))
  t.deepEqual(shot.subarray(0, 4), Buffer.from([0x89, 0x50, 0x4e, 0x47]))
})

test('an overlay option cannot force object output without a path', async t => {
  const { red } = await images()
  const shot = await createScreenshot({ goto: createGoto() })(
    createPage({ screenshot: async () => red })
  )('https://example.com', {
    codeScheme: false,
    encoding: 'base64',
    overlay: { background: '#fff', resolveWithObject: true }
  })
  t.is(typeof shot, 'string')
  t.true(shot.startsWith('iVBOR'))
})

test('a failed publish does not drop an older staged screenshot', async t => {
  const capture = createCapture(createGoto())
  const filepath = await privateFile(t, 'stage.pdf')
  let releaseOlder
  const olderHeld = new Promise(resolve => {
    releaseOlder = resolve
  })
  let olderWaiting
  const olderIsWaiting = new Promise(resolve => {
    olderWaiting = resolve
  })
  const older = capture.output(
    createPage(),
    {
      take: async () => {
        olderWaiting()
        await olderHeld
        return Buffer.from('shot')
      }
    },
    { path: filepath }
  )
  await olderIsWaiting
  let releaseNewer
  const newerHeld = new Promise(resolve => {
    releaseNewer = resolve
  })
  let newerWaiting
  const newerIsWaiting = new Promise(resolve => {
    newerWaiting = resolve
  })
  const newer = capture.output(
    createPage(),
    {
      take: async () => {
        newerWaiting()
        await newerHeld
        return Buffer.from('pdf')
      }
    },
    { path: filepath }
  )
  await newerIsWaiting
  releaseOlder()
  await older
  const realWriteFile = fs.writeFile
  fs.writeFile = async (file, data, options) => {
    if (Buffer.isBuffer(data) && data.toString() === 'pdf') {
      const error = new Error('EIO')
      error.code = 'EIO'
      throw error
    }
    return realWriteFile(file, data, options)
  }
  try {
    releaseNewer()
    const error = await newer.then(
      () => null,
      reason => reason
    )
    t.is(error.code, 'EIO')
    t.is(await readFile(filepath, 'utf8'), 'shot')
  } finally {
    fs.writeFile = realWriteFile
  }
})

test('a trailing slash on the output path does not replace a file', async t => {
  const { red } = await images()
  const filepath = await privateFile(t, 'slash.png')
  await writeFile(filepath, 'old')
  const error = await createScreenshot({ goto: createGoto() })(
    createPage({ screenshot: async () => red })
  )('https://example.com', { codeScheme: false, path: `${filepath}/` }).then(
    () => null,
    reason => reason
  )
  t.is(error.code, 'ENOTDIR')
  t.is(await readFile(filepath, 'utf8'), 'old')
  const dotError = await resolveOutputPath(`${filepath}/.`).then(
    () => null,
    reason => reason
  )
  t.is(dotError.code, 'ENOTDIR')
  t.is(await readFile(filepath, 'utf8'), 'old')
  const missing = `${filepath}.missing/`
  const missingError = await resolveOutputPath(missing).then(
    () => null,
    reason => reason
  )
  t.is(missingError.code, 'ENOENT')
  const directory = dirname(filepath)
  const directoryError = await resolveOutputPath(`${directory}${sep}`).then(
    () => null,
    reason => reason
  )
  t.is(directoryError.code, 'EISDIR')
  const realStat = fs.stat
  fs.stat = async candidate => {
    if (String(candidate).endsWith('/')) return { isDirectory: () => false }
    return realStat(candidate)
  }
  try {
    const fileStat = await resolveOutputPath(`${filepath}/`).then(
      () => null,
      reason => reason
    )
    t.is(fileStat.code, 'ENOTDIR')
  } finally {
    fs.stat = realStat
  }
  const currentPlatform = process.platform
  Object.defineProperty(process, 'platform', { value: 'win32' })
  try {
    const windowsSlash = await resolveOutputPath('C:\\temp\\shot.png\\').then(
      () => null,
      reason => reason
    )
    t.is(windowsSlash.code, 'ENOENT')
    const windowsDot = await resolveOutputPath('C:\\temp\\shot.png\\.').then(
      () => null,
      reason => reason
    )
    t.is(windowsDot.code, 'ENOENT')
    const relativeSlash = await resolveOutputPath('shot.png\\').then(
      () => null,
      reason => reason
    )
    t.is(relativeSlash.code, 'ENOENT')
  } finally {
    Object.defineProperty(process, 'platform', { value: currentPlatform })
  }
})

test('a trailing backslash is a filename when the platform is not windows', async t => {
  if (process.platform === 'win32') {
    const reason = await resolveOutputPath('shot.png\\').then(
      () => null,
      error => error
    )
    t.is(reason.code, 'ENOENT')
    return
  }
  const dir = dirname(await privateFile(t, 'holder.png'))
  const literal = join(dir, 'shot.png\\')
  await writeFile(literal, 'literal')
  const resolved = await resolveOutputPath(literal)
  t.is(await readFile(resolved, 'utf8'), 'literal')
})

test('a frozen output path still writes and can sweep published orders', async t => {
  const { red } = await images()
  const filepath = await privateFile(t, 'frozen.png')
  const before = publishedPathCount()
  const claimsBefore = outputPathClaimCount()
  const opts = Object.freeze({ path: filepath })
  const written = await createCapture(createGoto()).output(
    createPage(),
    { take: async () => red },
    opts
  )
  t.is(opts.path, filepath)
  t.deepEqual(await readFile(filepath), written)
  t.is(outputPathClaimCount(), claimsBefore)
  const other = await privateFile(t, 'after-frozen.png')
  const claim = claimOutputPath(await resolveOutputPath(other))
  await publishOutput(claim.file, red, claim)
  await releaseOutputPath(claim.file, claim)
  t.is(publishedPathCount(), before)
})

test('a path assignment that throws releases its reservation', async t => {
  const { red } = await images()
  const filepath = await privateFile(t, 'throw.png')
  const before = publishedPathCount()
  const opts = {}
  Object.defineProperty(opts, 'path', {
    configurable: true,
    enumerable: true,
    get: () => filepath,
    set () {
      throw new Error('frozen path')
    }
  })
  const error = await t.throwsAsync(
    createCapture(createGoto()).output(createPage(), { take: async () => red }, opts)
  )
  t.is(error.message, 'frozen path')
  const other = await privateFile(t, 'after-throw.png')
  const claim = claimOutputPath(await resolveOutputPath(other))
  await publishOutput(claim.file, Buffer.from('x'), claim)
  await releaseOutputPath(claim.file, claim)
  t.is(publishedPathCount(), before)
})

test('a finished pdf is kept when a newer capture fails', async t => {
  const capture = createCapture(createGoto())
  const filepath = await privateFile(t, 'kept.pdf')
  const destination = await resolveOutputPath(filepath)
  let releasePdf
  const pdfHeld = new Promise(resolve => {
    releasePdf = resolve
  })
  let pdfWaiting
  const pdfIsWaiting = new Promise(resolve => {
    pdfWaiting = resolve
  })
  const printing = capture.output(
    createPage(),
    {
      take: async () => {
        pdfWaiting()
        await pdfHeld
        return Buffer.from('pdf')
      }
    },
    { path: filepath }
  )
  await pdfIsWaiting
  const newer = claimOutputPath(destination)
  releasePdf()
  await printing
  await releaseOutputPath(destination, newer)
  t.is(await readFile(filepath, 'utf8'), 'pdf')
})

test('a path that cannot be resolved releases its reservation', async t => {
  const filepath = await privateFile(t, 'locked.png')
  const destination = await resolveOutputPath(filepath)
  const before = publishedPathCount()
  const realRealpath = fs.realpath
  const denied = async () => {
    const error = new Error('EACCES')
    error.code = 'EACCES'
    throw error
  }
  fs.realpath = denied
  try {
    const screenshotError = await createScreenshot({ goto: createGoto() })(
      createPage({ screenshot: async () => Buffer.from('png') })
    )('https://example.com', { codeScheme: false, path: filepath }).then(
      () => null,
      reason => reason
    )
    t.is(screenshotError.code, 'EACCES')
    const outputError = await createCapture(createGoto())
      .output(createPage(), { take: async () => Buffer.from('pdf') }, { path: filepath })
      .then(
        () => null,
        reason => reason
      )
    t.is(outputError.code, 'EACCES')
  } finally {
    fs.realpath = realRealpath
  }
  await publishOutput(destination, Buffer.from('a'), claimOutputPath(destination))
  t.true(publishedPathCount() <= before)
})

test('a published path is forgotten once nothing is writing it', async t => {
  const first = await privateFile(t, 'forget-a.png')
  const second = await privateFile(t, 'forget-b.png')
  const destinationA = await resolveOutputPath(first)
  const destinationB = await resolveOutputPath(second)
  const before = publishedPathCount()
  await publishOutput(destinationA, Buffer.from('a'), claimOutputPath(destinationA))
  const mid = publishedPathCount()
  t.true(mid <= before)
  await publishOutput(destinationB, Buffer.from('b'), claimOutputPath(destinationB))
  t.is(publishedPathCount(), mid)
})

test('a failed overlay leaves the previous file in place', async t => {
  const { red } = await images()
  const filepath = await privateFile(t, 'overlay-fail.png')
  await writeFile(filepath, 'kept')
  const error = await createScreenshot({ goto: createGoto() })(
    createPage({ screenshot: async () => red })
  )('https://example.com', {
    codeScheme: false,
    overlay: { background: 1 },
    path: filepath,
    waitUntil: 'load'
  }).then(
    () => null,
    reason => reason
  )
  t.truthy(error)
  t.is(await readFile(filepath, 'utf8'), 'kept')
})

test('a finished pdf keeps the file from an older screenshot', async t => {
  const capture = createCapture(createGoto())
  const filepath = await privateFile(t, 'pdf.pdf')
  const destination = await resolveOutputPath(filepath)
  const older = claimOutputPath(destination)
  await capture.output(createPage(), { take: async () => Buffer.from('pdf') }, { path: filepath })
  await publishOutput(destination, Buffer.from('shot'), older)
  t.is(await readFile(filepath, 'utf8'), 'pdf')
})

test('a failed pdf lets an older screenshot write', async t => {
  const capture = createCapture(createGoto())
  const filepath = await privateFile(t, 'pdf-fail.pdf')
  const destination = await resolveOutputPath(filepath)
  const older = claimOutputPath(destination)
  const error = await capture
    .output(
      createPage(),
      {
        take: async () => {
          throw new Error('pdf failed')
        }
      },
      { path: filepath }
    )
    .then(
      () => null,
      reason => reason
    )
  t.is(error.message, 'pdf failed')
  await publishOutput(destination, Buffer.from('shot'), older)
  t.is(await readFile(filepath, 'utf8'), 'shot')
})

test('a capture that rejects without a reason still rejects', async t => {
  const capture = createCapture(createGoto())
  let rejected = false
  try {
    await capture.output(
      createPage(),
      {
        take: () => {
          // eslint-disable-next-line prefer-promise-reject-errors
          return Promise.reject()
        }
      },
      {}
    )
  } catch (error) {
    rejected = true
    t.is(error, undefined)
  }
  t.true(rejected)
})

test('a screenshot that rejects without a reason still rejects', async t => {
  let rejected = false
  try {
    await createScreenshot({ goto: createGoto() })(
      createPage({
        screenshot: async () => {
          // eslint-disable-next-line prefer-promise-reject-errors
          return Promise.reject()
        }
      })
    )('https://example.com', { codeScheme: false })
  } catch (error) {
    rejected = true
    t.is(error, undefined)
  }
  t.true(rejected)
})

test('a viewport capture writes its file without giving the path to the browser', async t => {
  const { red } = await images()
  const seen = []
  const page = createPage({
    screenshot: async opts => {
      seen.push(opts.path)
      return red
    }
  })
  const filepath = await privateFile(t, 'view.png')
  const shot = await createScreenshot({ goto: createGoto() })(page)('https://example.com', {
    codeScheme: false,
    path: filepath
  })
  t.deepEqual(seen, [undefined])
  t.deepEqual(await readFile(filepath), shot)
})

test('a composite that fails leaves the previous file in place', async t => {
  const { red } = await images()
  const box = { x: 4, y: 0, width: 4, height: 4 }
  const element = {
    evaluate: async fn => {
      if (fn.name === 'readContentBox') return box
      if (fn.name === 'scrollToFirstRow') return true
      throw new Error(`unexpected evaluate ${fn.name}`)
    },
    contentFrame: async () => ({
      isolatedRealm: () => ({
        evaluate: async fn => fn.name === 'nextPaint'
      })
    })
  }
  const page = createPage({
    screenshot: async opts =>
      opts.encoding === 'base64' ? red.toString('base64') : Buffer.from('not-an-image')
  })
  const evaluate = page.mainFrame().isolatedRealm().evaluate
  page.mainFrame = () => ({
    isolatedRealm: () => ({
      evaluate,
      evaluateHandle: async () => ({
        getProperties: async () =>
          new Map([['0', { asElement: () => element, dispose: async () => {} }]]),
        dispose: async () => {}
      })
    })
  })
  const filepath = await privateFile(t, 'kept.png')
  await writeFile(filepath, 'kept')
  const error = await createScreenshot({ goto: createGoto({ action: ACTION_BUDGET }) })(page)(
    'https://example.com',
    { codeScheme: false, fullPage: true, path: filepath, waitUntil: 'load' }
  ).then(
    () => null,
    reason => reason
  )
  t.truthy(error)
  t.is(await readFile(filepath, 'utf8'), 'kept')
})

test('a capture that is still the latest writes its file', async t => {
  const filepath = await privateFile(t, 'live.png')
  const before = outputPathClaimCount()
  const claim = claimOutputPath(filepath)
  await publishOutput(filepath, Buffer.from('live'), claim)
  t.is(await readFile(filepath, 'utf8'), 'live')
  t.is(outputPathClaimCount(), before)
  const again = claimOutputPath(filepath)
  await publishOutput(filepath, Buffer.from('next'), again)
  await publishOutput(filepath, Buffer.from('stale'), claim)
  t.is(await readFile(filepath, 'utf8'), 'next')
})

test('a viewport capture releases the path claim', async t => {
  const before = outputPathClaimCount()
  const page = createPage()
  const filepath = await privateFile(t, 'view.png')
  await createScreenshot({ goto: createGoto({ action: ACTION_BUDGET }) })(page)(
    'https://example.com',
    { codeScheme: false, path: filepath, waitUntil: 'load' }
  )
  t.is(outputPathClaimCount(), before)
})

test('a capture that never publishes does not drop a later claim', async t => {
  const filepath = await privateFile(t, 'keep.png')
  let newer
  const page = createPage({
    screenshot: async () => {
      newer = claimOutputPath(filepath)
      return Buffer.from('shot')
    }
  })
  await createScreenshot({ goto: createGoto({ action: ACTION_BUDGET }) })(page)(
    'https://example.com',
    { codeScheme: false, path: filepath, waitUntil: 'load' }
  )
  await publishOutput(filepath, Buffer.from('new'), newer)
  t.is(await readFile(filepath, 'utf8'), 'new')
})

test('an older claim cannot match a later capture of the same path', async t => {
  const filepath = await privateFile(t, 'id.png')
  const older = claimOutputPath(filepath)
  const newer = claimOutputPath(filepath)
  await publishOutput(filepath, Buffer.from('new'), newer, async () => {
    await publishOutput(filepath, Buffer.from('old'), older)
  })
  t.is(await readFile(filepath, 'utf8'), 'new')
})

test('a newer capture keeps the path when an older one finishes after it', async t => {
  const filepath = await privateFile(t, 'late.png')
  const older = claimOutputPath(filepath)
  const newer = claimOutputPath(filepath)
  await publishOutput(filepath, Buffer.from('new'), newer)
  await publishOutput(filepath, Buffer.from('old'), older)
  t.is(await readFile(filepath, 'utf8'), 'new')
})

test('a published file keeps the mode of a private destination', async t => {
  const filepath = await privateFile(t, 'mode.png')
  await writeFile(filepath, 'prior', { mode: 0o644 })
  await fs.chmod(filepath, 0o644)
  const claim = claimOutputPath(filepath)
  let temporaryMode
  await publishOutput(filepath, Buffer.from('png'), claim, async () => {
    const directory = dirname(filepath)
    const name = (await readdir(directory)).find(entry => entry.endsWith('.part'))
    temporaryMode = (await stat(join(directory, name))).mode & 0o777
  })
  t.is(temporaryMode, 0o600)
  t.is((await stat(filepath)).mode & 0o777, 0o644)
  t.is(await readFile(filepath, 'utf8'), 'png')
})

test('a claim taken while the destination mode is read is not overwritten', async t => {
  const filepath = await privateFile(t, 'stat.png')
  const older = claimOutputPath(filepath)
  const realStat = fs.stat
  fs.stat = async (...args) => {
    if (args[0] === filepath) claimOutputPath(filepath)
    return realStat(...args)
  }
  try {
    await publishOutput(filepath, Buffer.from('old'), older)
    const written = await readFile(filepath, 'utf8').then(
      () => true,
      () => false
    )
    t.false(written)
  } finally {
    fs.stat = realStat
  }
})

test('an older rename cannot replace a newer publication', async t => {
  const filepath = await privateFile(t, 'race.png')
  const older = claimOutputPath(filepath)
  const realRename = fs.rename
  let pending
  fs.rename = async (from, to) => {
    if (!pending) {
      const newer = claimOutputPath(filepath)
      pending = publishOutput(filepath, Buffer.from('new'), newer)
      await Promise.race([pending, new Promise(resolve => setTimeout(resolve, 200))])
    }
    return realRename(from, to)
  }
  try {
    await publishOutput(filepath, Buffer.from('old'), older)
    await pending
    t.is(await readFile(filepath, 'utf8'), 'new')
  } finally {
    fs.rename = realRename
  }
})

const partNames = async directory =>
  (await readdir(directory)).filter(name => name.endsWith('.part'))

test('a failed temporary write removes the partial file', async t => {
  const filepath = await privateFile(t, 'partial.png')
  const claim = claimOutputPath(filepath)
  const realWrite = fs.writeFile
  fs.writeFile = async (file, bytes, options) => {
    await realWrite(file, bytes.subarray(0, 1), options)
    throw new Error('disk full')
  }
  try {
    const error = await publishOutput(filepath, Buffer.from('png-bytes'), claim).then(
      () => null,
      reason => reason
    )
    t.is(error.message, 'disk full')
    t.deepEqual(await partNames(dirname(filepath)), [])
  } finally {
    fs.writeFile = realWrite
  }
})

test('a pause that throws removes the temporary file', async t => {
  const filepath = await privateFile(t, 'pause.png')
  const claim = claimOutputPath(filepath)
  const error = await publishOutput(filepath, Buffer.from('png'), claim, async () => {
    throw new Error('paused')
  }).then(
    () => null,
    reason => reason
  )
  t.is(error.message, 'paused')
  t.deepEqual(await partNames(dirname(filepath)), [])
})

const readOnlyDirectory = async (t, name) => {
  const filepath = await privateFile(t, name)
  t.teardown(() => fs.chmod(dirname(filepath), 0o755))
  return filepath
}

const writtenFile = async (filepath, contents) => {
  await writeFile(filepath, contents)
  await fs.chmod(filepath, 0o644)
}

const lockParent = async (t, filepath) => {
  const directory = dirname(filepath)
  await fs.chmod(directory, 0o555)
  const denied = await fs.access(directory, fs.constants.W_OK).then(
    () => null,
    reason => reason
  )
  t.is(denied && denied.code, 'EACCES')
}

test('a writable file in a read-only directory is still replaced', async t => {
  const filepath = await readOnlyDirectory(t, 'ro.png')
  await writtenFile(filepath, 'old')
  await lockParent(t, filepath)
  await publishOutput(filepath, Buffer.from('new'), claimOutputPath(filepath))
  t.is(await readFile(filepath, 'utf8'), 'new')
  t.is((await stat(filepath)).mode & 0o777, 0o644)
  t.deepEqual(await partNames(dirname(filepath)), [])
})

test('a newer capture replaces a staged write in a read-only directory', async t => {
  const filepath = await readOnlyDirectory(t, 'ro-newer.png')
  await writtenFile(filepath, 'old')
  await lockParent(t, filepath)
  const older = claimOutputPath(filepath)
  let newer
  await publishOutput(filepath, Buffer.from('staged'), older, async () => {
    newer = claimOutputPath(filepath)
  })
  t.is(await readFile(filepath, 'utf8'), 'old')
  await releaseOutputPath(filepath, newer)
  t.is(await readFile(filepath, 'utf8'), 'staged')
})

test('a staged write in a read-only directory keeps its own bytes', async t => {
  const filepath = await readOnlyDirectory(t, 'ro-copy.png')
  await writtenFile(filepath, 'old')
  await lockParent(t, filepath)
  const older = claimOutputPath(filepath)
  const bytes = Buffer.from('staged')
  let newer
  await publishOutput(filepath, bytes, older, async () => {
    newer = claimOutputPath(filepath)
  })
  bytes.fill(0)
  await releaseOutputPath(filepath, newer)
  t.is(await readFile(filepath, 'utf8'), 'staged')
})

test('a missing file in a read-only directory is rejected', async t => {
  const filepath = await readOnlyDirectory(t, 'ro-missing.png')
  await lockParent(t, filepath)
  const error = await publishOutput(filepath, Buffer.from('x'), claimOutputPath(filepath)).then(
    () => null,
    reason => reason
  )
  t.is(error.code, 'EACCES')
})

const chmodError = (realChmod, filepath, code) => async (file, mode) => {
  if (file === filepath) {
    const error = new Error(code)
    error.code = code
    throw error
  }
  return realChmod(file, mode)
}

test('a file whose mode cannot be changed is still published', async t => {
  const filepath = await readOnlyDirectory(t, 'ro-chmod.png')
  await writtenFile(filepath, 'old')
  await lockParent(t, filepath)
  const older = claimOutputPath(filepath)
  let newer
  await publishOutput(filepath, Buffer.from('older'), older, async () => {
    newer = claimOutputPath(filepath)
  })
  const realChmod = fs.chmod
  fs.chmod = chmodError(realChmod, filepath, 'EPERM')
  try {
    await publishOutput(filepath, Buffer.from('newer'), newer)
    t.is(await readFile(filepath, 'utf8'), 'newer')
    t.is((await stat(filepath)).mode & 0o777, 0o644)
  } finally {
    fs.chmod = realChmod
  }
})

test('a mode change that fails for another reason still rejects', async t => {
  const filepath = await readOnlyDirectory(t, 'ro-eio.png')
  await writtenFile(filepath, 'old')
  await lockParent(t, filepath)
  const realChmod = fs.chmod
  fs.chmod = chmodError(realChmod, filepath, 'EIO')
  try {
    const error = await publishOutput(
      filepath,
      Buffer.from('newer'),
      claimOutputPath(filepath)
    ).then(
      () => null,
      reason => reason
    )
    t.is(error.code, 'EIO')
  } finally {
    fs.chmod = realChmod
  }
})

test('a capture superseded while its file is written does not replace the newer bytes', async t => {
  const filepath = await privateFile(t, 'gap.png')
  const older = claimOutputPath(filepath)
  let newer
  await publishOutput(filepath, Buffer.from('stale'), older, async () => {
    newer = claimOutputPath(filepath)
  })
  await publishOutput(filepath, Buffer.from('live'), newer)
  t.is(await readFile(filepath, 'utf8'), 'live')
  t.deepEqual(await partNames(dirname(filepath)), [])
})

test('an overlay written to a path returns the encoded size', async t => {
  const shot = await lossyOverlay(t, 'jpg')
  t.is(shot.info.size, shot.file.length)
})

test('a symlink parent is followed before a later ..', async t => {
  const dir = await fs.mkdtemp(join(tmpdir(), `own-${process.pid}-dotdot-`))
  t.teardown(() => fs.rm(dir, { recursive: true, force: true }))
  const real = join(dir, 'nested', 'real')
  await fs.mkdir(real, { recursive: true })
  await fs.symlink(real, join(dir, 'linkdir'))
  const shot = join(dir, 'shot.png')
  await fs.symlink('linkdir/../file.png', shot)
  const resolved = await resolveOutputPath(shot)
  t.is(resolved, join(await fs.realpath(dir), 'nested', 'file.png'))
  const claim = claimOutputPath(resolved)
  await publishOutput(resolved, Buffer.from('png'), claim)
  t.is(await readFile(resolved, 'utf8'), 'png')
  const lexical = await readFile(join(dir, 'file.png'), 'utf8').then(
    () => true,
    () => false
  )
  t.false(lexical)
})

test('a missing path segment still collapses ..', async t => {
  const dir = await fs.mkdtemp(join(tmpdir(), `own-${process.pid}-gone-`))
  t.teardown(() => fs.rm(dir, { recursive: true, force: true }))
  const shot = join(dir, 'shot.png')
  await fs.symlink('gone/../file.png', shot)
  t.is(await resolveOutputPath(shot), join(await fs.realpath(dir), 'file.png'))
})

test('an absolute symlink target follows a symlink before ..', async t => {
  const dir = await fs.mkdtemp(join(tmpdir(), `own-${process.pid}-abs-`))
  t.teardown(() => fs.rm(dir, { recursive: true, force: true }))
  const real = join(dir, 'nested', 'real')
  await fs.mkdir(real, { recursive: true })
  const linkdir = join(dir, 'linkdir')
  await fs.symlink(real, linkdir)
  const shot = join(dir, 'shot.png')
  await fs.symlink(`${linkdir}/../file.png`, shot)
  t.is(await resolveOutputPath(shot), join(await fs.realpath(dir), 'nested', 'file.png'))
})

test('a symlink parent that cannot be searched is rejected', async t => {
  const dir = await fs.mkdtemp(join(tmpdir(), `own-${process.pid}-denied-`))
  const locked = join(dir, 'locked')
  await fs.mkdir(locked)
  await fs.chmod(locked, 0)
  const realRealpath = fs.realpath
  fs.realpath = async file => {
    if (String(file).endsWith(`${sep}locked${sep}inner`)) {
      const error = new Error(`EACCES: permission denied, realpath '${file}'`)
      error.code = 'EACCES'
      throw error
    }
    return realRealpath(file)
  }
  t.teardown(async () => {
    fs.realpath = realRealpath
    await fs.chmod(locked, 0o755)
    await fs.rm(dir, { recursive: true, force: true })
  })
  const shot = join(dir, 'shot.png')
  await fs.symlink('locked/inner/../../file.png', shot)
  const error = await resolveOutputPath(shot).then(
    () => null,
    reason => reason
  )
  t.is(error?.code, 'EACCES')
})

test('a trailing slash does not replace a file the symlink cannot open', async t => {
  const dir = await fs.mkdtemp(join(tmpdir(), `own-${process.pid}-slash-`))
  t.teardown(() => fs.rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'out.png')
  await fs.writeFile(file, 'old')
  const shot = join(dir, 'shot.png')
  await fs.symlink('out.png/', shot)
  const error = await resolveOutputPath(shot).then(
    () => null,
    reason => reason
  )
  t.is(error?.code, 'ENOTDIR')
  t.is(await readFile(file, 'utf8'), 'old')
})

test('a trailing slash on a missing symlink target is missing', async t => {
  const dir = await fs.mkdtemp(join(tmpdir(), `own-${process.pid}-slash-miss-`))
  t.teardown(() => fs.rm(dir, { recursive: true, force: true }))
  const shot = join(dir, 'shot.png')
  await fs.symlink('missing.png/', shot)
  const error = await resolveOutputPath(shot).then(
    () => null,
    reason => reason
  )
  t.is(error?.code, 'ENOENT')
})

test('a file symlink through a directory symlink shares the real path', async t => {
  const dir = await fs.mkdtemp(join(tmpdir(), `own-${process.pid}-alias-`))
  t.teardown(() => fs.rm(dir, { recursive: true, force: true }))
  const real = join(dir, 'real')
  await fs.mkdir(real)
  await fs.symlink(real, join(dir, 'alias'))
  const shot = join(dir, 'shot.png')
  await fs.symlink('alias/out.png', shot)
  const throughLink = await resolveOutputPath(shot)
  const direct = await resolveOutputPath(join(real, 'out.png'))
  t.is(throughLink, direct)
  t.is(direct, join(await fs.realpath(dir), 'real', 'out.png'))
})

test('a dangling symlink chain keeps every link and writes the final target', async t => {
  const dir = await fs.mkdtemp(join(tmpdir(), `own-${process.pid}-chain-`))
  t.teardown(() => fs.rm(dir, { recursive: true, force: true }))
  const target = join(dir, 'target.png')
  const alias = join(dir, 'alias.png')
  const shot = join(dir, 'shot.png')
  await fs.symlink(target, alias)
  await fs.symlink(alias, shot)
  const resolved = await resolveOutputPath(shot)
  t.is(resolved, join(await fs.realpath(dir), 'target.png'))
  const claim = claimOutputPath(resolved)
  await publishOutput(resolved, Buffer.from('png'), claim)
  t.true((await fs.lstat(shot)).isSymbolicLink())
  t.true((await fs.lstat(alias)).isSymbolicLink())
  t.is(await readFile(target, 'utf8'), 'png')
})

test('a missing directory resolves to the requested path', async t => {
  const dir = await fs.mkdtemp(join(tmpdir(), `own-${process.pid}-missing-`))
  t.teardown(() => fs.rm(dir, { recursive: true, force: true }))
  const link = join(dir, 'link')
  await fs.symlink(join(dir, 'gone'), link)
  const filepath = join(link, 'shot.png')
  t.is(await resolveOutputPath(filepath), resolve(filepath))
})

test('a symlink cycle is rejected', async t => {
  const dir = await fs.mkdtemp(join(tmpdir(), `own-${process.pid}-loop-`))
  t.teardown(() => fs.rm(dir, { recursive: true, force: true }))
  const left = join(dir, 'left.png')
  const right = join(dir, 'right.png')
  await fs.symlink(right, left)
  await fs.symlink(left, right)
  const error = await Promise.race([
    resolveOutputPath(left).then(
      () => null,
      reason => reason
    ),
    new Promise(resolve => {
      setTimeout(() => resolve(Object.assign(new Error('hung'), { code: 'HUNG' })), 500)
    })
  ])
  t.is(error.code, 'ELOOP')
})

test('a write-only file is replaced', async t => {
  const filepath = await privateFile(t, 'write-only.png')
  await writeFile(filepath, 'old', { mode: 0o644 })
  await fs.chmod(filepath, 0o200)
  const claim = claimOutputPath(filepath)
  await publishOutput(filepath, Buffer.from('new'), claim)
  await fs.chmod(filepath, 0o644)
  t.is(await readFile(filepath, 'utf8'), 'new')
})

test('a failed publish lets the staged capture write', async t => {
  const filepath = await privateFile(t, 'promote.png')
  const older = claimOutputPath(filepath)
  const newer = claimOutputPath(filepath)
  await publishOutput(filepath, Buffer.from('older'), older, async () => {})
  let renames = 0
  const realRename = fs.rename
  fs.rename = async (from, to) => {
    if (basename(String(to)) === basename(filepath) && renames++ === 0) {
      const error = new Error('rename failed')
      error.code = 'EIO'
      throw error
    }
    return realRename(from, to)
  }
  try {
    const error = await publishOutput(filepath, Buffer.from('newer'), newer).then(
      () => null,
      reason => reason
    )
    t.is(error.code, 'EIO')
    t.is(await readFile(filepath, 'utf8'), 'older')
    const again = claimOutputPath(filepath)
    await publishOutput(filepath, Buffer.from('after'), again)
    t.is(await readFile(filepath, 'utf8'), 'after')
  } finally {
    fs.rename = realRename
  }
})

test('a later capture owns the path when its resolution finishes first', async t => {
  const { red, green } = await images()
  const dir = await fs.mkdtemp(join(tmpdir(), `own-${process.pid}-order-`))
  t.teardown(() => fs.rm(dir, { recursive: true, force: true }))
  const filepath = join(dir, 'shot.png')
  let calls = 0
  let releaseFirst
  const firstHeld = new Promise(resolve => {
    releaseFirst = resolve
  })
  let firstWaiting
  const firstIsWaiting = new Promise(resolve => {
    firstWaiting = resolve
  })
  const realRealpath = fs.realpath
  fs.realpath = async file => {
    if (calls++ === 0) {
      firstWaiting()
      await firstHeld
    }
    return realRealpath(file)
  }
  let releaseSecond
  const secondHeld = new Promise(resolve => {
    releaseSecond = resolve
  })
  let secondWaiting
  const secondIsWaiting = new Promise(resolve => {
    secondWaiting = resolve
  })
  let firstClaimed
  const firstHasClaimed = new Promise(resolve => {
    firstClaimed = resolve
  })
  const shoot = color =>
    createScreenshot({ goto: createGoto() })(
      createPage({
        screenshot: async () => {
          if (color === red) firstClaimed()
          if (color === green) {
            secondWaiting()
            await secondHeld
          }
          return color
        }
      })
    )('https://example.com', { codeScheme: false, path: filepath })
  try {
    const first = shoot(red)
    await firstIsWaiting
    const second = shoot(green)
    await secondIsWaiting
    releaseFirst()
    await firstHasClaimed
    releaseSecond()
    await second
    await first
    t.deepEqual(await readFile(filepath), green)
  } finally {
    fs.realpath = realRealpath
  }
})

test('an older capture does not overwrite a file a newer capture already published', async t => {
  const { red, green } = await images()
  const dir = await fs.mkdtemp(join(tmpdir(), `own-${process.pid}-late-`))
  t.teardown(() => fs.rm(dir, { recursive: true, force: true }))
  const filepath = join(dir, 'shot.png')
  let calls = 0
  let releaseFirst
  const firstHeld = new Promise(resolve => {
    releaseFirst = resolve
  })
  let firstWaiting
  const firstIsWaiting = new Promise(resolve => {
    firstWaiting = resolve
  })
  const realRealpath = fs.realpath
  fs.realpath = async file => {
    if (calls++ === 0) {
      firstWaiting()
      await firstHeld
    }
    return realRealpath(file)
  }
  const shoot = color =>
    createScreenshot({ goto: createGoto() })(createPage({ screenshot: async () => color }))(
      'https://example.com',
      { codeScheme: false, path: filepath }
    )
  try {
    const first = shoot(red)
    await firstIsWaiting
    await shoot(green)
    releaseFirst()
    await first
    t.deepEqual(await readFile(filepath), green)
  } finally {
    fs.realpath = realRealpath
  }
})

test('a pdf that resolves later stays the owner', async t => {
  const filepath = await privateFile(t, 'pdf-order.pdf')
  const before = outputPathClaimCount()
  let calls = 0
  let releaseFirst
  const firstHeld = new Promise(resolve => {
    releaseFirst = resolve
  })
  let firstWaiting
  const firstIsWaiting = new Promise(resolve => {
    firstWaiting = resolve
  })
  const realRealpath = fs.realpath
  fs.realpath = async file => {
    if (calls++ === 0) {
      firstWaiting()
      await firstHeld
    }
    return realRealpath(file)
  }
  let releaseSecond
  const secondHeld = new Promise(resolve => {
    releaseSecond = resolve
  })
  let secondWaiting
  const secondIsWaiting = new Promise(resolve => {
    secondWaiting = resolve
  })
  const capture = createCapture(createGoto())
  const first = capture.output(
    createPage(),
    { take: async () => Buffer.from('first') },
    { path: filepath }
  )
  const second = capture.output(
    createPage(),
    {
      take: async () => {
        secondWaiting()
        await secondHeld
        return Buffer.from('second')
      }
    },
    { path: filepath }
  )
  try {
    await firstIsWaiting
    await secondIsWaiting
    releaseFirst()
    await first
    t.is(outputPathClaimCount(), before + 1)
    releaseSecond()
    await second
    t.is(outputPathClaimCount(), before)
  } finally {
    fs.realpath = realRealpath
  }
})

test('a failed capture keeps its error when the staged publish fails', async t => {
  const prior = debug.disable()
  debug.enable('browserless:screenshot')
  let logged = ''
  const write = process.stderr.write
  process.stderr.write = (chunk, encoding, callback) => {
    logged += String(chunk)
    const done = typeof encoding === 'function' ? encoding : callback
    if (typeof done === 'function') done()
    return true
  }
  const filepath = await privateFile(t, 'keep-error.pdf')
  const destination = await resolveOutputPath(filepath)
  const older = claimOutputPath(destination)
  let releaseTake
  const takeGate = new Promise(resolve => {
    releaseTake = resolve
  })
  let startedTake
  const takeStarted = new Promise(resolve => {
    startedTake = resolve
  })
  const capture = createCapture(createGoto())
  const pending = capture.output(
    createPage(),
    {
      take: async () => {
        startedTake()
        await takeGate
        throw new Error('pdf failed')
      }
    },
    { path: filepath }
  )
  const realRename = fs.rename
  fs.rename = async () => {
    const error = new Error('disk')
    error.code = 'EIO'
    throw error
  }
  try {
    await takeStarted
    await publishOutput(destination, Buffer.from('older'), older, async () => {})
    releaseTake()
    const error = await pending.then(
      () => null,
      reason => reason
    )
    t.is(error.message, 'pdf failed')
    t.true(logged.includes('disk'))
  } finally {
    fs.rename = realRename
    process.stderr.write = write
    debug.enable(prior)
  }
})

const captureStderr = () => {
  const prior = debug.disable()
  debug.enable('browserless:screenshot')
  let logged = ''
  const write = process.stderr.write
  process.stderr.write = (chunk, encoding, callback) => {
    logged += String(chunk)
    const done = typeof encoding === 'function' ? encoding : callback
    if (typeof done === 'function') done()
    return true
  }
  return {
    text: () => logged,
    restore: () => {
      process.stderr.write = write
      debug.enable(prior)
    }
  }
}

test('a failed screenshot keeps its error when the staged publish fails', async t => {
  const filepath = await privateFile(t, 'keep-shot.png')
  const destination = await resolveOutputPath(filepath)
  const older = claimOutputPath(destination)
  let releaseShot
  const shotGate = new Promise(resolve => {
    releaseShot = resolve
  })
  let startedShot
  const shotStarted = new Promise(resolve => {
    startedShot = resolve
  })
  const logs = captureStderr()
  const realRename = fs.rename
  fs.rename = async () => {
    const error = new Error('disk')
    error.code = 'EIO'
    throw error
  }
  const pending = createScreenshot({ goto: createGoto() })(
    createPage({
      screenshot: async () => {
        startedShot()
        await shotGate
        throw new Error('shot failed')
      }
    })
  )('https://example.com', { codeScheme: false, path: filepath })
  try {
    await shotStarted
    await publishOutput(destination, Buffer.from('older'), older, async () => {})
    releaseShot()
    const error = await pending.then(
      () => null,
      reason => reason
    )
    t.is(error.message, 'shot failed')
    t.true(logs.text().includes('disk'))
  } finally {
    fs.rename = realRename
    logs.restore()
  }
})

test('a url overlay renders when the navigation left no response', async t => {
  const { red } = await images()
  const shot = await createScreenshot({ goto: createGoto({ response: null }) })(
    createPage({ screenshot: async () => red })
  )('https://example.com', { overlay: { background: '#fff', url: true } })
  t.true(Buffer.isBuffer(shot))
})
