'use strict'

const { default: test } = require('ava')
const { EventEmitter } = require('node:events')
const { WebSocketServer } = require('ws')

const { openWebSocketSession: openSession, MAX_MESSAGE_BYTES } = require('../src/session/websocket')

const SESSION_ID = 'session'

const startBrowser = async (t, onCommand, { failAttach = false } = {}) => {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 })
  await new Promise(resolve => server.once('listening', resolve))
  t.teardown(() => server.close())
  const connections = []
  server.on('connection', socket => {
    connections.push(socket)
    socket.on('message', data => {
      const { id, method } = JSON.parse(data)
      if (method === 'Target.attachToTarget') {
        if (failAttach) {
          return socket.send(
            JSON.stringify({ id, error: { message: 'No target with given id found' } })
          )
        }
        return socket.send(JSON.stringify({ id, result: { sessionId: SESSION_ID } }))
      }
      onCommand({ socket, id, method })
    })
  })
  const browser = Object.assign(new EventEmitter(), {
    wsEndpoint: () => `ws://127.0.0.1:${server.address().port}`
  })
  const page = {
    browser: () => browser,
    mainFrame: () => ({ _id: 'target' })
  }
  return { page, browser, connections }
}

const event = (method, params) => JSON.stringify({ method, params, sessionId: SESSION_ID })

test('commands resolve with their result and events reach their listeners', async t => {
  const { page } = await startBrowser(t, ({ socket, id }) => {
    socket.send(event('DOM.attributeModified', { name: 'id' }))
    socket.send(JSON.stringify({ id, result: { ok: true } }))
  })
  const session = await openSession(page, { budget: 1024, onExceeded: () => t.fail() })
  const seen = []
  session.on('DOM.attributeModified', params => seen.push(params.name))
  t.deepEqual(await session.send('DOM.enable'), { ok: true })
  t.deepEqual(seen, ['id'])
  await session.detach()
  t.true(session.detached)
})

test('crossing the byte budget closes the session at once, rejects pending commands and drops later frames', async t => {
  const { page } = await startBrowser(t, ({ socket }) => {
    socket.send(event('CSS.styleSheetAdded', { header: { title: 'x'.repeat(4096) } }))
    socket.send(event('DOM.attributeModified', { name: 'late' }))
  })
  let exceeded = 0
  const session = await openSession(page, { budget: 2048, onExceeded: () => exceeded++ })
  const seen = []
  session.on('DOM.attributeModified', params => seen.push(params.name))
  session.on('CSS.styleSheetAdded', () => seen.push('sheet'))
  await t.throwsAsync(session.send('CSS.enable'), { message: 'Brand session closed' })
  await new Promise(resolve => setTimeout(resolve, 100))
  t.is(exceeded, 1)
  t.true(session.detached)
  t.deepEqual(seen, [])
  await t.throwsAsync(session.send('CSS.enable'), { message: 'Brand session closed' })
})

test('a single message over the per-message cap closes the session', async t => {
  const { page } = await startBrowser(t, ({ socket }) => {
    socket.send(
      event('CSS.styleSheetAdded', { header: { title: 'x'.repeat(MAX_MESSAGE_BYTES + 1) } })
    )
  })
  let exceeded = 0
  const session = await openSession(page, { budget: Infinity, onExceeded: () => exceeded++ })
  await t.throwsAsync(session.send('CSS.enable'), { message: 'Brand session closed' })
  t.is(exceeded, 1)
  t.true(session.detached)
})

test('a socket the browser closes fails pending commands with EBRWSRCONTEXTCONNRESET, not as a flood', async t => {
  const { page } = await startBrowser(t, ({ socket }) => socket.close())
  let exceeded = 0
  const session = await openSession(page, { budget: Infinity, onExceeded: () => exceeded++ })
  const error = await t.throwsAsync(session.send('CSS.enable'))
  t.is(error.code, 'EBRWSRCONTEXTCONNRESET')
  t.is(exceeded, 0)
  t.true(session.detached)
})

test('a browser that disconnects fails pending commands at once and leaves no listener behind', async t => {
  const { page, browser } = await startBrowser(t, () => {})
  const session = await openSession(page, { budget: Infinity, onExceeded: () => t.fail() })
  t.is(browser.listenerCount('disconnected'), 1)
  const pending = session.send('CSS.enable')
  browser.emit('disconnected')
  const error = await t.throwsAsync(pending)
  t.is(error.code, 'EBRWSRCONTEXTCONNRESET')
  t.is(browser.listenerCount('disconnected'), 0)
})

