'use strict'

const { getBrowserContext, runServer } = require('@browserless/test')
const { mkdtemp, rm } = require('fs/promises')
const { BroadcastChannel } = require('worker_threads')
const { createRequire } = require('module')
const { default: test } = require('ava')
const { getEventListeners } = require('events')
const { tmpdir } = require('os')
const path = require('path')

const errors = require('@browserless/errors')

const runLighthouse = require('../src/lighthouse')
const createLighthouse = require('..')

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
    workers.push({ exited: new Promise(resolve => worker.once('exit', resolve)) })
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

const startCommanded = async (t, { url, auditWorker = true }) => {
  const channel = openChannel(t)
  const page = await openPage(t)
  const call = new AbortController()
  const running = channel.next()
  const report = runLighthouse({
    url,
    page,
    auditWorker,
    config: COMMANDED_CONFIG,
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

test('a call that ends while its page is gathered starts no worker', async t => {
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
      config: PLAIN_CONFIG,
      signal: call.signal
    })
  )
  t.is(error.code, 'EBRWSRCONTEXTCONNRESET')
  t.is(workers.length, 0)
})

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
