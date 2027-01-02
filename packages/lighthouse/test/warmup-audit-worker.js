'use strict'

const { default: test } = require('ava')

const firstRunAfterWarmup = require('./helpers/first-run-after-warmup')

test('after `warmup`, the first run with `auditWorker` loads no Lighthouse module on the main thread and reports its own timings only', async t => {
  const { report, loadedByWarmup, loadedByRun } = await firstRunAfterWarmup(t, {
    auditWorker: true
  })
  t.true(loadedByWarmup.length > 0)
  t.deepEqual(loadedByRun, [])
  t.is(report.audits['document-title'].score, 1)
  t.is(report.timing.entries.filter(entry => entry.name === 'lh:config').length, 1)
})
