'use strict'

const GROWTH_LIMIT = 3
const NOISE_FLOOR_MS = 25
const QUADRATIC_GROWTH = 4
const CONFIRM_RUNS = 3

const elapsedOf = run => {
  const started = process.hrtime.bigint()
  run()
  return Number(process.hrtime.bigint() - started) / 1e6
}

const isLinear = (single, double) => double <= NOISE_FLOOR_MS || double <= single * GROWTH_LIMIT

const growthOf = build => {
  const once = build(1)
  let single = elapsedOf(once)
  if (single * QUADRATIC_GROWTH <= NOISE_FLOOR_MS) {
    return { linear: true, detail: `${single.toFixed(1)}ms at 1x` }
  }
  const twice = build(2)
  let double = elapsedOf(twice)
  const confirm = () => {
    single = Math.min(single, elapsedOf(once))
    double = Math.min(double, elapsedOf(twice))
  }
  confirm()
  for (let run = 1; run < CONFIRM_RUNS && !isLinear(single, double); run++) confirm()
  return {
    linear: isLinear(single, double),
    detail: `${single.toFixed(1)}ms at 1x, ${double.toFixed(1)}ms at 2x`
  }
}

const assertLinear = (t, build, label = '') => {
  const { linear, detail } = growthOf(build)
  t.true(linear, `${label} ${detail}`.trim())
}

module.exports = { assertLinear, growthOf }
