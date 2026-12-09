'use strict'

const path = require('node:path')

const { hasFile } = require('./find-dir')

const ADAPTATIONS = [
  {
    name: 'prompt',
    target: 49,
    flag: 'OPTIMIZATION_TARGET_MODEL_EXECUTION_FEATURE_PROMPT_API',
    skipSafety: true
  },
  {
    name: 'summarize',
    target: 51,
    flag: 'OPTIMIZATION_TARGET_MODEL_EXECUTION_FEATURE_SUMMARIZE',
    skipSafety: true
  },
  {
    name: 'detect',
    target: 2,
    flag: 'OPTIMIZATION_TARGET_LANGUAGE_DETECTION',
    skipSafety: false
  }
]

const featureDir = (root, { name, target }) =>
  hasFile(path.join(root, name), 'model-info.pb') ||
  hasFile(path.join(root, String(target)), 'model-info.pb')

module.exports = { ADAPTATIONS, featureDir }
