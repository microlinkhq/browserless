'use strict'

const { getBrowserContext, runServer } = require('@browserless/test')
const { mkdtemp, readdir, readFile, rm } = require('fs/promises')
const { BroadcastChannel, Worker } = require('worker_threads')
const { createRequire } = require('module')
const { default: test } = require('ava')
const { EventEmitter, getEventListeners, once } = require('events')
const { setTimeout: delay } = require('timers/promises')
const { fork } = require('child_process')
const { tmpdir } = require('os')
const path = require('path')

const errors = require('@browserless/errors')

const computeForTraceElements = require('../src/trace-analysis')
const { createAuditThread } = require('../src/audit-thread')
const withTraceElements = require('../src/trace-elements')
const runLighthouse = require('../src/lighthouse')
const getConfig = require('../src/get-config')
const createLighthouse = require('..')

const CONFIG_DIR = path.join(path.dirname(require.resolve('lighthouse/core/index.cjs')), 'config')

const PAGE = `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>lighthouse fixture</title></head>
  <body><main><h1>Lighthouse fixture</h1><p>A page served from localhost.</p></main></body>
</html>`

const servePage = t =>
  runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(PAGE)
  })

const serveError = t =>
  runServer(t, ({ res }) => {
    res.statusCode = 500
    res.setHeader('content-type', 'text/html')
    res.end(PAGE)
  })

const lighthouse = (t, opts) => createLighthouse(() => getBrowserContext(t, { retry: 0 }), opts)

const openPage = async t => (await getBrowserContext(t)).page()

const trackWorkers = t => {
  const workers = []
  const track = worker =>
    workers.push({
      heapLimitMb: worker.resourceLimits.maxOldGenerationSizeMb,
      exited: new Promise(resolve => worker.once('exit', resolve))
    })
  process.on('worker', track)
  t.teardown(() => process.off('worker', track))
  return workers
}

const TIMING = /"timing":\s*\{"entries":.*?\],"total":[\d.]+\}/

const withoutTiming = report => {
  if (typeof report === 'string') return report.replace(TIMING, '')
  const { timing, ...rest } = report
  return rest
}

const withoutSettings = ({ configSettings, ...report }) => report

const gatherAndSave = async (t, url, settings) => {
  const auditMode = await mkdtemp(path.join(tmpdir(), 'lighthouse-'))
  t.teardown(() => rm(auditMode, { recursive: true }))
  const report = await lighthouse(t, { auditWorker: true })(url, {
    ...settings,
    gatherMode: auditMode,
    auditMode
  })
  return { auditMode, report: withoutTiming(report) }
}

const auditOnAndOff = async (t, url, settings) => {
  const { auditMode, report } = await gatherAndSave(t, url, settings)
  const reports = []
  for (const output of ['json', 'html', 'csv']) {
    const opts = { ...settings, auditMode, output }
    const off = withoutTiming(await lighthouse(t)(url, opts))
    const on = withoutTiming(await lighthouse(t, { auditWorker: true })(url, opts))
    t.deepEqual(on, off, output)
    reports.push(on)
  }
  t.deepEqual(withoutSettings(report), withoutSettings(reports[0]))
  return reports
}

test('the report is the same as in process', async t => {
  const [json, html, csv] = await auditOnAndOff(t, await servePage(t))
  t.is(json.runtimeError, undefined)
  t.true(json.categories.performance.score > 0)
  t.true(html.startsWith('<!--'))
  t.true(csv.includes('largest-contentful-paint'))
})

test('the report of a preset is the same as in process', async t => {
  const settings = { preset: 'desktop', onlyCategories: ['performance'] }
  const [json] = await auditOnAndOff(t, await servePage(t), settings)
  t.is(json.configSettings.formFactor, 'desktop')
})

test('the report of a run with flags is the same as in process', async t => {
  const settings = { flags: { locale: 'es', onlyAudits: ['document-title'] } }
  const [json] = await auditOnAndOff(t, await servePage(t), settings)
  t.deepEqual(Object.keys(json.audits), ['document-title'])
  t.is(json.configSettings.locale, 'es')
})

test('the report of a page that fails to load is the same as in process', async t => {
  const [json] = await auditOnAndOff(t, await serveError(t))
  t.is(json.runtimeError.code, 'ERRORED_DOCUMENT_REQUEST')
  t.regex(json.runtimeError.message, /Status code: 500/)
})

