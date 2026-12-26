'use strict'

const NAVIGATED_DURING_CAPTURE =
  'Execution context was destroyed: the main frame navigated during Page.captureScreenshot'

const isMainFrame = ({ frame }) => frame.parentId === undefined

const watchMainFrameNavigation = page => {
  const client = page._client()
  let onNavigated
  const navigated = new Promise((resolve, reject) => {
    onNavigated = event => {
      if (isMainFrame(event)) reject(new Error(NAVIGATED_DURING_CAPTURE))
    }
    client.on('Page.frameNavigated', onNavigated)
  })
  return { navigated, stop: () => client.off('Page.frameNavigated', onNavigated) }
}

const captureUnlessNavigated = async (page, session, params) => {
  const { navigated, stop } = watchMainFrameNavigation(page)
  try {
    const { data } = await Promise.race([session.send('Page.captureScreenshot', params), navigated])
    return data
  } finally {
    stop()
  }
}

module.exports = captureUnlessNavigated
