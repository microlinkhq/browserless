'use strict'

const { observe, execute, settle, pageChanged, readStableOutline } = require('./browser')
const { decide, decideWithLanguageModel, fieldText, writeRules, invalidRules } = require('./model')
const {
  applyRules,
  assertRules,
  fillFields,
  readingTextByDefault,
  isComplete,
  hasData
} = require('./rules')
const { BlockedError, StaleDecisionError } = require('./errors')
const { createProfiling, createExtractProfiling } = require('./profiling')
const DEFAULTS = require('./defaults')
const { setTimeout: sleep } = require('node:timers/promises')

const MINIMUM_LIMITS = { maxSteps: 1, maxDecisions: 1, waitMs: 0, timeout: 1 }
const SUCCESS = 'success'
const ERROR = 'error'
const MAX_UNCHANGED_ACTIONS = 3
const MAX_STALE_DECISIONS_PER_TARGET = 3
const BLOCKED_RECHECK_MS = 300
const VERIFICATION_WALL =
  /\b(captcha|verify you are human|verification required|verifica que eres humano)\b/i

const activePages = new WeakSet()
const ownExtractMethods = new WeakSet()

const isModel = model =>
  (typeof model === 'string' && model.trim() !== '') ||
  typeof model?.specificationVersion === 'string'

const withoutNullish = (options = {}) =>
  Object.fromEntries(Object.entries(options).filter(([, value]) => value != null))

const OPTION_SCOPES = {
  goal: { limits: ['maxSteps', 'maxDecisions', 'waitMs', 'timeout'], decisions: true },
  extract: { limits: ['timeout'], decisions: false }
}

const resolveLimits = (options, keys) =>
  Object.fromEntries(
    keys.map(key => {
      const value = options[key] ?? DEFAULTS.LIMITS[key]
      const minimum = MINIMUM_LIMITS[key]
      if (!Number.isSafeInteger(value) || value < minimum) {
        throw new TypeError(`${key} must be an integer of at least ${minimum}.`)
      }
      return [key, value]
    })
  )

const resolveModels = (options, withDecisions) => {
  const decisions = withDecisions ? options.decisions ?? DEFAULTS.DECISION_MODEL : false
  const models = {
    decisions: decisions === false ? undefined : decisions,
    text: options.text ?? DEFAULTS.TEXT_MODEL
  }
  for (const [key, model] of Object.entries(models)) {
    const required = key === 'text'
    if ((required || model !== undefined) && !isModel(model)) {
      throw new TypeError(`${key} must be a model id or an AI SDK model.`)
    }
  }
  return models
}

const resolveOptions = (options, scope) => {
  const { limits, decisions } = OPTION_SCOPES[scope]
  const reasoning = options.reasoning ?? DEFAULTS.REASONING
  const resolved = {
    ...resolveLimits(options, limits),
    models: resolveModels(options, decisions)
  }
  if (!DEFAULTS.REASONING_LEVELS.includes(reasoning)) {
    throw new TypeError(`reasoning must be one of: ${DEFAULTS.REASONING_LEVELS.join(', ')}.`)
  }
  return { ...resolved, reasoning }
}

const blockingSurface = state => {
  if (VERIFICATION_WALL.test(state.text)) {
    return ['captcha', 'A possible human-verification wall is visible; no bypass attempted.']
  }
  if (state.unsupported.includes('password')) {
    return ['login_wall', 'A visible password field requires manual login.']
  }
  if (state.unsupported.length) {
    return ['unsupported_surface', `Visible unsupported surface: ${state.unsupported.join(', ')}.`]
  }
}

const actionKey = action => `${action.kind}:${action.node ?? action.id}:${action.value ?? ''}`

const staleTargetKey = ({ operation, action }) => `${operation}:${action.node ?? action.id}`

const timed = async call => {
  const started = performance.now()
  const value = await call()
  return [value, Math.round(performance.now() - started)]
}

const asError = thrown =>
  thrown instanceof Error ? thrown : new Error(String(thrown), { cause: thrown })

const isPage = page => typeof page?.evaluate === 'function'

const isInstruction = text => typeof text === 'string' && text.trim() !== ''