const MOVING_PAGE = `<!doctype html>
<html lang="en">
  <head>
    <title>moving</title>
    <style>
      @keyframes grow { to { width: 300px } }
      #animated { animation: grow 1s infinite; width: 10px }
    </style>
  </head>
  <body>
    <h1 id="largest">The largest text of the page</h1>
    <div id="animated">animated</div>
    <p id="shifted">shifted</p>
    <script>
      setTimeout(() => {
        const banner = document.createElement('div')
        banner.style.height = '400px'
        document.body.prepend(banner)
      }, 200)
    </script>
  </body>
</html>`

const serveMovingPage = t =>
  runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(MOVING_PAGE)
  })

const gatherTraceElements = async (t, url, opts) => {
  const gatherMode = await mkdtemp(path.join(tmpdir(), 'lighthouse-'))
  t.teardown(() => rm(gatherMode, { recursive: true }))
  await lighthouse(t, opts)(url, {
    gatherMode,
    auditMode: gatherMode,
    onlyCategories: ['performance']
  })
  const { TraceElements } = JSON.parse(await readFile(path.join(gatherMode, 'artifacts.json')))
  return TraceElements.map(({ traceEventType, node, animations }) =>
    JSON.stringify({
      traceEventType,
      selector: node.selector,
      animations: animations?.map(({ animationId, ...animation }) => animation)
    })
  ).sort()
}

test('the elements of the trace are the same as in process', async t => {
  const url = await serveMovingPage(t)
  const off = await gatherTraceElements(t, url)
  const on = await gatherTraceElements(t, url, { auditWorker: true })
  t.deepEqual(on, off)
  const found = on.map(element => JSON.parse(element).traceEventType)
  t.deepEqual([...new Set(found)], ['animation', 'layout-shift', 'trace-engine'])
})

test('the trace is analyzed once, on the worker', async t => {
  const { TraceEngineResult } = await import('lighthouse/core/computed/trace-engine-result.js')
  const compute = TraceEngineResult.compute_
  const analyzed = []
  TraceEngineResult.compute_ = (input, context) => {
    analyzed.push(input.settings.channel)
    return compute.call(TraceEngineResult, input, context)
  }
  t.teardown(() => (TraceEngineResult.compute_ = compute))
  const url = await servePage(t)
  const run = async (channel, opts) => {
    const { timing } = await lighthouse(t, opts)(url, {
      onlyCategories: ['performance'],
      flags: { channel }
    })
    return timing.entries.filter(({ name }) => name === 'lh:computed:TraceEngineResult').length
  }

  await run('in-process')
  t.is(await run('on-worker', { auditWorker: true }), 1)
  t.is(analyzed.filter(channel => channel === 'in-process').length, 1)
  t.false(analyzed.includes('on-worker'))
})

test('a trace that cannot be analyzed fails with the error of Lighthouse', async t => {
  const thread = createAuditThread({
    config: PLAIN_CONFIG,
    page: fakePage(),
    signal: new AbortController().signal,
    heapLimitMb: 1024
  })
  t.teardown(() => thread.end())
  const error = await t.throwsAsync(
    thread.analyzeTrace({
      trace: { traceEvents: [] },
      SourceMaps: [],
      settings: {},
      HostDPR: 1
    })
  )
  t.is(error.name, 'LighthouseError')
  t.is(error.code, 'NO_TRACING_STARTED')
  t.truthy(error.friendlyMessage)
})

const ANALYZED_AUDIT = 'lcp-breakdown-insight'

const ANALYZED_CONFIG = {
  extends: 'lighthouse:default',
  settings: { onlyAudits: [ANALYZED_AUDIT], output: 'json' }
}

const reportOnWorker = async (t, url, opts) =>
  runLighthouse({
    url,
    page: await openPage(t),
    auditWorker: true,
    config: ANALYZED_CONFIG,
    signal: new AbortController().signal,
    ...opts
  })

const trackMessages = t => {
  const messages = []
  const { postMessage } = Worker.prototype
  Worker.prototype.postMessage = function (message) {
    messages.push(message)
    return postMessage.call(this, message)
  }
  t.teardown(() => (Worker.prototype.postMessage = postMessage))
  return messages
}

