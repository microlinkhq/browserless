'use strict'

const { readFile, readdir, stat, writeFile } = require('node:fs/promises')
const fs = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { basename, join } = require('node:path')

const sharp = require('sharp')
const { default: test } = require('ava')

const createScreenshot = require('..')
const {
  claimOutputPath,
  createCapture,
  outputPathClaimCount,
  publishOutput,
  releaseOutputPath,
  resolveOutputPath
} = createScreenshot
const { CONTEXT_DESTROYED, createGoto, createPage, images } = require('@browserless/test/fake')

const ACTION_BUDGET = 100
const SCROLL_BUDGET = 5000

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
  const filepath = join(tmpdir(), `offscreen-${process.pid}.png`)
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
  const filepath = join(tmpdir(), `own-${process.pid}-direct.png`)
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
    const filepath = join(tmpdir(), `own-${process.pid}-type.${extension}`)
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
  const filepath = join(tmpdir(), `own-${process.pid}-falls.png`)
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
  const filepath = join(tmpdir(), `own-${process.pid}-order.png`)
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
  const filepath = join(tmpdir(), `own-${process.pid}-middle.png`)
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
  const filepath = join(tmpdir(), `own-${process.pid}-stays.png`)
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
  const filepath = join(tmpdir(), `own-${process.pid}-newer.png`)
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
  const filepath = join(tmpdir(), `own-${process.pid}-left.png`)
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
  const filepath = join(tmpdir(), `own-${process.pid}-gone.png`)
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
  const filepath = join(tmpdir(), `own-${process.pid}-early.png`)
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
  const filepath = join(tmpdir(), `own-${process.pid}-sole.png`)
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
  const filepath = join(tmpdir(), `own-${process.pid}-staged.png`)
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
  const filepath = join(tmpdir(), `own-${process.pid}-held.png`)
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
  const filepath = join(tmpdir(), `own-${process.pid}-umask.png`)
  const claim = claimOutputPath(filepath)
  await publishOutput(filepath, Buffer.from('png'), claim, async () => {
    const name = (await readdir(tmpdir())).find(
      entry => entry.includes(`own-${process.pid}-umask`) && entry.endsWith('.part')
    )
    await fs.chmod(join(tmpdir(), name), 0o400)
  })
  t.is((await stat(filepath)).mode & 0o777, 0o600)
})

