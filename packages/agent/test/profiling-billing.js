'use strict'

const { default: test } = require('ava')
const agent = require('..')
const { Page, answer, decisionModel } = require('./fixtures/page')

const DECISION_USD = 0.000131292
const EVALUATION_USD = 0.00001344

const gateway = (cost, generationId) => ({ gateway: { cost: String(cost), generationId } })

const decisions = decisionModel(async ({ questions }) => ({
  answers: Object.fromEntries(
    Object.entries(questions).map(([key, question]) => {
      const ids = Object.keys(question.criteria)
      return [key, answer(key === 'operation' ? 'DONE' : ids[0], ids)]
    })
  ),
  usage: { inputTokens: 3126, outputTokens: 206, totalTokens: 3332 },
  providerMetadata: gateway(DECISION_USD, 'gen_decision'),
  warnings: []
}))

const billedThenFailing = () => {
  let attempts = 0
  return decisionModel(async () => {
    attempts++
    const passed =
      attempts === 1
        ? { type: 'choice', choice: 'yes' }
        : { type: 'choice', choice: 'yes', probabilities: { yes: 0.92, no: 0.08 } }
    return {
      answers: { passed },
      usage: { inputTokens: 320, outputTokens: 31, totalTokens: 351 },
      providerMetadata: gateway(EVALUATION_USD, 'gen_evaluation'),
      warnings: []
    }
  })
}

test('an evaluation billed before it failed stays in cost and timing, also after a retry', async t => {
  const info = await agent.goal(new Page(), 'open the comments', {
    decisions,
    text: 'openai/gpt-6-luna',
    evaluator: billedThenFailing(),
    waitMs: 0
  })
  t.is(info.status, 'success')
  const failed = await info.profiling()
  t.is(failed.accuracy, undefined)
  t.is(failed.error.message, 'Invalid evaluation response; no verdict given.')
  t.is(failed.cost.calls, 2)
  t.is(failed.cost.usd, 0.000144732)
  t.true(Number.isInteger(failed.timing.evaluationMs))
  const retried = await info.profiling()
  t.deepEqual(retried.accuracy, { passed: true, probability: 0.92 })
  t.is(retried.cost.calls, 3)
  t.is(retried.cost.usd, 0.000158172)
  t.deepEqual(retried.cost.generationIds, ['gen_decision', 'gen_evaluation', 'gen_evaluation'])
})