test('the trace is copied to the worker once', async t => {
  const messages = trackMessages(t)
  const report = await reportOnWorker(t, await servePage(t))
  t.is(report.audits[ANALYZED_AUDIT].errorMessage, undefined)
  t.deepEqual(
    messages.map(({ task, input }) => [task, 'trace' in input]),
    [
      ['analyzeTrace', true],
      ['audit', false]
    ]
  )
  const [, { input }] = messages
  t.false('Trace' in input.artifacts)
  t.false('SourceMaps' in input.artifacts)
  t.true('DevtoolsLog' in input.artifacts)
})

test('a worker that dies while it analyzes the trace rejects its run with that error', async t => {
  const { getHeapStatistics } = Worker.prototype
  Worker.prototype.getHeapStatistics = async () => ({
    heap_size_limit: 2 ** 32,
    used_heap_size: 2 ** 31
  })
  t.teardown(() => (Worker.prototype.getHeapStatistics = getHeapStatistics))
  const messages = trackMessages(t)
  const workers = trackWorkers(t)
  const error = await t.throwsAsync(
    reportOnWorker(t, await servePage(t), { auditWorker: { heapLimitMb: 1024 } })
  )
  t.is(error.code, 'ERR_WORKER_OUT_OF_MEMORY')
  t.is(messages[0].task, 'analyzeTrace')
  t.is(workers.length, 1)
  await workers[0].exited
})

test('a call that ends while its trace is analyzed stops the worker', async t => {
  const workers = trackWorkers(t)
  const messages = trackMessages(t)
  const call = new AbortController()
  process.once('worker', () => call.abort())
  const error = await t.throwsAsync(reportOnWorker(t, await servePage(t), { signal: call.signal }))
  t.is(error.code, 'EBRWSRCONTEXTCONNRESET')
  t.deepEqual(
    messages.map(({ task }) => task),
    ['analyzeTrace', 'audit']
  )
  t.is(workers.length, 1)
  await workers[0].exited
})

const startThread = t => {
  const thread = createAuditThread({
    config: PLAIN_CONFIG,
    page: fakePage(),
    signal: new AbortController().signal,
    heapLimitMb: 1024
  })
  t.teardown(() => thread.end())
  return thread
}

const EMPTY_TRACE_INPUT = { trace: { traceEvents: [] }, SourceMaps: [], settings: {}, HostDPR: 1 }

const stubHeapStatistics = (t, getHeapStatistics) => {
  const original = Worker.prototype.getHeapStatistics
  Worker.prototype.getHeapStatistics = getHeapStatistics
  t.teardown(() => (Worker.prototype.getHeapStatistics = original))
}

const interceptMessages = (t, intercept) => {
  const { postMessage } = Worker.prototype
  Worker.prototype.postMessage = function (message) {
    return postMessage.call(this, intercept(message))
  }
  t.teardown(() => (Worker.prototype.postMessage = postMessage))
}

const failToSendTheTrace = message => {
  if (message.task === 'analyzeTrace') throw new Error('not cloneable')
  return message
}

test('a worker over its limit is stopped without waiting for the run to end', async t => {
  stubHeapStatistics(t, async () => ({ heap_size_limit: 2 ** 32, used_heap_size: 2 ** 31 }))
  const workers = trackWorkers(t)
  await t.throwsAsync(startThread(t).analyzeTrace(EMPTY_TRACE_INPUT), {
    code: 'ERR_WORKER_OUT_OF_MEMORY'
  })
  await workers[0].exited
})

test('a trace that cannot be sent leaves no unhandled rejection', async t => {
  interceptMessages(t, failToSendTheTrace)
  const workers = trackWorkers(t)
  const created = once(process, 'worker')
  const thread = startThread(t)
  await t.throwsAsync(thread.analyzeTrace(EMPTY_TRACE_INPUT), { message: 'not cloneable' })
  await created
  thread.end()
  await workers[0].exited
  await delay(50)
})

test('a trace that could not be sent to be analyzed is sent to be audited', async t => {
  const sent = []
  interceptMessages(t, message => {
    sent.push(message)
    return failToSendTheTrace(message)
  })
  await reportOnWorker(t, await servePage(t))
  const audit = sent.find(({ task }) => task === 'audit')
  t.true('Trace' in audit.input.artifacts)
  t.true('SourceMaps' in audit.input.artifacts)
})

test('a run whose trace cannot be analyzed still reports', async t => {
  interceptMessages(t, message =>
    message.task === 'analyzeTrace'
      ? { ...message, input: { ...message.input, trace: { traceEvents: [] } } }
      : message
  )
  const report = await reportOnWorker(t, await servePage(t))
  t.truthy(report.audits[ANALYZED_AUDIT].errorMessage)
})

