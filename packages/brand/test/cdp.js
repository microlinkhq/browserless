'use strict'

const { default: test } = require('ava')

const {
  diffStates,
  enableDomains,
  readStylesheets,
  withinBudget,
  MAX_STYLESHEETS,
  MAX_STYLESHEET_BYTES
} = require('../src/cdp')

test('a forced state keeps only the properties that change', t => {
  const base = [{ background: '#FFFFFF', color: '#111111' }]
  t.deepEqual(diffStates(base, { hover: [{ background: '#EEEEEE', color: '#111111' }] }), {
    0: { hover: { background: '#EEEEEE' } }
  })
})

test('a hover to transparent is reported as null', t => {
  const base = [{ background: '#FFFFFF' }]
  t.deepEqual(diffStates(base, { hover: [{ background: null }] }), {
    0: { hover: { background: null } }
  })
})

test('a candidate with no change has no state', t => {
  t.deepEqual(diffStates([{ color: '#111111' }], { hover: [{ color: '#111111' }] }), {})
})

const { readStates } = require('../src/cdp')

const fakeSession = ({ failForce, failRelease } = {}) => ({
  send: async (method, params) => {
    if (method === 'DOM.pushNodesByBackendIdsToFrontend') return { nodeIds: params.backendNodeIds }
    if (method === 'CSS.forcePseudoState') {
      const releasing = params.forcedPseudoClasses.length === 0
      if (releasing && failRelease) {
        throw new Error('Protocol error (CSS.forcePseudoState): Could not find node with given id')
      }
      if (!releasing && failForce) throw new Error('forced failed')
    }
    return {}
  }
})

test('a failing release never hides the states that were read', async t => {
  const states = await readStates(fakeSession({ failRelease: true }), {
    backendNodeIds: [1],
    readCandidates: (() => {
      let call = 0
      return async () => [call++ === 0 ? { background: '#FFFFFF' } : { background: '#EEEEEE' }]
    })()
  })
  t.deepEqual(states, { 0: { hover: { background: '#EEEEEE' }, focus: { background: '#EEEEEE' } } })
})

test('a state that cannot be forced on any candidate yields no states', async t => {
  const states = await readStates(fakeSession({ failForce: true, failRelease: true }), {
    backendNodeIds: [1],
    readCandidates: (() => {
      let call = 0
      return async () => [call++ === 0 ? { background: '#FFFFFF' } : { background: '#EEEEEE' }]
    })()
  })
  t.deepEqual(states, {})
})

test('the stylesheet budget is applied from header lengths, before any text is fetched', t => {
  const header = (id, length) => ({ styleSheetId: id, length })
  const oversized = withinBudget([
    header('a', MAX_STYLESHEET_BYTES + 1),
    header('b', 10),
    header('c', MAX_STYLESHEET_BYTES - 20),
    header('d', 10),
    header('e', 1)
  ])
  t.deepEqual(
    oversized.map(({ styleSheetId }) => styleSheetId),
    ['e', 'b', 'd']
  )
  const many = Array.from({ length: MAX_STYLESHEETS + 50 }, (_, index) => header(String(index), 1))
  t.is(withinBudget(many).length, MAX_STYLESHEETS)
})

test('only regular stylesheets of the main frame are read', async t => {
  const listeners = {}
  const session = {
    on: (event, listener) => (listeners[event] = listener),
    off: event => delete listeners[event],
    send: async method => {
      if (method === 'CSS.enable') {
        for (const header of [
          { styleSheetId: 'page', origin: 'regular', frameId: 'main' },
          { styleSheetId: 'extension', origin: 'injected', frameId: 'main' },
          { styleSheetId: 'inspector', origin: 'inspector', frameId: 'main' },
          { styleSheetId: 'iframe', origin: 'regular', frameId: 'child' }
        ]) {
          listeners['CSS.styleSheetAdded']({ header })
        }
      }
      return {}
    }
  }
  const headers = await enableDomains(session, 'main')
  t.deepEqual(
    headers.map(({ styleSheetId }) => styleSheetId),
    ['page']
  )
  t.deepEqual(Object.keys(listeners), [])
})

