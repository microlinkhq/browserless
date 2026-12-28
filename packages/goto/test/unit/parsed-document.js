'use strict'

const { EventEmitter } = require('node:events')
const { default: test } = require('ava')

const trackParsedDocument = require('../../src/parsed-document')

const MAIN_FRAME = 'main'

const fakePage = () => {
  const page = new EventEmitter()
  let client = new EventEmitter()
  page._client = () => client
  page.mainFrame = () => ({ _id: MAIN_FRAME })
  page.swapSession = () => {
    client = new EventEmitter()
  }
  return page
}

const respond = (page, loaderId) => {
  const response = { request: () => ({ id: loaderId }) }
  page.emit('response', response)
  return response
}

const commit = (page, loaderId, type = 'Navigation') =>
  page._client().emit('Page.frameNavigated', { frame: { id: MAIN_FRAME, loaderId }, type })

const lifecycle = (page, loaderId, name) =>
  page._client().emit('Page.lifecycleEvent', { frameId: MAIN_FRAME, loaderId, name })

const load = (page, loaderId) => {
  lifecycle(page, loaderId, 'init')
  const response = respond(page, loaderId)
  commit(page, loaderId)
  lifecycle(page, loaderId, 'DOMContentLoaded')
  return response
}

test('the response of the parsed document', t => {
  const page = fakePage()
  const stop = trackParsedDocument(page)
  const response = load(page, 'first')

  t.is(stop(), response)
})

test('no response once an activation swapped the CDP session', t => {
  const page = fakePage()
  const stop = trackParsedDocument(page)
  load(page, 'first')
  page.swapSession()

  t.is(stop(), undefined)
})

test('no response once a back/forward cache restore committed an earlier document', t => {
  const page = fakePage()
  const stop = trackParsedDocument(page)
  load(page, 'first')
  load(page, 'second')
  commit(page, 'first', 'BackForwardCacheRestore')

  t.is(stop(), undefined)
})

test('the listeners are detached', t => {
  const page = fakePage()
  trackParsedDocument(page)()

  t.deepEqual([...page.eventNames(), ...page._client().eventNames()], [])
})
