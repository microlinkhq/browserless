'use strict'

module.exports = page => {
  const client = page._client()
  const mainFrameId = page.mainFrame()._id
  const responsesById = new Map()
  let parsedLoaderId

  const onResponse = response => responsesById.set(response.request().id, response)

  const onLifecycleEvent = ({ frameId, loaderId, name }) => {
    if (frameId !== mainFrameId) return
    if (name === 'init') parsedLoaderId = undefined
    if (name === 'DOMContentLoaded') parsedLoaderId = loaderId
  }

  const onFrameNavigated = ({ frame }) => {
    if (frame.id === mainFrameId) parsedLoaderId = undefined
  }

  page.on('response', onResponse)
  client.on('Page.lifecycleEvent', onLifecycleEvent)
  client.on('Page.frameNavigated', onFrameNavigated)

  return () => {
    page.off('response', onResponse)
    client.off('Page.lifecycleEvent', onLifecycleEvent)
    client.off('Page.frameNavigated', onFrameNavigated)
    if (page._client() === client) return responsesById.get(parsedLoaderId)
  }
}
