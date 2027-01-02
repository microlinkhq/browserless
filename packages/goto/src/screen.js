'use strict'

const DESKTOP_SCREENS = [
  { width: 1366, height: 768 },
  { width: 1440, height: 900 },
  { width: 1536, height: 864 },
  { width: 1920, height: 1080 },
  { width: 2560, height: 1440 },
  { width: 3840, height: 2160 }
]

const PORTRAIT_DESKTOP_SCREENS = DESKTOP_SCREENS.map(({ width, height }) => ({
  width: height,
  height: width
}))

const BROWSER_UI_HEIGHT = 87

const PORTRAIT = { angle: 0, type: 'portraitPrimary' }
const LANDSCAPE = { angle: 90, type: 'landscapePrimary' }

const toMetricsOverride = viewport => ({
  mobile: Boolean(viewport.isMobile),
  width: viewport.width,
  height: viewport.height,
  deviceScaleFactor: viewport.deviceScaleFactor ?? 1,
  screenOrientation: viewport.isLandscape ? LANDSCAPE : PORTRAIT
})

const findScreen = ({ width, height }) =>
  (height > width ? PORTRAIT_DESKTOP_SCREENS : DESKTOP_SCREENS).find(
    screen => screen.width >= width && screen.height >= height
  )

const getScreen = viewport =>
  findScreen(viewport) ?? { width: viewport.width, height: viewport.height }

/* Chromium hangs on a window of 65500 pixels, so a viewport no screen holds gets none. */
const getWindow = (viewport, trackedScreen) => {
  if (!viewport || viewport.isMobile || !viewport.width || !viewport.height) return undefined
  const screen = findScreen(viewport)
  if (!screen) return undefined
  return {
    left: 0,
    top: 0,
    width: viewport.width,
    height: Math.min(viewport.height + BROWSER_UI_HEIGHT, (trackedScreen ?? screen).height)
  }
}

module.exports = { getScreen, getWindow, toMetricsOverride }
