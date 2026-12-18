'use strict'

const { EventEmitter } = require('node:events')
const { MockLanguageModelV4 } = require('ai/test')

const RULES = { title: { selector: 'h1', attr: 'text' } }
const DATA = { title: 'Cars' }
const PAGE_OUTLINE = { url: 'https://example.com', title: 'Cars', outline: '<body>\n  <h1> Cars' }

const PROMPT_KINDS = { 'Choose the next browser': 'decide', 'Write data extraction rules': 'rules' }

const promptKind = options => {
  const system = options.prompt.find(message => message.role === 'system')?.content ?? ''
  const prefix = Object.keys(PROMPT_KINDS).find(start => system.startsWith(start))
  return PROMPT_KINDS[prefix] ?? 'text'
}

const state = (text = 'Search cars') => ({
  url: 'https://example.com',
  title: 'Cars',
  text,
  w: 800,
  h: 600,
  timeOrigin: 1,
  guards: { 1: ['identity', 'context'] },
  scopes: {},
  unsupported: [],
  actions: [
    { id: 'e1', node: 1, role: 'searchbox', label: 'Search', kind: 'fill', value: '' },
    { id: 'e2', node: 1, role: 'searchbox', label: 'Open Search', kind: 'click', value: '' },
    { id: 'wait', kind: 'wait', label: 'Wait for page update' }
  ],
  marker: [text]
})

class Page extends EventEmitter {
  constructor (states = [state()]) {
    super()
    this.states = states
    this.reads = 0
    this.inputs = []
    this.guards = []
    this.freshnessChecks = []
    this.disposals = 0
    this.settles = 0
    this.settleErrors = {}
    this.clickErrors = []
    this.clickPoints = []
    this.handleErrors = []
    this.outlines = [PAGE_OUTLINE]
    this.appliedRules = []
    this.data = DATA
    this.invalidSelectors = []
    this.mouse = {
      move: async () => {},
      wheel: async value => this.inputs.push(value),
      click: async () => {
        if (this.clickErrors.length) throw new Error(this.clickErrors.shift())
        this.inputs.push({ click: true })
      }
    }
    this.keyboard = {
      sendCharacter: async text => this.inputs.push({ text }),
      press: async key => this.inputs.push({ press: key })
    }
  }

  throwSettleError (step) {
    const error = this.settleErrors[step]?.shift()
    if (error) throw error
  }

  mainFrame () {
    return { isolatedRealm: () => this.isolatedRealm }
  }

  get isolatedRealm () {
    const page = this
    const runtime = {
      snapshot: () => {
        const next = page.states[Math.min(page.reads++, page.states.length - 1)]
        if (next instanceof Error) throw next
        return next
      },
      targetFresh: (state, action, requirements) => {
        page.freshnessChecks.push(requirements)
        return page.guards.length ? page.guards.shift() : true
      },
      selectContents: () => page.inputs.push({ selectContents: true }),
      clickPoint: () => (page.clickPoints.length ? page.clickPoints.shift() : { x: 0, y: 0 }),
      settled: () => {
        page.settles++
        page.throwSettleError('settled')
      },
      untilIdle: () => page.throwSettleError('untilIdle'),
      waitForNavigation: () => page.throwSettleError('waitForNavigation')
    }
    return {
      evaluate: async (fn, method, ...args) => runtime[method](...args),
      evaluateHandle: async () => {
        if (page.handleErrors.length) throw new Error(page.handleErrors.shift())
        return page.elementHandle()
      }
    }
  }

  async evaluate (fn, ...args) {
    if (fn.name === 'pageOutline') {
      return this.outlines.length > 1 ? this.outlines.shift() : this.outlines[0]
    }
    if (fn.name === 'evaluateRules') {
      this.appliedRules.push(args[0])
      return { values: this.data, invalidSelectors: this.invalidSelectors }
    }
    throw new Error(`The fake page cannot evaluate ${fn.name}.`)
  }

  elementHandle () {
    const page = this
    const element = {
      focus: async () => {
        if (page.onFocus) page.onFocus()
      },
      select: async value => page.inputs.push({ select: value })
    }
    return {
      asElement: () => element,
      dispose: async () => {
        page.disposals++
      }
    }
  }
}

const answer = (choice, ids) => ({
  type: 'choice',
  choice,
  probabilities: Object.fromEntries(ids.map(id => [id, Number(choice === id)]))
})

const decisionModel = doDecide => ({
  specificationVersion: 'v4',
  provider: 'fixture',
  modelId: 'fixture-decisions',
  supportedQuestionTypes: ['choice'],
  doDecide
})

const textModel = text =>
  new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: 'text', text }],
      finishReason: { unified: 'stop', raw: 'stop' },
      usage: {
        inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 1, text: 1, reasoning: 0 }
      },
      warnings: []
    })
  })

const mockModels = (
  operations,
  { targets = {}, text = '{"text":"bmw x3"}', rules = JSON.stringify(RULES), onDecide, onText } = {}
) => {
  const calls = []
  const decisions = decisionModel(async ({ state, questions }) => {
    calls.push({ kind: 'decide', state, questions })
    if (onDecide) onDecide({ state, questions })
    const operation = operations.shift()
    const answers = { operation: answer(operation, Object.keys(questions.operation.criteria)) }
    for (const [key, question] of Object.entries(questions)) {
      if (key !== 'operation') {
        answers[key] = answer(
          targets[key] || Object.keys(question.criteria)[0],
          Object.keys(question.criteria)
        )
      }
    }
    return { answers, warnings: [] }
  })
  const replies = { text: textModel(text).doGenerate, rules: textModel(rules).doGenerate }
  const textGenerator = textModel(text)
  textGenerator.doGenerate = async options => {
    const kind = promptKind(options)
    calls.push({ kind, options })
    if (kind === 'text' && onText) onText(options)
    return replies[kind](options)
  }
  return { decisions, text: textGenerator, calls }
}

const languageDecider = (
  operations,
  { targets = {}, text = '{"text":"bmw x3"}', rules = JSON.stringify(RULES) } = {}
) => {
  const calls = []
  const generated = content => ({
    content: [{ type: 'text', text: content }],
    finishReason: { unified: 'stop', raw: 'stop' },
    usage: {
      inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 1, text: 1, reasoning: 0 }
    },
    warnings: []
  })
  const model = new MockLanguageModelV4({
    doGenerate: async options => {
      const kind = promptKind(options)
      if (kind !== 'decide') {
        calls.push({ kind, options })
        return generated(kind === 'rules' ? rules : text)
      }
      const user = options.prompt.find(message => message.role === 'user')
      const request = JSON.parse(user.content[0].text)
      calls.push({ kind: 'decide', options, ...request })
      const next = operations.shift()
      if (typeof next !== 'string') return generated(JSON.stringify(next))
      const question = request.questions[`${next.toLowerCase()}_target`]
      const target = question ? targets[next] || Object.keys(question.criteria)[0] : null
      return generated(JSON.stringify({ operation: next, target }))
    }
  })
  return { text: model, calls }
}

const orThrow = async pending => {
  const result = await pending
  if (result.status === 'error') throw result.error
  return result
}

module.exports = {
  orThrow,
  RULES,
  DATA,
  PAGE_OUTLINE,
  languageDecider,
  Page,
  state,
  answer,
  decisionModel,
  textModel,
  mockModels
}