test('a run ends its worker while its call is still open', async t => {
  const workers = trackWorkers(t)
  await reportOnWorker(t, await servePage(t))
  t.is(workers.length, 1)
  await workers[0].exited
})

test('a heap check the worker cannot answer is skipped', async t => {
  let checks = 0
  stubHeapStatistics(t, async () => {
    checks++
    throw new Error('not running')
  })
  const report = await reportOnWorker(t, await servePage(t))
  t.is(report.audits[ANALYZED_AUDIT].errorMessage, undefined)
  t.true(checks > 0)
})

test('a config that extends another one is rejected as in process', async t => {
  await t.throwsAsync(
    reportOnWorker(t, await servePage(t), {
      config: { extends: 'missing', settings: { output: 'json' } }
    }),
    { message: /only valid extension method/ }
  )
})

const resolveArtifacts = async config => {
  const { default: Log } = await import('lighthouse/core/lib/lighthouse-logger.js')
  const { initializeConfig } = await import('lighthouse/core/config/config.js')
  const { resolvedConfig } = await initializeConfig('navigation', config)
  Log.takeTimeEntries()
  return resolvedConfig.artifacts
}

test('the elements of every preset are analyzed on the worker', async t => {
  const shipped = (await readdir(CONFIG_DIR))
    .filter(file => file.endsWith('-config.js'))
    .map(file => file.replace('-config.js', ''))
  const presets = [undefined, ...shipped]
  t.true(presets.includes('default'))
  for (const preset of presets) {
    const config = await getConfig({ preset })
    const expected = await resolveArtifacts(config)
    const actual = await resolveArtifacts(await withTraceElements(config, () => {}))
    t.deepEqual(
      actual.map(({ id }) => id),
      expected.map(({ id }) => id),
      String(preset)
    )
    const gatherer = actual.find(({ id }) => id === 'TraceElements').gatherer.instance
    const original = expected.find(({ id }) => id === 'TraceElements').gatherer.instance
    t.not(gatherer.constructor, original.constructor, String(preset))
    t.true(gatherer instanceof original.constructor, String(preset))
  }
})

test('a config that extends nothing gets no default artifacts', async t => {
  const settings = { output: 'json' }
  const bare = await withTraceElements({ settings }, () => {})
  t.is(bare.artifacts, undefined)
  const own = await withTraceElements({ artifacts: [{ id: 'Trace', gatherer: 'trace' }] }, () => {})
  t.deepEqual(own.artifacts, [{ id: 'Trace', gatherer: 'trace' }])
})

test('a trace without insights or layout shifts has no elements', async t => {
  const stubbed = [
    [
      'trace-engine-result',
      'TraceEngineResult',
      { insights: new Map(), data: { LayoutShifts: {} } }
    ],
    ['processed-trace', 'ProcessedTrace', { mainThreadEvents: [], timeOriginEvt: { args: {} } }],
    ['metrics/cumulative-layout-shift', 'CumulativeLayoutShift', { impactByNodeId: new Map() }]
  ]
  for (const [file, name, value] of stubbed) {
    const { [name]: computed } = await import(`lighthouse/core/computed/${file}.js`)
    const { request } = computed
    computed.request = async () => value
    t.teardown(() => (computed.request = request))
  }
  const computed = await computeForTraceElements({}, new Map())
  t.is(computed.TraceEngineResult.insights.size, 0)
  t.deepEqual(computed.TraceEngineResult.data.LayoutShifts.clusters, [{ events: [] }])
})

test('the timing keeps both phases on one clock', async t => {
  const url = await servePage(t)
  const settings = { onlyAudits: ['document-title'] }
  const off = await lighthouse(t)(url, settings)
  const on = await lighthouse(t, { auditWorker: true })(url, settings)
  const steps = ({ timing }) =>
    timing.entries.map(({ name }) => name).filter(name => !name.startsWith('lh:computed:'))
  t.deepEqual(steps(on).sort(), steps(off).sort())
  const phase = name => on.timing.entries.find(entry => entry.name === name)
  const gather = phase('lh:runner:gather')
  const audit = phase('lh:runner:audit')
  t.true(audit.startTime >= gather.startTime + gather.duration)
  t.true(audit.startTime + audit.duration <= performance.now())
})

