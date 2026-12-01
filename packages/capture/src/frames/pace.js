'use strict'

const RECENT_DRAWS = 8

const average = values => values.reduce((sum, value) => sum + value, 0) / values.length

const withoutHighest = values => values.toSorted((a, b) => a - b).slice(0, -1)

const estimateCost = costs => {
  if (costs.length === 1) return costs[0]
  const usual = average(withoutHighest(costs))
  const repeated = Math.min(...costs.slice(-2))
  return Math.max(usual, repeated)
}

const findMostDraws = (framesLeft, fits) => {
  let draws = 0
  let tooMany = framesLeft
  while (tooMany - draws > 1) {
    const middle = Math.floor((draws + tooMany) / 2)
    if (fits(middle)) draws = middle
    else tooMany = middle
  }
  return draws
}

// The first draw can cost more than the others, and the clock never goes back
// to a skipped frame. So the second frame is drawn to learn the cost, if it fits
// and leaves time for another draw at the cost of the first.
module.exports = ({ frames, elapsed, timeLeft }) => {
  let costs = []
  let decidedAt = elapsed()

  return frame => {
    const now = elapsed()
    costs = [...costs, now - decidedAt].slice(-RECENT_DRAWS)
    decidedAt = now

    const cost = estimateCost(costs)
    const framesLeft = frames - frame
    const plannedFrame = (draw, draws) => {
      const shortGap = Math.floor(framesLeft / (draws + 1))
      const longerGaps = framesLeft % (draws + 1)
      return frame + draw * shortGap + Math.min(draw, longerGaps)
    }
    const fits = draws => {
      let draw = 1
      while (draw <= draws) {
        const affordable = Math.floor(timeLeft(plannedFrame(draw, draws)) / cost)
        if (affordable < draw) return false
        draw = affordable + 1
      }
      return true
    }

    const sampleFits = cost <= timeLeft(1) && 2 * cost <= timeLeft(1 + Math.ceil((frames - 1) / 2))
    return frame === 0 && sampleFits ? 1 : plannedFrame(1, findMostDraws(framesLeft, fits))
  }
}