test('a staged publish waits for the write already in flight', async t => {
  const filepath = join(tmpdir(), `own-${process.pid}-inflight.png`)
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
  const filepath = join(tmpdir(), `own-${process.pid}-exist.png`)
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
  const filepath = join(tmpdir(), `own-${process.pid}-locked.png`)
  await writeFile(filepath, 'kept', { mode: 0o644 })
  await fs.chmod(filepath, 0o444)
  const claim = claimOutputPath(filepath)
  try {
    const error = await publishOutput(filepath, Buffer.from('new'), claim).then(
      () => null,
      reason => reason
    )
    t.is(error.code, 'EACCES')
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
  const filepath = join(tmpdir(), `own-${process.pid}-overlay.png`)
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

const lossyOverlay = async (extension, type) => {
  const { red } = await images()
  const filepath = join(tmpdir(), `own-${process.pid}-overlay-${extension}.${extension}`)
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
  const jpg = await lossyOverlay('jpg')
  t.is(jpg.info.format, 'jpeg')
  t.true(jpeg(jpg.file))
  const dotted = await lossyOverlay('jpeg')
  t.is(dotted.info.format, 'jpeg')
  t.true(jpeg(dotted.file))
  const encoded = await lossyOverlay('webp')
  t.is(encoded.info.format, 'webp')
  t.true(webp(encoded.file))
})

test('an overlay type wins over the path extension', async t => {
  const shot = await lossyOverlay('png', 'webp')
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

test('a finished pdf keeps the file from an older screenshot', async t => {
  const capture = createCapture(createGoto())
  const filepath = join(tmpdir(), `own-${process.pid}-pdf.pdf`)
  await writeFile(filepath, 'pdf')
  const destination = await resolveOutputPath(filepath)
  const older = claimOutputPath(destination)
  await capture.output(createPage(), { take: async () => Buffer.from('ok') }, { path: filepath })
  await publishOutput(destination, Buffer.from('shot'), older)
  t.is(await readFile(filepath, 'utf8'), 'pdf')
})

test('a failed pdf lets an older screenshot write', async t => {
  const capture = createCapture(createGoto())
  const filepath = join(tmpdir(), `own-${process.pid}-pdf-fail.pdf`)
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

test('a viewport capture writes its file without giving the path to the browser', async t => {
  const { red } = await images()
  const seen = []
  const page = createPage({
    screenshot: async opts => {
      seen.push(opts.path)
      return red
    }
  })
  const filepath = join(tmpdir(), `own-${process.pid}-view.png`)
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
  const filepath = join(tmpdir(), `own-${process.pid}-kept.png`)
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
  const filepath = join(tmpdir(), `own-${process.pid}-live.png`)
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
  const filepath = join(tmpdir(), `own-${process.pid}-view.png`)
  await createScreenshot({ goto: createGoto({ action: ACTION_BUDGET }) })(page)(
    'https://example.com',
    { codeScheme: false, path: filepath, waitUntil: 'load' }
  )
  t.is(outputPathClaimCount(), before)
})

test('a capture that never publishes does not drop a later claim', async t => {
  const filepath = join(tmpdir(), `own-${process.pid}-keep.png`)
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
  const filepath = join(tmpdir(), `own-${process.pid}-id.png`)
  const older = claimOutputPath(filepath)
  const newer = claimOutputPath(filepath)
  await publishOutput(filepath, Buffer.from('new'), newer, async () => {
    await publishOutput(filepath, Buffer.from('old'), older)
  })
  t.is(await readFile(filepath, 'utf8'), 'new')
})

test('a newer capture keeps the path when an older one finishes after it', async t => {
  const filepath = join(tmpdir(), `own-${process.pid}-late.png`)
  const older = claimOutputPath(filepath)
  const newer = claimOutputPath(filepath)
  await publishOutput(filepath, Buffer.from('new'), newer)
  await publishOutput(filepath, Buffer.from('old'), older)
  t.is(await readFile(filepath, 'utf8'), 'new')
})

test('a published file keeps the mode of a private destination', async t => {
  const filepath = join(tmpdir(), `own-${process.pid}-mode.png`)
  await writeFile(filepath, 'prior', { mode: 0o644 })
  await fs.chmod(filepath, 0o644)
  const claim = claimOutputPath(filepath)
  let temporaryMode
  await publishOutput(filepath, Buffer.from('png'), claim, async () => {
    const name = (await readdir(tmpdir())).find(
      entry => entry.includes(`own-${process.pid}-mode`) && entry.endsWith('.part')
    )
    temporaryMode = (await stat(join(tmpdir(), name))).mode & 0o777
  })
  t.is(temporaryMode, 0o600)
  t.is((await stat(filepath)).mode & 0o777, 0o644)
  t.is(await readFile(filepath, 'utf8'), 'png')
})

test('a claim taken while the destination mode is read is not overwritten', async t => {
  const filepath = join(tmpdir(), `own-${process.pid}-stat.png`)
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
  const filepath = join(tmpdir(), `own-${process.pid}-race.png`)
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

const partNames = async marker =>
  (await readdir(tmpdir())).filter(name => name.includes(marker) && name.endsWith('.part'))

test('a failed temporary write removes the partial file', async t => {
  const filepath = join(tmpdir(), `own-${process.pid}-partial.png`)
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
    t.deepEqual(await partNames(`own-${process.pid}-partial`), [])
  } finally {
    fs.writeFile = realWrite
  }
})

test('a pause that throws removes the temporary file', async t => {
  const filepath = join(tmpdir(), `own-${process.pid}-pause.png`)
  const claim = claimOutputPath(filepath)
  const error = await publishOutput(filepath, Buffer.from('png'), claim, async () => {
    throw new Error('paused')
  }).then(
    () => null,
    reason => reason
  )
  t.is(error.message, 'paused')
  t.deepEqual(await partNames(`own-${process.pid}-pause`), [])
})

test('a capture superseded while its file is written does not replace the newer bytes', async t => {
  const filepath = join(tmpdir(), `own-${process.pid}-gap.png`)
  const older = claimOutputPath(filepath)
  let newer
  await publishOutput(filepath, Buffer.from('stale'), older, async () => {
    newer = claimOutputPath(filepath)
  })
  await publishOutput(filepath, Buffer.from('live'), newer)
  t.is(await readFile(filepath, 'utf8'), 'live')
  const leftover = (await readdir(tmpdir())).filter(
    name => name.includes(`own-${process.pid}-gap`) && name.endsWith('.part')
  )
  t.deepEqual(leftover, [])
})