const recordingSession = ({ missing = [] } = {}) => {
  const sent = []
  return {
    sent,
    send: async (method, params) => {
      sent.push({ method, params })
      if (method === 'DOM.pushNodesByBackendIdsToFrontend') {
        return { nodeIds: params.backendNodeIds }
      }
      if (method === 'CSS.forcePseudoState' && missing.includes(params.nodeId)) {
        throw new Error('Protocol error (CSS.forcePseudoState): Could not find node with given id')
      }
      return {}
    }
  }
}

const forced = sent =>
  sent.filter(
    ({ method, params }) => method === 'CSS.forcePseudoState' && params.forcedPseudoClasses.length
  )

test('a stopped extraction forces no further state', async t => {
  const session = recordingSession()
  let stopped = false
  await t.throwsAsync(
    readStates(session, {
      backendNodeIds: [1],
      readCandidates: async () => {
        stopped = true
        return [{}]
      },
      isStopped: () => stopped
    })
  )
  t.is(forced(session.sent).length, 0)
})

test('a stopped extraction pushes no node', async t => {
  const session = recordingSession()
  await t.throwsAsync(
    readStates(session, {
      backendNodeIds: [1],
      readCandidates: async () => [],
      isStopped: () => true
    })
  )
  t.deepEqual(session.sent, [])
})

test('a candidate the page replaced is left out instead of failing every state', async t => {
  const session = recordingSession({ missing: [2] })
  let call = 0
  const states = await readStates(session, {
    backendNodeIds: [1, 2, 0],
    readCandidates: async () =>
      call++ === 0
        ? [{ background: '#FFFFFF' }, { background: '#FFFFFF' }, { background: '#FFFFFF' }]
        : [{ background: '#EEEEEE' }, { background: '#EEEEEE' }, { background: '#EEEEEE' }]
  })
  t.deepEqual(Object.keys(states), ['0'])
  t.false(session.sent.some(({ params }) => params?.nodeId === 0))
})

test('forced states are released when reading them throws', async t => {
  const session = recordingSession()
  let call = 0
  await t.throwsAsync(
    readStates(session, {
      backendNodeIds: [1],
      readCandidates: async () => {
        if (call++ > 0) throw new Error('read failed')
        return [{}]
      }
    }),
    { message: 'read failed' }
  )
  const releases = session.sent.filter(
    ({ method, params }) => method === 'CSS.forcePseudoState' && !params.forcedPseudoClasses.length
  )
  t.is(releases.length, 1)
})

const never = () => new Promise(() => {})
const answerWithin = (promise, milliseconds) =>
  Promise.race([
    promise,
    new Promise(resolve => setTimeout(resolve, milliseconds, 'still reading'))
  ])

test('a state read that runs out of time answers the states read before it', async t => {
  const session = recordingSession()
  const reads = [[{ background: '#FFFFFF' }], [{ background: '#EEEEEE' }]]
  let ranOut = 0
  const states = await answerWithin(
    readStates(session, {
      backendNodeIds: [1],
      readCandidates: () => (reads.length ? Promise.resolve(reads.shift()) : never()),
      deadline: Date.now() + 200,
      onRanOut: () => ranOut++
    }),
    2000
  )
  t.deepEqual(states, { 0: { hover: { background: '#EEEEEE' } } })
  t.is(ranOut, 1)
  const releases = session.sent.filter(
    ({ method, params }) => method === 'CSS.forcePseudoState' && !params.forcedPseudoClasses.length
  )
  t.is(forced(session.sent).length, 2)
  t.is(releases.length, 2)
})

test('a state read that runs out of time before the base is read answers no state', async t => {
  let ranOut = 0
  const states = await answerWithin(
    readStates(recordingSession(), {
      backendNodeIds: [1],
      readCandidates: never,
      deadline: Date.now() + 100,
      onRanOut: () => ranOut++
    }),
    2000
  )
  t.deepEqual(states, {})
  t.is(ranOut, 1)
})