const goal = async (page, goal, options = {}) => {
  if (!isPage(page) || !isInstruction(goal)) {
    throw new TypeError('goal requires a Puppeteer page and a nonempty goal.')
  }
  if (activePages.has(page)) throw new TypeError('A goal is already running on this page.')
  const { maxSteps, maxDecisions, waitMs, timeout, models, reasoning } = resolveOptions(
    options,
    'goal'
  )
  const evaluator = options.evaluator ?? DEFAULTS.EVALUATOR
  if (!isModel(evaluator)) throw new TypeError('evaluator must be a model id or an AI SDK model.')
  const calls = []
  const request = {
    timeout,
    signal: options.signal,
    reasoning,
    onCall: metrics => calls.push(metrics)
  }
  const trace = []
  const started = performance.now()
  let state
  const profiling = () =>
    createProfiling({
      goal,
      state,
      trace,
      calls,
      totalMs: Math.round(performance.now() - started),
      evaluator,
      timeout
    })
  const ineffectiveActions = new Set()
  let steps = 0
  let decisions = 0
  let unchanged = 0
  let staleTarget
  let staleDecisions = 0
  let popup = false
  const onPopup = () => {
    popup = true
  }
  const blocked = (reason, message) => {
    throw new BlockedError(reason, message)
  }
  activePages.add(page)
  page.on('popup', onPopup)
  try {
    state = await observe(page)
    while (true) {
      options.signal?.throwIfAborted()
      if (popup) {
        blocked(
          'unsupported_surface',
          'Popup tabs are not supported; the original page was retained.'
        )
      }
      const surface = blockingSurface(state)
      if (surface) blocked(...surface)
      if (decisions >= maxDecisions) blocked('step_budget', 'Decision-request budget exhausted.')
      decisions++
      const offered = {
        ...state,
        actions: state.actions.filter(action => !ineffectiveActions.has(actionKey(action)))
      }
      const [decision, decisionMs] = await timed(() =>
        models.decisions
          ? decide(offered, goal, trace, models.decisions, request)
          : decideWithLanguageModel(offered, goal, trace, models.text, request)
      )
      const entry = {
        ...decision,
        action: decision.action?.id,
        step: steps,
        decision: decisions,
        decisionMs
      }
      trace.push(entry)
      if (decision.operation === 'DONE') {
        return { status: SUCCESS, steps, decisions, trace, profiling: profiling() }
      }
      if (decision.operation === 'BLOCKED') {
        await sleep(BLOCKED_RECHECK_MS)
        const recheck = await observe(page)
        if (!pageChanged(state, recheck)) {
          blocked('model_blocked', 'The model found no supported operation to progress.')
        }
        entry.pageChanged = true
        unchanged = 0
        staleTarget = undefined
        ineffectiveActions.clear()
        state = recheck
        continue
      }
      if (steps >= maxSteps) blocked('step_budget', 'Action budget exhausted.')
      if (unchanged >= MAX_UNCHANGED_ACTIONS) {
        blocked('no_change', 'Three consecutive actions did not change the observed page.')
      }
      let text
      if (decision.operation === 'TYPE_TEXT') {
        ;[text, entry.textMs] = await timed(() =>
          fieldText(goal, decision.action, state, trace, models.text, request)
        )
        entry.text = text
      }
      options.signal?.throwIfAborted()
      if (popup) {
        blocked('unsupported_surface', 'A popup appeared during the decision; no input executed.')
      }
      const waits = decision.action.kind === 'wait'
      if (waits) {
        await sleep(waitMs)
      } else {
        try {
          await execute(page, state, decision.action, text)
        } catch (error) {
          if (!(error instanceof StaleDecisionError)) throw error
          entry.stale = true
          const target = staleTargetKey(decision)
          staleDecisions = target === staleTarget ? staleDecisions + 1 : 1
          staleTarget = target
          if (staleDecisions >= MAX_STALE_DECISIONS_PER_TARGET) {
            blocked(
              'stale_target',
              `${MAX_STALE_DECISIONS_PER_TARGET} consecutive decisions chose a target that failed its freshness check.`
            )
          }
          state = await observe(page)
          continue
        }
        await settle(page, decision.action)
      }
      staleTarget = undefined
      steps++
      const next = await observe(page)
      entry.pageChanged = pageChanged(state, next)
      unchanged = entry.pageChanged ? 0 : unchanged + 1
      if (entry.pageChanged) ineffectiveActions.clear()
      else if (!waits) ineffectiveActions.add(actionKey(decision.action))
      state = next
    }
  } catch (error) {
    if (error instanceof BlockedError) error.trace = trace
    return { status: ERROR, error: asError(error), steps, decisions, trace, profiling: profiling() }
  } finally {
    page.off('popup', onPopup)
    activePages.delete(page)
  }
}

