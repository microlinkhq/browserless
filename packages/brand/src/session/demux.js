'use strict'

const TERMINATOR = 0
const QUOTE = 0x22
const ROUTED_PREFIX = Buffer.from(
  '{"method":"Target.receivedMessageFromTarget","params":{"sessionId":"'
)
const MAX_SESSION_ID_BYTES = 64
const HEAD_BYTES = ROUTED_PREFIX.length + MAX_SESSION_ID_BYTES + 1

const MODE = { HEAD: 'head', PASS: 'pass', DIVERT: 'divert' }
const UNDECIDED = 'undecided'

const createDemux = forward => {
  const routes = new Map()
  let head = []
  let headLength = 0
  let mode = MODE.HEAD
  let route = null
  let body = []

  const classify = complete => {
    const start = Buffer.concat(head, Math.min(headLength, HEAD_BYTES))
    const compared = Math.min(start.length, ROUTED_PREFIX.length)
    if (start.compare(ROUTED_PREFIX, 0, compared, 0, compared) !== 0) return MODE.PASS
    const quote = start.indexOf(QUOTE, ROUTED_PREFIX.length)
    if (quote === -1) return complete || start.length >= HEAD_BYTES ? MODE.PASS : UNDECIDED
    return routes.get(start.toString('latin1', ROUTED_PREFIX.length, quote)) ?? MODE.PASS
  }

  const accept = piece => {
    if (!route) return
    if (route.count(piece.length)) body.push(piece)
    else {
      route = null
      body = []
    }
  }

  const finish = () => {
    if (route) {
      const message = Buffer.concat(body)
      try {
        route.deliver(message.subarray(0, message.length - 1))
      } catch {
        route.fail()
      }
    }
    mode = MODE.HEAD
    route = null
    body = []
  }

  const consume = (piece, complete) => {
    if (mode === MODE.PASS) {
      forward(piece)
      if (complete) mode = MODE.HEAD
      return
    }
    if (mode === MODE.DIVERT) {
      accept(piece)
      if (complete) finish()
      return
    }
    head.push(piece)
    headLength += piece.length
    const verdict = classify(complete)
    if (verdict === UNDECIDED) return
    const decided = head
    head = []
    headLength = 0
    if (verdict === MODE.PASS) {
      for (const chunk of decided) forward(chunk)
      mode = complete ? MODE.HEAD : MODE.PASS
      return
    }
    mode = MODE.DIVERT
    route = verdict
    for (const chunk of decided) accept(chunk)
    if (complete) finish()
  }

  const write = chunk => {
    let offset = 0
    while (offset < chunk.length) {
      const end = chunk.indexOf(TERMINATOR, offset)
      const stop = end === -1 ? chunk.length : end + 1
      consume(chunk.subarray(offset, stop), end !== -1)
      offset = stop
    }
  }

  return {
    write,
    route: (sessionId, handlers) => routes.set(sessionId, handlers),
    unroute: sessionId => routes.delete(sessionId),
    routed: () => routes.size
  }
}

const installed = new WeakMap()

const demuxPipe = stream => {
  if (installed.has(stream)) return installed.get(stream)
  const emit = stream.emit
  const demux = createDemux(slice => emit.call(stream, 'data', slice))
  stream.emit = function (event, ...args) {
    if (event !== 'data') return emit.call(this, event, ...args)
    demux.write(args[0])
    return true
  }
  installed.set(stream, demux)
  return demux
}

module.exports = { createDemux, demuxPipe, ROUTED_PREFIX }