test('a state read that ends in time never reports running out', async t => {
  let ranOut = 0
  const reads = [
    [{ background: '#FFFFFF' }],
    [{ background: '#EEEEEE' }],
    [{ background: '#FFFFFF' }]
  ]
  const states = await readStates(recordingSession(), {
    backendNodeIds: [1],
    readCandidates: async () => reads.shift(),
    deadline: Date.now() + 2000,
    onRanOut: () => ranOut++
  })
  t.deepEqual(states, { 0: { hover: { background: '#EEEEEE' } } })
  t.is(ranOut, 0)
})

test('an answer that arrives after the time left is not read', async t => {
  let ranOut = 0
  const states = await readStates(recordingSession(), {
    backendNodeIds: [1],
    readCandidates: async () => {
      const busyUntil = Date.now() + 150
      while (Date.now() < busyUntil);
      return [{ background: '#FFFFFF' }]
    },
    deadline: Date.now() + 100,
    onRanOut: () => ranOut++
  })
  t.deepEqual(states, {})
  t.is(ranOut, 1)
})

test('a state is reported as read only once it has settled in time', async t => {
  const reads = [
    [{ background: '#FFFFFF' }],
    [{ background: '#EEEEEE' }],
    [{ background: '#DDDDDD' }]
  ]
  const read = []
  const states = await answerWithin(
    readStates(recordingSession(), {
      backendNodeIds: [1],
      readCandidates: async () => reads.shift(),
      onSettled: state => (state === 'focus' ? never() : Promise.resolve(`${state} fills`)),
      onRead: (state, settled) => read.push([state, settled]),
      deadline: Date.now() + 200
    }),
    2000
  )
  t.deepEqual(states, { 0: { hover: { background: '#EEEEEE' } } })
  t.deepEqual(read, [['hover', 'hover fills']])
})

test('a release that never answers ends with the time left to read', async t => {
  const session = recordingSession()
  const send = session.send
  session.send = (method, params) =>
    method === 'CSS.forcePseudoState' && !params.forcedPseudoClasses.length
      ? never()
      : send(method, params)
  let ranOut = 0
  const states = await answerWithin(
    readStates(session, {
      backendNodeIds: [1],
      readCandidates: async () => [{ background: '#FFFFFF' }],
      deadline: Date.now() + 100,
      onRanOut: () => ranOut++
    }),
    2000
  )
  t.deepEqual(states, {})
  t.is(ranOut, 1)
})

test.serial('time that already ran out is waited for without a timer warning', async t => {
  const warnings = []
  const onWarning = warning => warnings.push(warning.name)
  process.on('warning', onWarning)
  t.teardown(() => process.off('warning', onWarning))
  await readStates(recordingSession(), {
    backendNodeIds: [1],
    readCandidates: never,
    deadline: Date.now() - 50
  })
  await new Promise(resolve => setImmediate(resolve))
  t.deepEqual(warnings, [])
})

test('a read that fails is reported even when releasing its state runs out of time', async t => {
  const session = recordingSession()
  const send = session.send
  session.send = (method, params) =>
    method === 'CSS.forcePseudoState' && !params.forcedPseudoClasses.length
      ? never()
      : send(method, params)
  const reads = [[{ background: '#FFFFFF' }]]
  let ranOut = 0
  const reading = readStates(session, {
    backendNodeIds: [1],
    readCandidates: async () => {
      if (reads.length) return reads.shift()
      throw new Error('gone')
    },
    deadline: Date.now() + 100,
    onRanOut: () => ranOut++
  })
  await t.throwsAsync(answerWithin(reading, 2000), { message: 'gone' })
  t.is(ranOut, 0)
})