test('no worker starts without the option', async t => {
  const workers = trackWorkers(t)
  await lighthouse(t)(await servePage(t), { onlyAudits: ['document-title'] })
  t.is(workers.length, 0)
})

test('the worker ends with its report and the host keeps its debug namespaces', async t => {
  const debug = createRequire(require.resolve('lighthouse/core/index.cjs'))('debug')
  const hostNamespaces = debug.namespaces
  debug.enable('host')
  t.teardown(() => debug.enable(hostNamespaces))
  const workers = trackWorkers(t)
  await lighthouse(t, { auditWorker: true })(await servePage(t), {
    onlyAudits: ['document-title']
  })
  t.is(workers.length, 1)
  t.is(workers[0].heapLimitMb, 2048)
  await workers[0].exited
  t.true(debug('host').enabled)
  t.false(debug('LH:status').enabled)
})

const COMMANDED_CONFIG = {
  extends: 'lighthouse:default',
  audits: [path.join(__dirname, 'fixtures/commanded-audit.mjs')],
  settings: { onlyAudits: ['commanded-audit'], output: 'json' }
}

const PLAIN_CONFIG = {
  extends: 'lighthouse:default',
  settings: { onlyAudits: ['document-title'], output: 'json' }
}

const openChannel = t => {
  const channel = new BroadcastChannel('commanded-audit')
  t.teardown(() => channel.close())
  return {
    send: command => channel.postMessage(command),
    next: () => new Promise(resolve => (channel.onmessage = ({ data }) => resolve(data)))
  }
}

const fakePage = () => Object.assign(new EventEmitter(), { isClosed: () => false })

const withSettings = (config, settings) => ({
  ...config,
  settings: { ...config.settings, ...settings }
})

let savedArtifacts

test.after.always(() => savedArtifacts && rm(savedArtifacts, { recursive: true }))

const saveArtifacts = async t => {
  if (savedArtifacts) return savedArtifacts
  savedArtifacts = await mkdtemp(path.join(tmpdir(), 'lighthouse-'))
  const { navigationGather } = await import('lighthouse/core/gather/navigation-runner.js')
  await navigationGather(await openPage(t), await servePage(t), {
    config: withSettings(COMMANDED_CONFIG, { gatherMode: savedArtifacts })
  })
  return savedArtifacts
}

const startCommanded = async (t, { url, auditWorker = true, flags, saved }) => {
  const channel = openChannel(t)
  const page = saved ? fakePage() : await openPage(t)
  const call = new AbortController()
  const running = channel.next()
  const report = runLighthouse({
    url,
    page,
    flags,
    auditWorker,
    config: saved ? withSettings(COMMANDED_CONFIG, { auditMode: saved }) : COMMANDED_CONFIG,
    signal: call.signal
  })
  await Promise.race([
    running,
    report.then(({ audits }) => {
      throw new Error(`the audit never ran: ${audits['commanded-audit'].errorMessage}`)
    })
  ])
  return { channel, page, call, report }
}

const runPlain = async (t, url) =>
  runLighthouse({
    url,
    page: await openPage(t),
    auditWorker: true,
    config: PLAIN_CONFIG,
    signal: new AbortController().signal
  })

const cpuUsedBy = async run => {
  const before = process.threadCpuUsage()
  await run()
  const { user, system } = process.threadCpuUsage(before)
  return user + system
}

test('the audit spends the CPU of its worker, not of the main thread', async t => {
  const url = await servePage(t)
  const microseconds = 2e6
  const burn = async auditWorker => {
    const { channel, report } = await startCommanded(t, { url, auditWorker })
    return cpuUsedBy(() => {
      channel.send({ name: 'burn', microseconds })
      return report
    })
  }
  t.true((await burn(false)) >= microseconds)
  t.true((await burn(true)) < microseconds / 2)
})

test('a run gathers and reports while the audit of another one is running', async t => {
  const url = await servePage(t)
  const { channel, report } = await startCommanded(t, { url })
  const overlapping = await runPlain(t, url)
  channel.send({ name: 'report' })
  const phases = ({ timing }) =>
    timing.entries.map(({ name }) => name).filter(name => /^lh:runner:(gather|audit)$/.test(name))
  t.is(overlapping.audits['document-title'].score, 1)
  t.deepEqual(phases(overlapping), ['lh:runner:gather', 'lh:runner:audit'])
  t.is((await report).audits['commanded-audit'].score, 1)
  t.deepEqual(phases(await report), ['lh:runner:gather', 'lh:runner:audit'])
})

