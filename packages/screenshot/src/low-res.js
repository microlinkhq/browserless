'use strict'

const pReflect = require('p-reflect').default

const LOW_RES_SCALE = 0.1

const PORTRAIT = { angle: 0, type: 'portraitPrimary' }
const LANDSCAPE = { angle: 90, type: 'landscapePrimary' }

const metricsOf = ({ width, height, deviceScaleFactor = 1, isMobile = false, isLandscape }) => ({
  mobile: isMobile,
  width,
  height,
  deviceScaleFactor,
  screenOrientation: isLandscape ? LANDSCAPE : PORTRAIT
})

const drawAtScale = (page, metrics, scale) =>
  pReflect(
    (async () => page._client().send('Emulation.setDeviceMetricsOverride', { ...metrics, scale }))()
  )

module.exports = async (page, run) => {
  const viewport = page.viewport()
  if (!viewport) return run()
  const metrics = metricsOf(viewport)
  await drawAtScale(page, metrics, LOW_RES_SCALE)
  try {
    return await run()
  } finally {
    await drawAtScale(page, metrics, 1)
  }
}