const usableRules = async (page, written, fields) => {
  try {
    const readingText = readingTextByDefault(assertRules(written))
    const rules = fields ? fillFields(fields, readingText) : readingText
    if (hasData(await applyRules(page, rules))) return rules
  } catch (error) {
    throw error instanceof TypeError ? invalidRules(error) : error
  }
  throw new TypeError('The rules the model wrote matched nothing on the page.')
}

const rulesFor = async (
  page,
  instruction,
  fields,
  { timeout, models, reasoning, signal },
  onCall
) => {
  if (fields !== undefined && isComplete(fields)) return fields
  const request = { timeout, signal, reasoning, onCall }
  const outline = await readStableOutline(page)
  const written = await writeRules(instruction, outline, fields, models.text, request)
  return usableRules(page, written, fields)
}

const extractArguments = (input, rest) => {
  const [fields, options = {}] = typeof input === 'string' ? rest : [undefined, rest[0]]
  return { fields, options }
}

const extractPlan = (input, fields, options) => {
  if (typeof input !== 'string') {
    const usesBuiltInEngine = options.extractor === undefined
    return { rules: usesBuiltInEngine ? assertRules(input) : input }
  }
  if (!isInstruction(input)) {
    throw new TypeError('extract requires rules or a nonempty instruction.')
  }
  if (fields !== undefined) assertRules(fields, 'rules')
  return { instruction: input, resolved: resolveOptions(options, 'extract') }
}

const extractWith = async (page, input, fields, options) => {
  if (!isPage(page)) throw new TypeError('extract requires a Puppeteer page.')
  const { instruction, rules, resolved } = extractPlan(input, fields, options)
  const { extractor = applyRules } = options
  const calls = []
  const started = performance.now()
  const used = { rules }
  const profiling = () =>
    createExtractProfiling({
      rules: used.rules,
      calls,
      totalMs: Math.round(performance.now() - started)
    })
  try {
    if (instruction !== undefined) {
      const request = { ...resolved, signal: options.signal }
      used.rules = await rulesFor(page, instruction, fields, request, metrics =>
        calls.push(metrics)
      )
    }
    const data = await extractor(page, used.rules)
    return { status: SUCCESS, data, profiling: profiling() }
  } catch (error) {
    return { status: ERROR, error: asError(error), profiling: profiling() }
  }
}

const extract = (page, input, ...rest) => {
  const { fields, options } = extractArguments(input, rest)
  return extractWith(page, input, fields, options)
}

const agent = (page, defaults = {}) => {
  if (!isPage(page)) throw new TypeError('agent requires a Puppeteer page.')
  const isHostEngine = typeof page.extract === 'function' && !ownExtractMethods.has(page.extract)
  const hostExtract = isHostEngine ? page.extract.bind(page) : undefined
  const extractor = defaults.extractor ?? (hostExtract && ((_, rules) => hostExtract(rules)))
  const settings = extractor ? { ...defaults, extractor } : defaults
  const withSettings = options => ({ ...settings, ...withoutNullish(options) })
  const extractMethod = (input, ...rest) => {
    const { fields, options } = extractArguments(input, rest)
    return extractWith(page, input, fields, withSettings(options))
  }
  ownExtractMethods.add(extractMethod)
  return Object.assign(page, {
    goal: (text, options) => goal(page, text, withSettings(options)),
    extract: extractMethod
  })
}

module.exports = agent
module.exports.goal = goal
module.exports.extract = extract
module.exports.applyRules = applyRules
module.exports.BlockedError = BlockedError