test('a release that fails after the read ran out of time is reported', async t => {
  let ranOut = 0
  const reads = [[{ background: '#FFFFFF' }]]
  const reading = readStates(recordingSession(), {
    backendNodeIds: [1],
    readCandidates: () => (reads.length ? Promise.resolve(reads.shift()) : never()),
    finishTransitions: async () => {
      throw new Error('replaced')
    },
    deadline: Date.now() + 100,
    releaseDeadline: Date.now() + 1000,
    onRanOut: () => ranOut++
  })
  await t.throwsAsync(answerWithin(reading, 2000), { message: 'replaced' })
  t.is(ranOut, 0)
})

test('a read error is kept over the error of releasing its state', async t => {
  const reads = [[{ background: '#FFFFFF' }]]
  await t.throwsAsync(
    readStates(recordingSession(), {
      backendNodeIds: [1],
      readCandidates: async () => {
        if (reads.length) return reads.shift()
        throw new Error('gone')
      },
      finishTransitions: async () => {
        throw new Error('replaced')
      }
    }),
    { message: 'gone' }
  )
})

test('a state left unfinished drops no candidate from the states read before it', async t => {
  const session = recordingSession()
  const send = session.send
  session.send = (method, params) =>
    params.forcedPseudoClasses?.includes('focus')
      ? Promise.reject(new Error('No node with given id'))
      : send(method, params)
  const reads = [[{ background: '#FFFFFF' }], [{ background: '#EEEEEE' }]]
  const states = await answerWithin(
    readStates(session, {
      backendNodeIds: [1],
      readCandidates: () => (reads.length ? Promise.resolve(reads.shift()) : never()),
      deadline: Date.now() + 100
    }),
    2000
  )
  t.deepEqual(states, { 0: { hover: { background: '#EEEEEE' } } })
})

const activeTimers = () =>
  process.getActiveResourcesInfo().filter(resource => resource === 'Timeout').length

test.serial('no timer is left running once the states are read or the read fails', async t => {
  const before = activeTimers()
  await readStates(recordingSession(), {
    backendNodeIds: [1],
    readCandidates: async () => [{ background: '#FFFFFF' }],
    deadline: Date.now() + 60000
  })
  t.is(activeTimers(), before)
  await t.throwsAsync(
    readStates(recordingSession(), {
      backendNodeIds: [1],
      readCandidates: async () => {
        throw new Error('gone')
      },
      deadline: Date.now() + 60000
    }),
    { message: 'gone' }
  )
  t.is(activeTimers(), before)
})

test('a stylesheet whose text outgrows its reported length is cut to the budget', async t => {
  const session = { send: async () => ({ text: 'a'.repeat(MAX_STYLESHEET_BYTES + 100) }) }
  const sheets = await readStylesheets(session, [{ styleSheetId: 'a', length: 10, sourceURL: '' }])
  t.is(sheets[0].text.length, MAX_STYLESHEET_BYTES)
})

const sheetHeaders = [
  { styleSheetId: 'a', length: 1, sourceURL: 'a', ownerNode: 1 },
  { styleSheetId: 'b', length: 1, sourceURL: 'b' }
]

test('owner media that is never answered keeps no stylesheet, and says the read ran out', async t => {
  const session = {
    send: async method =>
      method === 'DOM.describeNode' ? new Promise(() => {}) : { text: 'body {}' }
  }
  let ranOut = 0
  const sheets = await readStylesheets(session, sheetHeaders, {
    deadline: Date.now() + 50,
    onRanOut: () => ranOut++
  })
  t.deepEqual(sheets, [])
  t.is(ranOut, 1)
})

test('a stylesheet Chrome refuses to give is left out without saying the read ran out', async t => {
  const session = {
    send: async (method, params) => {
      if (method === 'DOM.describeNode') return { node: {} }
      if (params.styleSheetId === 'a') throw new Error('No style sheet with given id found')
      return { text: params.styleSheetId }
    }
  }
  let ranOut = 0
  const sheets = await readStylesheets(session, sheetHeaders, {
    deadline: Date.now() + 60000,
    onRanOut: () => ranOut++
  })
  t.deepEqual(
    sheets.map(({ text }) => text),
    ['b']
  )
  t.is(ranOut, 0)
})

