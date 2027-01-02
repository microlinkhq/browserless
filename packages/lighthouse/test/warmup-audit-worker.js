'use strict'

const { default: test } = require('ava')

const { warmup } = require('..')
const modulesLoadedByFirstRun = require('./helpers/modules-loaded-by-first-run')

test('after `warmup`, the first run with `auditWorker` loads no Lighthouse module on the main thread and reports its own timings only', async t => {
  const { report, loadedByRun, loadedBeforeRun } = await modulesLoadedByFirstRun(t, {
    auditWorker: true,
    beforeRun: warmup
  })
  t.true(loadedBeforeRun > 0)
  t.deepEqual(loadedByRun, [])
  t.is(report.audits['document-title'].score, 1)
  t.is(report.timing.entries.filter(entry => entry.name === 'lh:config').length, 1)
})
