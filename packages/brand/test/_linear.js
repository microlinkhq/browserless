'use strict'

const GROWTH_LIMIT = 3
const NOISE_FLOOR_MS = 25
const RUNS = 2

const elapsedOf = run =>
  Math.min(
    ...Array.from({ length: RUNS }, () => {
      const started = process.hrtime.bigint()
      run()
      return Number(process.hrtime.bigint() - started) / 1e6
    })
  )

const growthOf = build => {
  const single = elapsedOf(build(1))
  const double = elapsedOf(build(2))
  return {
    linear: double <= NOISE_FLOOR_MS || double <= single * GROWTH_LIMIT,
    detail: `${single.toFixed(1)}ms at 1x, ${double.toFixed(1)}ms at 2x`
  }
}

const assertLinear = (t, build, label = '') => {
  const { linear, detail } = growthOf(build)
  t.true(linear, `${label} ${detail}`.trim())
}

module.exports = { assertLinear, growthOf }
