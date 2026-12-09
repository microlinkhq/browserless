'use strict'

const {
  AUTOCONSENT_BINDING,
  AUTOCONSENT_WORLD,
  enableBlockingInPage
} = require('../../src/adblock')

const TOP_FRAME_ID = 'main'
const AUTOCONSENT_CONTEXT_ID = 1

const createHarness = () => {
  const handlers = {}
  const client = {
    on: (event, handler) => {
      handlers[event] = handler
    },
    off: () => {},
    send: async () => ({})
  }
  const page = {
    _client: () => client,
    mainFrame: () => ({ _id: TOP_FRAME_ID }),
    on: () => {},
    off: () => {}
  }
  const { autoconsent, engine } = enableBlockingInPage(page, 5000)
  autoconsent.catch(() => {})
  engine.catch(() => {})
  handlers['Runtime.executionContextCreated']({
    context: {
      id: AUTOCONSENT_CONTEXT_ID,
      name: AUTOCONSENT_WORLD,
      auxData: { frameId: TOP_FRAME_ID }
    }
  })
  const send = message => {
    handlers['Runtime.bindingCalled']({
      name: AUTOCONSENT_BINDING,
      executionContextId: AUTOCONSENT_CONTEXT_ID,
      payload: JSON.stringify(message)
    })
  }
  return { page, client, send }
}

const settlesWithin = (promise, ms) =>
  Promise.race([promise.then(() => true), new Promise(resolve => setTimeout(resolve, ms, false))])

const elapsedFor = async promise => {
  const startedAt = Date.now()
  await promise
  return Date.now() - startedAt
}

module.exports = { createHarness, settlesWithin, elapsedFor }
