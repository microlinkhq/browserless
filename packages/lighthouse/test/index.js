'use strict'

const { getBrowserContext } = require('@browserless/test')
const { default: test } = require('ava')

const createLighthouse = require('..')

const lighthouse = t => createLighthouse(() => getBrowserContext(t))

test('default configuration', async t => {
  const url = 'https://example.com'
  const report = await lighthouse(t)(url)
  t.true(report.audits['screenshot-thumbnails'].details.items.length > 0)
  t.snapshot(report.configSettings)
})

test('customize default configuration', async t => {
  const url = 'https://kikobeats.com'
  const report = await lighthouse(t)(url, { onlyAudits: ['accessibility'] })
  t.deepEqual(report.configSettings.onlyAudits, ['accessibility'])
  t.snapshot(report.configSettings)
})

test('specifying custom different configuration', async t => {
  const url = 'https://example.vercel.sh'
  const report = await lighthouse(t)(url, { preset: 'lr-desktop' })
  t.snapshot(report.configSettings)
})

test('passing a different serializer', async t => {
  const url = 'https://javivelasco.com'
  const report = await lighthouse(t)(url, {
    onlyAudits: ['accessibility'],
    output: 'html'
  })
  t.true(report.startsWith('<!--'))
  t.snapshot(report.configSettings)
})

test('handle timeout', async t => {
  const url = 'https://germanro.vercel.app'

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
  const url = 'https://example.com'
  const runs = [1, 2, 3].map(() => lighthouse(t)(url, { onlyAudits: ['accessibility'] }))
  const reports = await Promise.all(runs)
  reports.forEach(report => t.deepEqual(report.configSettings.onlyAudits, ['accessibility']))
})
