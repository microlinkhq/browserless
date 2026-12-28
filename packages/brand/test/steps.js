'use strict'

process.env.DEBUG_COLORS = 'false'

const debug = require('debug')
const sessionModule = require('../src/session')
const { getBrowserContext } = require('@browserless/test/create')({
  timeout: 120000,
  pipe: process.env.BRAND_TRANSPORT !== 'websocket'
})
const { default: test } = require('ava')

const createBrand = require('..')
const { EXTRACT_TIMEOUT, serveFixture, servePage, LOREM } = require('./_fixture')

const sessionHooks = new WeakMap()
const openSession = sessionModule.openSession
sessionModule.openSession = async (page, limits) => {
  const session = await openSession(page, limits)
  sessionHooks.get(page)?.(session)
  return session
}

const hangOn = (page, hanging) =>
  sessionHooks.set(page, session => {
    const { send } = session
    session.send = (method, params) =>
      method === hanging ? new Promise(() => {}) : send(method, params)
  })

const openPage = async (t, url) => {
  const browserless = await getBrowserContext(t)
  const page = await browserless.page()
  t.teardown(() => page.isClosed() || page.close())
  await page.goto(url)
  return page
}

const BUTTON_PAGE = `<!doctype html><style>
  .cta { display: inline-block; padding: 12px 24px; background: #533AFD; color: #FFFFFF }
  .cta:hover { background: #4434D4 }
</style><p>${LOREM.repeat(4)}</p><a class="cta" href="/x">Start now</a>`

const logged = async fn => {
  const lines = []
  const { write } = process.stderr
  process.stderr.write = (chunk, ...args) => {
    const line = String(chunk).trim()
    if (!line.startsWith('browserless:brand ')) return write.call(process.stderr, chunk, ...args)
    lines.push(line.slice('browserless:brand '.length))
    return true
  }
  try {
    const outcome = await fn().then(
      value => ({ value }),
      error => ({ error })
    )
    return { ...outcome, lines }
  } finally {
    process.stderr.write = write
  }
}

const withDebug = async (namespaces, fn) => {
  const prior = debug.disable()
  debug.enable(namespaces)
  try {
    return await logged(fn)
  } finally {
    debug.enable(prior)
  }
}

const STEP_LINE = /^step id=\d+ name=(\w+) duration=[\d.]+(ms|s)( failed=true)?$/

const stepNames = lines =>
  lines.filter(line => line.startsWith('step ')).map(line => line.match(STEP_LINE)?.[1] ?? line)

const pendingSteps = lines => {
  const [line, ...others] = lines.filter(line => line.startsWith('timeout '))
  if (!line || others.length) return lines
  return line
    .match(/ pending="?([^" ]+)"?$/)[1]
    .split(',')
    .map(entry => entry.split(':')[0])
}

test.serial('every step of a read is logged with its duration', async t => {
  const page = await openPage(t, await serveFixture(t))
  const { error, lines } = await withDebug('browserless:brand', () =>
    createBrand.extract(page, { timeout: EXTRACT_TIMEOUT })
  )
  t.is(error, undefined)
  const names = new Set(stepNames(lines))
  t.deepEqual(
    [
      'markReadable',
      'renderDeferred',
      'readScroll',
      'findScrollingLayers',
      'readyClipImages',
      'collect',
      'connect',
      'clockStart',
      'measureScreen',
      'captureScreen',
      'captureScreens',
      'clockResume',
      'enableDomains',
      'readStylesheets',
      'candidateBackendIds',
      'candidateBoxes',
      'recordTransitions',
      'readCandidates',
      'finishTransitions',
      'probeCandidates',
      'captureState',
      'readShownFills',
      'readStates',
      'readForcedStates',
      'lateMeasure',
      'samplePaint',
      'derive'
    ].filter(name => !names.has(name)),
    []
  )
  t.deepEqual(
    lines.filter(line => !STEP_LINE.test(line)),
    []
  )
})

test.serial('a protocol call that never answers is named when the read times out', async t => {
  const page = await openPage(t, await servePage(t, BUTTON_PAGE))
  hangOn(page, 'CSS.forcePseudoState')
  const { error, lines } = await withDebug('browserless:brand', () =>
    createBrand.extract(page, { timeout: 3000 })
  )
  t.is(error.code, 'EBRWSRTIMEOUT')
  t.deepEqual(pendingSteps(lines), ['readForcedStates', 'readStates'])
  t.regex(
    lines.find(line => line.startsWith('timeout ')),
    /^timeout id=\d+ url=http:\/\/\S+ timeout=3000 /
  )
})

test.serial('nested steps are named from the outer one to the inner one', async t => {
  const page = await openPage(t, await servePage(t, BUTTON_PAGE))
  hangOn(page, 'Page.captureScreenshot')
  const { error, lines } = await withDebug('browserless:brand', () =>
    createBrand.extract(page, { timeout: 2000 })
  )
  t.is(error.code, 'EBRWSRTIMEOUT')
  t.deepEqual(pendingSteps(lines), ['captureScreens', 'captureScreen'])
})

test.serial('a first nested step is named after the step that started it', async t => {
  const page = await openPage(t, await servePage(t, BUTTON_PAGE))
  const client = page._client()
  const send = client.send.bind(client)
  client.send = (method, ...args) =>
    method === 'DOM.describeNode' ? new Promise(() => {}) : send(method, ...args)
  const { error, lines } = await withDebug('browserless:brand', () =>
    createBrand.extract(page, { timeout: 3000 })
  )
  t.is(error.code, 'EBRWSRTIMEOUT')
  t.deepEqual(pendingSteps(lines), ['readForcedStates', 'candidateBackendIds'])
})

test.serial('a page that never answers is named when the read times out', async t => {
  const page = await openPage(
    t,
    await servePage(t, '<script>setTimeout(() => { while (true) {} }, 50)</script>')
  )
  await new Promise(resolve => setTimeout(resolve, 200))
  const { error, lines } = await withDebug('browserless:brand', () =>
    createBrand.extract(page, { timeout: 1000 })
  )
  t.is(error.code, 'EBRWSRTIMEOUT')
  t.deepEqual(pendingSteps(lines), ['markReadable'])
})

test.serial('nothing is logged while the namespace is off', async t => {
  const page = await openPage(t, await servePage(t, BUTTON_PAGE))
  hangOn(page, 'CSS.forcePseudoState')
  const { error, lines } = await withDebug('browserless:screenshot', () =>
    createBrand.extract(page, { timeout: 1000 })
  )
  t.is(error.code, 'EBRWSRTIMEOUT')
  t.deepEqual(lines, [])
})
