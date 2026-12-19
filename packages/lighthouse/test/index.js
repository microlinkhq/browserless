'use strict'

const { getBrowserContext, runServer } = require('@browserless/test')
const { default: test } = require('ava')
const { createRequire } = require('module')

const createLighthouse = require('..')

const lighthouse = t => createLighthouse(() => getBrowserContext(t))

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

test('default configuration', async t => {
  const url = await servePage(t)
  const report = await lighthouse(t)(url)
  t.true(report.audits['screenshot-thumbnails'].details.items.length > 0)
  t.snapshot(report.configSettings)
})

test('a run leaves the host debug namespaces enabled', async t => {
  const debug = createRequire(require.resolve('lighthouse/core/index.cjs'))('debug')
  const hostNamespaces = debug.namespaces
  debug.enable('host')
  t.teardown(() => debug.enable(hostNamespaces))
  const url = await servePage(t)
  await lighthouse(t)(url, { onlyAudits: ['accessibility'] })
  t.true(debug('host').enabled)
  t.false(debug('LH:status').enabled)
})

test('customize default configuration', async t => {
  const url = await servePage(t)
  const report = await lighthouse(t)(url, { onlyAudits: ['accessibility'] })
  t.deepEqual(report.configSettings.onlyAudits, ['accessibility'])
  t.snapshot(report.configSettings)
})

test('specifying custom different configuration', async t => {
  const url = await servePage(t)
  const report = await lighthouse(t)(url, { preset: 'lr-desktop' })
  t.snapshot(report.configSettings)
})

test('passing a different serializer', async t => {
  const url = await servePage(t)
  const report = await lighthouse(t)(url, {
    onlyAudits: ['accessibility'],
    output: 'html'
  })
  t.true(report.startsWith('<!--'))
  t.snapshot(report.configSettings)
})

test('handle timeout', async t => {
  const url = await runServer(t, () => new Promise(() => {}))

  const error = await t.throwsAsync(
    lighthouse(t)(url, {
      timeout: 500,
      onlyAudits: ['accessibility'],
      output: 'html'
    })
  )

  t.is(error.name, 'BrowserlessError')
  t.is(error.code, 'EBRWSRTIMEOUT')
})

test('overlapping runs all complete', async t => {
  const url = await servePage(t)
  const runs = [1, 2, 3].map(() => lighthouse(t)(url, { onlyAudits: ['accessibility'] }))
  const reports = await Promise.all(runs)
  reports.forEach(report => t.deepEqual(report.configSettings.onlyAudits, ['accessibility']))
})

test('an unknown preset rejects before a browser is started', async t => {
  let started = false
  const run = createLighthouse(() => {
    started = true
    return {}
  })
  await t.throwsAsync(run('http://127.0.0.1', { preset: 'desktp' }), {
    instanceOf: TypeError,
    message: /^Unknown Lighthouse preset `desktp`/
  })
  t.false(started)
})

const withFailingTeardown = withPage =>
  createLighthouse(async done => {
    done(async () => {
      throw new Error('the context never opened')
    })
    return { withPage: () => withPage }
  })

test('a failed teardown keeps the report', async t => {
  const report = await withFailingTeardown(async () => 'report')('https://example.com')
  t.is(report, 'report')
})

test('a failed teardown keeps the error the run threw', async t => {
  const error = new Error('lighthouse failed')
  const run = withFailingTeardown(async () => {
    throw error
  })
  t.is(await t.throwsAsync(run('https://example.com')), error)
})

test('overlapping runs each get their report without a retry', async t => {
  const url = await servePage(t)
  const runOnce = () =>
    createLighthouse(() => getBrowserContext(t, { retry: 0 }))(url, {
      onlyAudits: ['accessibility']
    })
  const reports = await Promise.all([runOnce(), runOnce(), runOnce()])
  reports.forEach(report => t.deepEqual(report.configSettings.onlyAudits, ['accessibility']))
})