test('two runs on workers gather one page at a time', async t => {
  const url = await servePage(t)
  const { default: Log } = await import('lighthouse/core/lib/lighthouse-logger.js')
  const phases = []
  const track = ([event, message]) => {
    if (message === 'Gather phase') phases.push(event)
  }
  Log.events.on('status', track)
  Log.events.on('statusEnd', track)
  t.teardown(() => {
    Log.events.off('status', track)
    Log.events.off('statusEnd', track)
  })
  await Promise.all([runPlain(t, url), runPlain(t, url)])
  t.deepEqual(phases, ['status', 'statusEnd', 'status', 'statusEnd'])
})

const abandonments = {
  'an ended call': ({ call }) => call.abort(),
  'a closed page': ({ page }) => page.close()
}

for (const [title, abandon] of Object.entries(abandonments)) {
  test(`${title} stops an audit stuck in a loop`, async t => {
    const workers = trackWorkers(t)
    const url = await servePage(t)
    const run = await startCommanded(t, { url })
    const looping = run.channel.next()
    run.channel.send({ name: 'loop' })
    t.is(await looping, 'looping')
    const rejected = t.throwsAsync(run.report)
    await abandon(run)
    t.is((await rejected).code, 'EBRWSRCONTEXTCONNRESET')
    await workers[0].exited
    t.is((await runPlain(t, url)).audits['document-title'].score, 1)
  })
}

const gatheredConfigs = {
  'that analyzes no trace': () => PLAIN_CONFIG,
  'that analyzes its trace': () => ANALYZED_CONFIG
}

for (const [title, getGatheredConfig] of Object.entries(gatheredConfigs)) {
  test(`a call ${title} and ends while its page is gathered starts no worker`, async t => {
    const workers = trackWorkers(t)
    const call = new AbortController()
    const url = await runServer(t, ({ res }) => {
      call.abort()
      res.setHeader('content-type', 'text/html')
      res.end(PAGE)
    })
    const error = await t.throwsAsync(
      runLighthouse({
        url,
        page: await openPage(t),
        auditWorker: true,
        config: getGatheredConfig(),
        signal: call.signal
      })
    )
    t.is(error.code, 'EBRWSRCONTEXTCONNRESET')
    t.is(workers.length, 0)
  })
}

const failures = {
  'runs out of memory': {
    command: 'hoard',
    auditWorker: { heapLimitMb: 128 },
    expected: { code: 'ERR_WORKER_OUT_OF_MEMORY', message: /more than 128 MB/ }
  },
  crashes: { command: 'crash', expected: { message: 'crashed', code: 'ECRASHED' } },
  exits: { command: 'exit', expected: { message: /exited with code 7/ } }
}

for (const [title, { command, auditWorker, expected }] of Object.entries(failures)) {
  test(`a worker that ${title} rejects only its own run`, async t => {
    const url = await servePage(t)
    const workers = trackWorkers(t)
    const { channel, call, report } = await startCommanded(t, { url, auditWorker })
    const other = runPlain(t, url)
    const rejected = t.throwsAsync(report, expected)
    channel.send({ name: command })
    t.false(errors.isRetryable(await rejected))
    await workers[0].exited
    t.is(getEventListeners(call.signal, 'abort').length, 0)
    t.is((await other).audits['document-title'].score, 1)
  })
}

test('a worker that throws a primitive or a native error rejects with an Error', async t => {
  const saved = await saveArtifacts(t)
  for (const thrown of [null, 'crashed']) {
    const { channel, report } = await startCommanded(t, { saved })
    const rejected = t.throwsAsync(report, { instanceOf: Error, message: String(thrown) })
    channel.send({ name: 'crash', thrown })
    await rejected
  }
  const { channel, report } = await startCommanded(t, { saved })
  const rejected = t.throwsAsync(report, { instanceOf: Error })
  channel.send({ name: 'crashNatively' })
  t.regex((await rejected).stack, /AbortError: crashed/)
})

test('the worker logs at the level of the run', async t => {
  const saved = await saveArtifacts(t)
  const levels = [
    [undefined, '-LH:*, LH:*:error'],
    [{}, '-LH:*, LH:*:error'],
    [{ logLevel: 'silent' }, '-LH:*']
  ]
  for (const [flags, namespaces] of levels) {
    const { channel, report } = await startCommanded(t, { saved, flags })
    const logged = channel.next()
    channel.send({ name: 'logging' })
    t.is(await logged, namespaces)
    await report
  }
})

