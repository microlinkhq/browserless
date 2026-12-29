'use strict'

process.env.DEBUG_COLORS = 'false'

const { readFileSync } = require('fs')
const path = require('path')
const debug = require('debug')
const createDebug = require('debug-logfmt')
const sessionModule = require('../src/session')
const { getBrowserContext } = require('@browserless/test/create')({
  timeout: 120000,
  pipe: process.env.BRAND_TRANSPORT !== 'websocket'
})
const { default: test } = require('ava')

const createBrand = require('..')
const createSteps = require('../src/steps')
const { measureScreen } = require('../src/page/screen')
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
    if (!line.startsWith('browserless:brand')) return write.call(process.stderr, chunk, ...args)
    lines.push(line)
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

const STEP_LINE = /^browserless:brand:step id=\d+ name=(\w+) duration=[\d.]+(ms|s)( failed=true)?$/
const TIMEOUT_PREFIX = 'browserless:brand timeout '
const ALL = 'browserless:brand,browserless:brand:step'

const timeoutLines = lines => lines.filter(line => line.startsWith(TIMEOUT_PREFIX))

const DELAY_MS = 20

const sleep = () => new Promise(resolve => setTimeout(resolve, DELAY_MS))

const maskIdsAndDurations = lines =>
  lines.map(line => line.replace(/id=\d+ /, '').replace(/(duration=|:)[\d.]+m?s/g, '$1_'))

const stepNames = lines =>
  lines
    .filter(line => line.startsWith('browserless:brand:step '))
    .map(line => line.match(STEP_LINE)?.[1] ?? line)

const pendingSteps = lines => {
  const [line, ...others] = timeoutLines(lines)
  if (!line || others.length) return lines
  return line
    .match(/ pending="?([^" ]+)"?$/)[1]
    .split(',')
    .map(entry => entry.split(':')[0])
}

