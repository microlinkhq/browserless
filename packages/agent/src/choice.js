'use strict'

const PROBABILITY_SUM_TOLERANCE = 0.02
const WINNER_TOLERANCE = 1e-6
const MIN_DECIMALS_FOR_ROUNDING_TOLERANCE = 2

const roundingTolerance = (optionCount, rounding) => {
  const decimals = rounding?.probabilityDecimals
  return Number.isInteger(decimals) && decimals >= MIN_DECIMALS_FOR_ROUNDING_TOLERANCE
    ? (optionCount * 10 ** -decimals) / 2
    : 0
}

const isProbability = value => typeof value === 'number' && value >= 0 && value <= 1

const isWinningDistribution = (answer, ids, rounding) => {
  const probabilities = answer?.probabilities
  if (!probabilities || !ids.includes(answer.choice)) return false
  if (Object.keys(probabilities).length !== ids.length) return false
  if (!ids.every(id => Object.hasOwn(probabilities, id))) return false
  const values = Object.values(probabilities)
  if (!values.every(isProbability)) return false
  const sum = values.reduce((total, value) => total + value, 0)
  const sumTolerance = Math.max(PROBABILITY_SUM_TOLERANCE, roundingTolerance(ids.length, rounding))
  if (Math.abs(sum - 1) > sumTolerance) return false
  return probabilities[answer.choice] >= Math.max(...values) - WINNER_TOLERANCE
}

const validateChoice = (answer, ids, rounding, invalid) => {
  if (!isWinningDistribution(answer, ids, rounding)) throw invalid()
  const { choice, probabilities } = answer
  return { choice, probabilities, confidence: probabilities[choice] }
}

module.exports = { validateChoice }