test('a run on saved artifacts leaves no timing marks or heap checks behind', async t => {
  const saved = await saveArtifacts(t)
  const { default: Log } = await import('lighthouse/core/lib/lighthouse-logger.js')
  const { getHeapStatistics } = Worker.prototype
  let heapChecks = 0
  Worker.prototype.getHeapStatistics = function () {
    heapChecks++
    return getHeapStatistics.call(this)
  }
  t.teardown(() => (Worker.prototype.getHeapStatistics = getHeapStatistics))
  const workers = trackWorkers(t)
  const { channel, report } = await startCommanded(t, { saved })
  await delay(250)
  channel.send({ name: 'report' })
  await report
  await workers[0].exited
  const checksAtExit = heapChecks
  await delay(250)
  t.true(checksAtExit > 1)
  t.is(heapChecks, checksAtExit)
  t.deepEqual(Log.getTimeEntries(), [])
})

test('the heap limit stays below the --max-old-space-size of the process', async t => {
  const saved = await saveArtifacts(t)
  const child = fork(path.join(__dirname, 'fixtures/hoard-on-worker.js'), [saved], {
    execArgv: ['--max-old-space-size=256'],
    env: { ...process.env, NODE_OPTIONS: '' }
  })
  t.teardown(() => child.kill())
  const outcomes = []
  child.on('message', outcome => outcomes.push(outcome))
  const [exitCode, signal] = await once(child, 'close')
  t.deepEqual({ exitCode, signal }, { exitCode: 0, signal: null })
  t.is(outcomes.length, 1)
  t.is(outcomes[0].code, 'ERR_WORKER_OUT_OF_MEMORY')
  t.regex(outcomes[0].message, /^The audit worker needs more than 1[23]\d MB of heap$/)
})

test('a worker is stopped at its limit, or earlier when its heap cap leaves too little room', async t => {
  const saved = await saveArtifacts(t)
  const { getHeapStatistics } = Worker.prototype
  t.teardown(() => (Worker.prototype.getHeapStatistics = getHeapStatistics))
  const cases = [
    { capMb: 2560, heapLimitMb: 1536, stopAtMb: 1536 },
    { capMb: 3000, heapLimitMb: 2500, stopAtMb: 1976 },
    { capMb: 1500, heapLimitMb: 1024, stopAtMb: 750 }
  ]
  for (const { capMb, heapLimitMb, stopAtMb } of cases) {
    Worker.prototype.getHeapStatistics = async function () {
      const heapCapMb = capMb + this.resourceLimits.maxYoungGenerationSizeMb
      return { heap_size_limit: heapCapMb * 2 ** 20, used_heap_size: (stopAtMb + 1) * 2 ** 20 }
    }
    const error = await t.throwsAsync(
      runLighthouse({
        url: 'http://127.0.0.1',
        page: fakePage(),
        auditWorker: { heapLimitMb },
        config: withSettings(COMMANDED_CONFIG, { auditMode: saved }),
        signal: new AbortController().signal
      })
    )
    t.is(error.message, `The audit worker needs more than ${stopAtMb} MB of heap`)
  }
})

test('an invalid heapLimitMb rejects before a worker starts', async t => {
  const workers = trackWorkers(t)
  for (const heapLimitMb of [0, -2000, NaN, Infinity, '128', null]) {
    const run = runLighthouse({
      url: 'http://127.0.0.1',
      page: fakePage(),
      auditWorker: { heapLimitMb },
      config: withSettings(PLAIN_CONFIG, { auditMode: '/missing' }),
      signal: new AbortController().signal
    })
    await t.throwsAsync(run, {
      instanceOf: TypeError,
      message: /heapLimitMb/
    })
  }
  t.is(workers.length, 0)
})

test('a failed audit reaches the host when unhandled rejections are ignored', async t => {
  const worker = new Worker(path.join(__dirname, '../src/audit-worker.js'), {
    execArgv: ['--unhandled-rejections=none'],
    workerData: { config: { extends: 'missing', settings: { output: 'json' } } }
  })
  worker.postMessage({ task: 'audit', input: { artifacts: {}, artifactErrors: '{}' } })
  const error = await new Promise(resolve => {
    worker.once('error', resolve)
    worker.once('exit', () => resolve(undefined))
  })
  t.regex(error?.message, /only valid extension method/)
})