test('a protocol error rejects only its command', async t => {
  const { page } = await startBrowser(t, ({ socket, id }) => {
    socket.send(JSON.stringify({ id, error: { message: 'Could not find node with given id' } }))
  })
  const session = await openSession(page, { budget: 1024, onExceeded: () => t.fail() })
  await t.throwsAsync(session.send('CSS.forcePseudoState'), {
    message: 'Protocol error (CSS.forcePseudoState): Could not find node with given id'
  })
  t.false(session.detached)
  await session.detach()
})

test('a target that cannot be attached closes the connection it opened', async t => {
  const { page, connections } = await startBrowser(t, () => {}, { failAttach: true })
  await t.throwsAsync(openSession(page, { budget: 1024, onExceeded: () => {} }), {
    message: 'Protocol error (Target.attachToTarget): No target with given id found'
  })
  await new Promise(resolve => setTimeout(resolve, 100))
  t.is(connections.length, 1)
  t.not(connections[0].readyState, connections[0].OPEN)
})

test('frames from the browser itself never reach the session listeners', async t => {
  const { page } = await startBrowser(t, ({ socket, id }) => {
    socket.send(JSON.stringify({ method: 'DOM.attributeModified', params: { name: 'browser' } }))
    socket.send(
      JSON.stringify({
        method: 'DOM.attributeModified',
        params: { name: 'other' },
        sessionId: 'other'
      })
    )
    socket.send(event('DOM.attributeModified', { name: 'own' }))
    socket.send(JSON.stringify({ id, result: {} }))
  })
  const session = await openSession(page, { budget: 4096, onExceeded: () => t.fail() })
  const seen = []
  session.on('DOM.attributeModified', params => seen.push(params.name))
  await session.send('DOM.enable')
  t.deepEqual(seen, ['own'])
  await session.detach()
})

test('the target going away closes the session and rejects what is pending', async t => {
  const { page } = await startBrowser(t, ({ socket }) => {
    socket.send(
      JSON.stringify({ method: 'Target.detachedFromTarget', params: { sessionId: 'other' } })
    )
    socket.send(
      JSON.stringify({ method: 'Target.detachedFromTarget', params: { sessionId: SESSION_ID } })
    )
  })
  let exceeded = 0
  const session = await openSession(page, { budget: 4096, onExceeded: () => exceeded++ })
  const error = await t.throwsAsync(session.send('DOM.getDocument'))
  t.is(error.code, 'EBRWSRCONTEXTCONNRESET')
  t.is(exceeded, 0)
  t.true(session.detached)
})

test('a frame that is not JSON closes the session instead of throwing out of the socket', async t => {
  const { page } = await startBrowser(t, ({ socket }) => socket.send('{"id":'))
  let exceeded = 0
  const session = await openSession(page, { budget: 4096, onExceeded: () => exceeded++ })
  await t.throwsAsync(session.send('DOM.enable'), { message: 'Brand session closed' })
  t.is(exceeded, 1)
  t.true(session.detached)
})

test('a listener that throws closes the session instead of throwing out of the socket', async t => {
  const { page } = await startBrowser(t, ({ socket }) =>
    socket.send(event('DOM.attributeModified', { name: 'id' }))
  )
  let exceeded = 0
  const session = await openSession(page, { budget: 4096, onExceeded: () => exceeded++ })
  session.on('DOM.attributeModified', () => {
    throw new Error('listener failed')
  })
  await t.throwsAsync(session.send('DOM.enable'), { message: 'Brand session closed' })
  t.is(exceeded, 1)
  t.true(session.detached)
})

test('removing a listener leaves the other listeners of the event in place', async t => {
  const { page } = await startBrowser(t, ({ socket, id }) => {
    socket.send(event('DOM.attributeModified', { name: 'id' }))
    socket.send(JSON.stringify({ id, result: {} }))
  })
  const session = await openSession(page, { budget: 4096, onExceeded: () => t.fail() })
  const seen = []
  const removed = () => seen.push('removed')
  session.on('DOM.attributeModified', removed)
  session.on('DOM.attributeModified', () => seen.push('kept'))
  session.off('DOM.attributeModified', removed)
  await session.send('DOM.enable')
  t.deepEqual(seen, ['kept'])
  await session.detach()
})

test('only the detach of its own target closes the session', async t => {
  const { page } = await startBrowser(t, ({ socket, id }) => {
    socket.send(
      JSON.stringify({ method: 'Target.detachedFromTarget', params: { sessionId: 'other' } })
    )
    socket.send(event('Target.targetInfoChanged', { sessionId: SESSION_ID }))
    socket.send(JSON.stringify({ id, result: { ok: true } }))
  })
  const session = await openSession(page, { budget: 4096, onExceeded: () => t.fail() })
  const seen = []
  session.on('Target.targetInfoChanged', params => seen.push(params.sessionId))
  t.deepEqual(await session.send('DOM.enable'), { ok: true })
  t.deepEqual(seen, [SESSION_ID])
  t.false(session.detached)
  await session.detach()
})