test('a failure to read the owner media is not taken for running out of time', async t => {
  const session = {
    send: () => {
      throw new Error('gone')
    }
  }
  await t.throwsAsync(readStylesheets(session, sheetHeaders), { message: 'gone' })
})

test('a stylesheet is read with the media its owner element sets, and an ownerless one is marked imported', async t => {
  const owners = {
    1: ['rel', 'stylesheet', 'href', 'media.css', 'media', 'print'],
    2: ['data-media', 'print'],
    3: ['title', 'media']
  }
  const session = {
    send: async (method, params) => {
      if (method === 'CSS.getStyleSheetText') return { text: params.styleSheetId }
      t.is(params.depth, 0)
      if (params.backendNodeId === 4) throw new Error('No node with given id found')
      return { node: { attributes: owners[params.backendNodeId] } }
    }
  }
  const header = (styleSheetId, extra) => ({
    styleSheetId,
    length: 1,
    sourceURL: styleSheetId,
    ...extra
  })
  const sheets = await readStylesheets(session, [
    header('a', { ownerNode: 1 }),
    header('b', { ownerNode: 2 }),
    header('c', { ownerNode: 3 }),
    header('d', { ownerNode: 4 }),
    header('e', {}),
    header('f', { isConstructed: true })
  ])
  t.deepEqual(
    sheets.map(({ text, media, imported }) => [text, media, imported]),
    [
      ['b', '', false],
      ['c', '', false],
      ['d', '', false],
      ['e', '', true],
      ['f', '', false],
      ['a', 'print', false]
    ]
  )
})

test('the stylesheets kept under the budget do not depend on the order Chrome reports them in', t => {
  const headers = Array.from({ length: 12 }, (_, index) => ({
    styleSheetId: `sheet-${index}`,
    sourceURL: `https://example.com/${index % 4}.css`,
    startLine: index,
    startColumn: 0,
    length: 400 * 1024 + index
  }))
  const kept = order => withinBudget(order).map(({ styleSheetId }) => styleSheetId)
  const expected = kept(headers)
  t.true(expected.length < headers.length)
  for (let shuffle = 1; shuffle < 12; shuffle++) {
    const reordered = headers.map(
      (header, index) => headers[(index * 5 + shuffle) % headers.length]
    )
    t.deepEqual(kept(reordered), expected)
  }
})

test('a print-only stylesheet is read only with the budget the screen stylesheets leave', t => {
  const header = (styleSheetId, startLine, extra) => ({
    styleSheetId,
    sourceURL: 'https://example.com/site.css',
    startLine,
    startColumn: 0,
    length: MAX_STYLESHEET_BYTES * 0.6,
    ...extra
  })
  const kept = withinBudget([
    header('printed', 0, { media: 'print' }),
    header('screen', 1, { media: 'screen' }),
    header('unset', 2)
  ])
  t.deepEqual(
    kept.map(({ styleSheetId }) => styleSheetId),
    ['screen']
  )
})

test('a stylesheet past the ones whose owner media is read is never read as a screen sheet', async t => {
  const session = {
    send: async (method, params) =>
      method === 'CSS.getStyleSheetText'
        ? { text: params.styleSheetId }
        : { node: { attributes: ['media', 'print'] } }
  }
  const headers = Array.from({ length: 2 * MAX_STYLESHEETS + 1 }, (_, index) => ({
    styleSheetId: `sheet-${index}`,
    sourceURL: 'https://example.com/site.css',
    startLine: index,
    startColumn: 0,
    length: 1,
    ownerNode: index + 1
  }))
  const sheets = await readStylesheets(session, headers)
  t.is(sheets.length, MAX_STYLESHEETS)
  t.true(sheets.every(({ media }) => media === 'print'))
})
