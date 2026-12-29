'use strict'

const { isPrintOnlyMedia } = require('./derive/stylesheets')

const MAX_STYLESHEETS = 300
const MAX_STYLESHEET_BYTES = 2 * 1024 * 1024

const BASE_STATE = 'base'

const FORCED_STATES = {
  hover: ['hover'],
  focus: ['focus', 'focus-visible']
}

const enableDomains = async (session, frameId) => {
  const headers = []
  const onStylesheet = ({ header }) => {
    if (header.origin === 'regular' && header.frameId === frameId) headers.push(header)
  }
  session.on('CSS.styleSheetAdded', onStylesheet)
  try {
    await session.send('DOM.enable')
    await session.send('CSS.enable')
  } finally {
    session.off('CSS.styleSheetAdded', onStylesheet)
  }
  await session.send('DOM.getDocument', { depth: 0 })
  return headers
}

const SHEET_ORDER = [
  'sourceURL',
  'startLine',
  'startColumn',
  'length',
  'endLine',
  'endColumn',
  'title'
]

const compareSheets = (a, b) => {
  for (const key of SHEET_ORDER) {
    const left = a[key] ?? ''
    const right = b[key] ?? ''
    if (left < right) return -1
    if (left > right) return 1
  }
  return 0
}

const budgeted = ordered => {
  const kept = []
  let remaining = MAX_STYLESHEET_BYTES
  for (const header of ordered.slice(0, MAX_STYLESHEETS)) {
    const length = header.length ?? 0
    if (length > remaining) continue
    kept.push(header)
    remaining -= length
  }
  return kept
}

const isPrintOnlySheet = ({ media = '' }) => isPrintOnlyMedia(media)

const withinBudget = headers => {
  const sorted = [...headers].sort(compareSheets)
  const printOnly = sorted.filter(isPrintOnlySheet)
  return budgeted([...sorted.filter(header => !isPrintOnlySheet(header)), ...printOnly])
}

const attributeOf = (attributes, name) => {
  for (let index = 0; index < attributes.length; index += 2) {
    if (attributes[index] === name) return attributes[index + 1]
  }
  return ''
}

const ownerMediaOf = (session, backendNodeId) =>
  backendNodeId
    ? session
      .send('DOM.describeNode', { backendNodeId, depth: 0 })
      .then(({ node }) => attributeOf(node.attributes ?? [], 'media'))
      .catch(() => '')
    : ''

const MAX_DESCRIBED_SHEETS = 2 * MAX_STYLESHEETS

const withOwnerMedia = async (session, headers) => {
  const described = [...headers].sort(compareSheets).slice(0, MAX_DESCRIBED_SHEETS)
  const media = await Promise.all(
    described.map(({ ownerNode }) => ownerMediaOf(session, ownerNode))
  )
  return described.map((header, index) => ({ ...header, media: media[index] }))
}

const readStylesheets = async (session, headers) => {
  const kept = withinBudget(await withOwnerMedia(session, headers))
  const sheets = await Promise.all(
    kept.map(({ styleSheetId, sourceURL, ownerNode, isConstructed, media }) =>
      session
        .send('CSS.getStyleSheetText', { styleSheetId })
        .then(({ text }) => ({
          text: text.slice(0, MAX_STYLESHEET_BYTES),
          url: sourceURL,
          media,
          imported: !ownerNode && !isConstructed
        }))
        .catch(() => null)
    )
  )
  return sheets.filter(Boolean)
}

const toNodeIds = async (session, backendNodeIds) => {
  const { nodeIds } = await session.send('DOM.pushNodesByBackendIdsToFrontend', { backendNodeIds })
  return nodeIds
}

const forceOn = async (session, nodeIds, forcedPseudoClasses) => {
  const results = await Promise.allSettled(
    nodeIds.map(nodeId =>
      nodeId
        ? session.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses })
        : Promise.reject(nodeId)
    )
  )
  return results.flatMap(({ status }, candidate) => (status === 'rejected' ? [candidate] : []))
}

const forceOff = (session, nodeIds) =>
  Promise.allSettled(
    nodeIds
      .filter(Boolean)
      .map(nodeId => session.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] }))
  )

const changedProperties = (base, forced) =>
  Object.fromEntries(Object.entries(forced).filter(([name, value]) => value !== base[name]))

const diffStates = (base, forcedByState, unreadable = new Set()) => {
  const states = {}
  for (const [state, forced] of Object.entries(forcedByState)) {
    forced.forEach((values, candidate) => {
      if (unreadable.has(candidate)) return
      const changed = changedProperties(base[candidate] ?? {}, values)
      if (Object.keys(changed).length) (states[candidate] ??= {})[state] = changed
    })
  }
  return states
}

const RAN_OUT = Symbol('brand states ran out of time')

const createRunOut = deadline => {
  let timer
  const ranOut = new Promise((resolve, reject) => {
    if (deadline !== Infinity) {
      timer = setTimeout(reject, Math.max(0, deadline - Date.now()), RAN_OUT)
    }
  })
  return {
    within: async promise => {
      const value = await Promise.race([promise, ranOut])
      if (Date.now() >= deadline) throw RAN_OUT
      return value
    },
    stop: () => clearTimeout(timer)
  }
}

const readStates = async (
  session,
  {
    backendNodeIds,
    readCandidates,
    recordTransitions = async () => {},
    finishTransitions = async () => {},
    onSettled = async () => {},
    onRead = () => {},
    isStopped = () => false,
    deadline = Infinity,
    releaseDeadline = deadline,
    onRanOut = () => {}
  }
) => {
  if (!backendNodeIds.length) return {}
  if (isStopped()) throw new Error('Brand extraction stopped')
  const reading = createRunOut(deadline)
  const releasing = createRunOut(releaseDeadline)
  const { within } = reading
  let base
  const forcedByState = {}
  const unreadable = new Set()
  const release = async nodeIds => {
    await forceOff(session, nodeIds)
    await finishTransitions()
  }
  try {
    const nodeIds = await within(toNodeIds(session, backendNodeIds))
    base = await within(readCandidates())
    await within(onSettled(BASE_STATE))
    for (const [state, pseudoClasses] of Object.entries(FORCED_STATES)) {
      if (isStopped()) throw new Error('Brand extraction stopped')
      await within(recordTransitions())
      try {
        const rejected = await within(forceOn(session, nodeIds, pseudoClasses))
        const forced = await within(readCandidates())
        await within(finishTransitions())
        const settled = await within(onSettled(state))
        for (const candidate of rejected) unreadable.add(candidate)
        forcedByState[state] = forced
        onRead(state, settled)
      } catch (error) {
        await releasing.within(release(nodeIds)).catch(releaseError => {
          if (error === RAN_OUT) throw releaseError
        })
        throw error
      }
      await releasing.within(release(nodeIds))
    }
  } catch (error) {
    if (error !== RAN_OUT) throw error
    onRanOut()
  } finally {
    reading.stop()
    releasing.stop()
  }
  return diffStates(base, forcedByState, unreadable)
}

module.exports = {
  enableDomains,
  readStylesheets,
  readStates,
  diffStates,
  withinBudget,
  BASE_STATE,
  FORCED_STATES,
  MAX_STYLESHEETS,
  MAX_STYLESHEET_BYTES
}
