'use strict'

module.exports = {
  TEXT_MODEL: 'openai/gpt-6-luna',
  DECISION_MODEL: 'typesafe-ai/jev',
  EVALUATOR: 'typesafe-ai/jev',
  REASONING: 'none',
  REASONING_LEVELS: ['provider-default', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh'],
  LIMITS: { maxSteps: 60, maxDecisions: 120, waitMs: 100, timeout: 25000 },
  SETTLE_LIMITS: { autocompleteMs: 200, defaultMs: 50, minFrames: 2 },
  OUTLINE_LIMITS: { characters: 60000, text: 80, attribute: 80, siblings: 3 }
}
