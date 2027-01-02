'use strict'

const { toMetricsOverride } = require('@browserless/goto/src/screen')
const pReflect = require('p-reflect').default

const LOW_RES_SCALE = 0.1

const drawAtScale = async (page, scale) => {
  const viewport = page.viewport()
  if (!viewport) return
  const metrics = { ...toMetricsOverride(viewport), scale }
  await pReflect(page._client().send('Emulation.setDeviceMetricsOverride', metrics))
}

module.exports = async (page, run) => {
  await drawAtScale(page, LOW_RES_SCALE)
  try {
    return await run()
  } finally {
    await drawAtScale(page, 1)
  }
}