test.serial('every step of a read is logged with its duration', async t => {
  const page = await openPage(t, await serveFixture(t))
  const { error, lines } = await withDebug(ALL, () =>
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
  hangOn(page, 'CSS.getStyleSheetText')
  const { error, lines } = await withDebug('browserless:brand', () =>
    createBrand.extract(page, { timeout: 3000 })
  )
  t.is(error.code, 'EBRWSRTIMEOUT')
  t.deepEqual(pendingSteps(lines), ['readStylesheets'])
  t.is(lines.length, 1)
  t.regex(
    timeoutLines(lines)[0],
    /^browserless:brand timeout id=\d+ url=http:\/\/\S+ timeout=3000 /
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
  const isolated = page.mainFrame().isolatedRealm()
  const evaluate = isolated.evaluate
  isolated.evaluate = function (script, ...args) {
    return String(script).includes(String(measureScreen))
      ? new Promise(() => {})
      : evaluate.call(this, script, ...args)
  }
  t.teardown(() => {
    isolated.evaluate = evaluate
  })
  const { error, lines } = await withDebug('browserless:brand', () =>
    createBrand.extract(page, { timeout: 3000 })
  )
  t.is(error.code, 'EBRWSRTIMEOUT')
  t.deepEqual(pendingSteps(lines), ['captureScreens', 'measureScreen'])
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
  hangOn(page, 'CSS.getStyleSheetText')
  const { error, lines } = await withDebug('browserless:screenshot', () =>
    createBrand.extract(page, { timeout: 1000 })
  )
  t.is(error.code, 'EBRWSRTIMEOUT')
  t.deepEqual(lines, [])
})

test.serial('a step logs its outcome and returns what the work returned', async t => {
  const failure = new Error('nope')
  const { value, lines } = await withDebug(ALL, async () => {
    const steps = createSteps()
    return [
      await steps.track('resolves', async () => 1),
      await steps.track('rejects', () => Promise.reject(failure)).catch(error => error),
      await steps
        .track('throwsBeforeReturning', () => {
          throw failure
        })
        .catch(error => error),
      steps.time('returns', () => 2),
      t.throws(() =>
        steps.time('throws', () => {
          throw failure
        })
      ),
      steps.timedOut('about:blank', 1)
    ]
  })
  t.deepEqual(value, [1, failure, failure, 2, failure, undefined])
  t.deepEqual(maskIdsAndDurations(lines), [
    'browserless:brand:step name=resolves duration=_',
    'browserless:brand:step name=rejects duration=_ failed=true',
    'browserless:brand:step name=throwsBeforeReturning duration=_ failed=true',
    'browserless:brand:step name=returns duration=_',
    'browserless:brand:step name=throws duration=_ failed=true',
    'browserless:brand timeout url=about:blank timeout=1 pending=none'
  ])
})

test.serial('pending keeps the parallel steps still running, in start order', async t => {
  const { lines } = await withDebug('browserless:brand', async () => {
    const steps = createSteps()
    steps.track('outer', () => new Promise(() => {}))
    steps.track('first', sleep)
    const rejected = steps.track('second', () => Promise.reject(new Error('nope')))
    steps.track('third', () => new Promise(() => {}))
    await rejected.catch(() => {})
    steps.timedOut('about:blank', 1)
    await sleep()
    await sleep()
    steps.timedOut('about:blank', 2)
    steps.restart()
    steps.timedOut('about:blank', 3)
  })
  t.deepEqual(maskIdsAndDurations(lines), [
    'browserless:brand timeout url=about:blank timeout=1 pending=outer:_,first:_,third:_',
    'browserless:brand timeout url=about:blank timeout=2 pending=outer:_,third:_',
    'browserless:brand timeout url=about:blank timeout=3 pending=none'
  ])
})

test.serial('the step namespace alone logs steps and no timeout line', async t => {
  const { lines } = await withDebug('browserless:brand:step', async () => {
    const steps = createSteps()
    await steps.track('resolves', async () => 1)
    steps.time('returns', () => 2)
    steps.timedOut('about:blank', 1)
  })
  t.deepEqual(maskIdsAndDurations(lines), [
    'browserless:brand:step name=resolves duration=_',
    'browserless:brand:step name=returns duration=_'
  ])
})

test.serial('a long url is cut in the timeout line', async t => {
  const url = `data:text/html,${'a'.repeat(1000)}`
  const { lines } = await withDebug('browserless:brand', async () => createSteps().timedOut(url, 1))
  t.true(lines[0].includes(` url=${url.slice(0, 200)} timeout=1 `))
})

test.serial('the timeout line drops the parts of a url that carry secrets', async t => {
  const userinfo = `user:${'secret'.repeat(40)}`
  const cases = [
    [
      `https://${userinfo}@example.com/@user/a?token=abc#access_token=abc`,
      'https://example.com/@user/a'
    ],
    ['wss://user:secret@example.com/b#access_token=abc?x=1', 'wss://example.com/b'],
    ['https://a@b@example.com/c@d', 'https://example.com/c@d'],
    ['HTTPS://user:secret@example.com/d', 'HTTPS://example.com/d'],
    [
      'view-source:web+2.0://user:secret@example.com/e?token=abc',
      'view-source:web+2.0://example.com/e'
    ],
    ['//user:secret@example.com/f?token=abc', '//example.com/f'],
    ['https://@example.com/g', 'https://example.com/g'],
    ['https://example.com?email=a@b', 'https://example.com'],
    ['https://example.com#a@b', 'https://example.com'],
    ['https://example.com\\@user', 'https://example.com\\\\@user'],
    ['https://user:pass@evil.com\\@real.com', 'https://evil.com\\\\@real.com'],
    ['https://example.com/proxy/http://a@b', 'https://example.com/proxy/http://a@b'],
    ['1://a@b', '1://a@b']
  ]
  const { lines } = await withDebug('browserless:brand', async () => {
    const steps = createSteps()
    cases.forEach(([url], index) => steps.timedOut(url, index + 1))
  })
  t.deepEqual(
    lines.map(line => line.match(/ url=(\S+) timeout=/)[1]),
    cases.map(([, expected]) => expected)
  )
})

test.serial('with both namespaces off nothing is timed or formatted', async t => {
  const { timeSpan } = createDebug
  createDebug.timeSpan = () => t.fail('timed a step while off')
  t.teardown(() => (createDebug.timeSpan = timeSpan))
  const url = new Proxy({}, { get: () => t.fail('formatted the url while off') })
  const pending = Promise.resolve(1)
  const failure = new Error('nope')
  const { value, lines } = await withDebug('browserless:screenshot', async () => {
    const steps = createSteps()
    t.is(
      steps.track('resolves', () => pending),
      pending
    )
    t.throws(
      () =>
        steps.track('throws', () => {
          throw failure
        }),
      { is: failure }
    )
    const value = steps.time('returns', () => 2)
    steps.timedOut(url, 1)
    return value
  })
  t.is(value, 2)
  t.deepEqual(lines, [])
})

test('the README lists every step the source names', t => {
  const read = file => readFileSync(path.join(__dirname, '..', file), 'utf8')
  const named = new Set(
    [...read('src/index.js').matchAll(/(?:steps\.(?:track|time)|capture)\(\s*'(\w+)'/g)].map(
      ([, name]) => name
    )
  )
  const table = read('README.md').split('### Step timings')[1].split('\n## ')[0]
  const listed = new Set(
    table
      .split('\n')
      .filter(line => line.startsWith('| `'))
      .flatMap(line => [...line.matchAll(/`(\w+)`/g)].map(([, name]) => name))
  )
  listed.delete('DOM')
  listed.delete('CSS')
  t.deepEqual([...listed].sort(), [...named].sort())
})
