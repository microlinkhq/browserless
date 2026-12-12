'use strict'

const { default: test } = require('ava')

const { createDemux, ROUTED_PREFIX } = require('../src/session/demux')

const SESSION_ID = '1BC533BD2CF6B55159A090B811223814'

const frame = text => Buffer.from(`${text}\0`)
const routed = (sessionId, inner) =>
  JSON.stringify({
    method: 'Target.receivedMessageFromTarget',
    params: { sessionId, message: JSON.stringify(inner) }
  })

const chunked = (buffer, size) => {
  const chunks = []
  for (let offset = 0; offset < buffer.length; offset += size) {
    chunks.push(buffer.subarray(offset, offset + size))
  }
  return chunks
}

const setup = ({ budget = Infinity } = {}) => {
  const forwarded = []
  const delivered = []
  let received = 0
  let failed = 0
  let exceeded = 0
  const demux = createDemux(slice => forwarded.push(Buffer.from(slice)))
  demux.route(SESSION_ID, {
    count: bytes => {
      if (exceeded) return false
      received += bytes
      if (received <= budget) return true
      exceeded++
      return false
    },
    deliver: raw => delivered.push(JSON.parse(JSON.parse(raw).params.message)),
    fail: () => failed++
  })
  return {
    demux,
    delivered,
    forwarded: () => Buffer.concat(forwarded).toString(),
    stats: () => ({ received, failed, exceeded })
  }
}

const STREAM = [
  frame('{"id":1,"result":{}}'),
  frame(routed(SESSION_ID, { id: 7, result: { ok: true } })),
  frame('{"method":"CSS.styleSheetAdded","params":{},"sessionId":"PUPPETEER"}'),
  frame(routed('ANOTHER', { method: 'DOM.documentUpdated', params: {} })),
  frame(routed(SESSION_ID, { method: 'DOM.attributeModified', params: { name: 'id' } })),
  frame('{}')
]
const PASSED = [STREAM[0], STREAM[2], STREAM[3], STREAM[5]].map(String).join('')

for (const size of [1, 2, 7, 64, 66, 67, 68, 133, 4096]) {
  test(`every byte not routed to the session reaches puppeteer unchanged in ${size}-byte chunks`, t => {
    const { demux, delivered, forwarded } = setup()
    for (const chunk of chunked(Buffer.concat(STREAM), size)) demux.write(chunk)
    t.is(forwarded(), PASSED)
    t.deepEqual(delivered, [
      { id: 7, result: { ok: true } },
      { method: 'DOM.attributeModified', params: { name: 'id' } }
    ])
  })
}

test('a message shorter than the routed prefix passes through', t => {
  const { demux, forwarded } = setup()
  demux.write(frame('{"method":"Target.rec'))
  t.is(forwarded(), '{"method":"Target.rec\0')
})

test('a routed envelope whose session id never closes within the bound passes through', t => {
  const { demux, delivered, forwarded } = setup()
  const unterminated = `${ROUTED_PREFIX}${'A'.repeat(200)}`
  demux.write(frame(unterminated))
  t.is(forwarded(), `${unterminated}\0`)
  t.deepEqual(delivered, [])
})

test('a message for an unrouted session is no longer diverted once the route is removed', t => {
  const { demux, delivered, forwarded } = setup()
  demux.unroute(SESSION_ID)
  const message = routed(SESSION_ID, { id: 1, result: {} })
  demux.write(frame(message))
  t.is(forwarded(), `${message}\0`)
  t.deepEqual(delivered, [])
})

test('a routed message crossing the budget is cut while it streams and never delivered', t => {
  const { demux, delivered, forwarded, stats } = setup({ budget: 4096 })
  const huge = frame(
    routed(SESSION_ID, {
      method: 'CSS.styleSheetAdded',
      params: { title: 'x'.repeat(1024 * 1024) }
    })
  )
  const chunks = chunked(huge, 1024)
  for (const chunk of chunks) demux.write(chunk)
  demux.write(frame('{"id":2,"result":{}}'))
  t.deepEqual(delivered, [])
  t.is(stats().exceeded, 1)
  t.true(stats().received <= 4096 + 1024)
  t.is(forwarded(), '{"id":2,"result":{}}\0')
})

test('later messages for a session over its budget are dropped, not handed to puppeteer', t => {
  const { demux, delivered, forwarded } = setup({ budget: 10 })
  demux.write(frame(routed(SESSION_ID, { id: 1, result: {} })))
  demux.write(frame(routed(SESSION_ID, { id: 2, result: {} })))
  t.deepEqual(delivered, [])
  t.is(forwarded(), '')
})

test('a routed message that is not valid protocol JSON fails the route without throwing', t => {
  const { demux, delivered, stats, forwarded } = setup()
  demux.write(frame(`${ROUTED_PREFIX}${SESSION_ID}","message":"{not json`))
  demux.write(frame('{"id":3,"result":{}}'))
  t.deepEqual(delivered, [])
  t.is(stats().failed, 1)
  t.is(forwarded(), '{"id":3,"result":{}}\0')
})

test('a large message for puppeteer streams through without waiting for its end', t => {
  const { demux, forwarded } = setup()
  const screenshot = `{"id":9,"result":{"data":"${'A'.repeat(1024 * 1024)}"}}`
  const chunks = chunked(Buffer.from(screenshot), 65536)
  demux.write(chunks[0])
  demux.write(chunks[1])
  t.is(forwarded().length, 2 * 65536)
  for (const chunk of chunks.slice(2)) demux.write(chunk)
  demux.write(Buffer.from([0]))
  t.is(forwarded(), `${screenshot}\0`)
})

test('a routed head whose session id runs past the head budget is forwarded before it completes', t => {
  const { demux, forwarded } = setup()
  demux.write(Buffer.concat([ROUTED_PREFIX, Buffer.from('x'.repeat(70))]))
  t.true(forwarded().length > 0)
})

test('events other than data still reach the stream listeners once demuxed', t => {
  const { EventEmitter } = require('node:events')
  const { demuxPipe } = require('../src/session/demux')
  const stream = new EventEmitter()
  demuxPipe(stream)
  let ended = false
  stream.on('end', () => {
    ended = true
  })
  stream.emit('end')
  t.true(ended)
})
