'use strict'

const { getPage } = require('@browserless/test')
const { default: test } = require('ava')
const {
  baseSource,
  between,
  denseHtml,
  expression,
  gate,
  timeInPage
} = require('@browserless/test/perf')
const { dismissOverlays } = require('../src/dismiss')

const DISMISS_SOURCE = 'packages/goto/src/dismiss.js'

const base = baseSource(DISMISS_SOURCE)
const perf = base ? test.serial : test.serial.skip

perf('dismiss scan stays at or under the pull request base', async t => {
  const baseBody = between(base, 'const dismissOverlays = ', '\nconst WORLD_NAME')
  if (!baseBody) throw new Error('missing dismissOverlays')
  const page = await getPage(t)
  await page.setViewport({ width: 1280, height: 800 })
  await page.setContent(denseHtml())
  gate(t, [
    {
      name: 'dismiss',
      ...(await timeInPage(
        page,
        expression(`const dismissOverlays = ${dismissOverlays}`),
        expression(baseBody),
        {
          isolate: true
        }
      ))
    }
  ])
})
