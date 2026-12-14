'use strict'

const { randomUUID } = require('crypto')
const pTimeout = require('p-timeout').default
const {
  timeweb: { TIMEWEB }
} = require('@browserless/goto')

const CLOCK_KEY = `brand:clock:${randomUUID()}`
const MIN_TIMER_MS = 16
const FRAME_MS = 1000 / 60
const JUMP_MS = 3000
const JUMP_STEP_MS = 50
const IDLE_HORIZON_MS = 2000
const JUMP_TIMEOUT = 1500
const JUMP_BUDGET_MS = 250
const EXTRACTION_BUDGET_MS = 600
const JUMPED = 'jumped'
const SIMULATION = { fixedFrameDuration: FRAME_MS }

const PATCHES = [
  ['animations', 'function processAnimation(animation) {', found => `${found} return;`],
  ['media', 'function addMediaNode(node) {', found => `${found} return;`],
  [
    'drift',
    'var virtualTime = 0;',
    found => `${found}
  var nativeNow = exportObject.performance.now.bind(exportObject.performance);
  var virtualSetAt = nativeNow();
  var lastNow = 0;`
  ],
  [
    'set time',
    'function setVirtualTime(time) {\n    virtualTime = time;\n  }',
    () => `function setVirtualTime(time) {
    virtualTime = Math.max(time, lastNow);
    virtualSetAt = nativeNow();
  }`
  ],
  [
    'read time',
    'function virtualNow() {\n    return virtualTime;\n  }',
    () => `function virtualNow() {
    lastNow = Math.max(lastNow, virtualTime + nativeNow() - virtualSetAt);
    return lastNow;
  }`
  ],
  [
    'simulation',
    'simulationTime += fixedFrameDuration;',
    () => 'simulationTime = Math.max(simulationTime + fixedFrameDuration, virtualTime);'
  ],
  [
    'pending',
    'exports.version = version;',
    found => `${found}
  exports.pending = function () {
    var nextTimer = Infinity;
    for (var index = 0; index < pendingBlocks.length; index++) {
      nextTimer = Math.min(nextTimer, pendingBlocks[index].time);
    }
    return { frames: animationFrameBlocks.length, nextTimer: nextTimer, now: virtualTime };
  };
  exports.timersAfter = function (time) {
    return pendingBlocks.filter(function (block) { return block.time > time; });
  };`
  ]
]

const patchClock = source =>
  PATCHES.reduce((patched, [name, from, to]) => {
    const matches = patched.split(from).length - 1
    if (matches !== 1) {
      throw new Error(`The clock patch \`${name}\` matches ${matches} times instead of once.`)
    }
    return patched.replace(from, to)
  }, source)

const MASKED = [
  ['window', 'setTimeout'],
  ['window', 'setInterval'],
  ['window', 'clearTimeout'],
  ['window', 'clearInterval'],
  ['window', 'requestAnimationFrame'],
  ['window', 'cancelAnimationFrame'],
  ['window', 'Date'],
  ['window', 'CustomEvent'],
  ['document', 'createElement'],
  ['document', 'createElementNS'],
  ['performance', 'now']
]

const CLOCK_SCRIPT = `(() => {
  const key = Symbol.for(${JSON.stringify(CLOCK_KEY)})
  if (window[key]) return
  const nativeToString = Function.prototype.toString
  const targets = ${JSON.stringify(MASKED)}.map(([owner, name]) => [globalThis[owner], name])
  const natives = targets.map(([owner, name]) => nativeToString.call(owner[name]));
  ${patchClock(TIMEWEB)};
  const clock = window.timeweb
  delete window.timeweb
  Object.defineProperty(window, key, { value: clock })
  const virtualNow = performance.now
  delete performance.now
  Object.defineProperty(Performance.prototype, 'now', { value: virtualNow, configurable: true, writable: true })
  const masked = new WeakMap()
  targets.forEach(([owner, name], index) => {
    const replaced = owner[name]
    masked.set(replaced, natives[index])
    Object.defineProperty(replaced, 'name', { value: name, configurable: true })
  })
  const toString = function toString () {
    return masked.has(this) ? masked.get(this) : nativeToString.call(this)
  }
  masked.set(toString, nativeToString.call(nativeToString))
  Function.prototype.toString = toString
  clock.config({ minimumTimeout: ${MIN_TIMER_MS} })
  clock.startRealtimeSimulation(${JSON.stringify(SIMULATION)})
})()`

const installClock = async page => {
  const { identifier } = await page.evaluateOnNewDocument(CLOCK_SCRIPT)
  return () => page.removeScriptToEvaluateOnNewDocument(identifier)
}

const jump = async ({ key, jumpMs, stepMs, idleHorizonMs, budgetMs, jumped }) => {
  const clock = window[Symbol.for(key)]
  if (!clock) return null
  const realNow = () => clock.realtime.performance.now()
  const startedAt = realNow()
  const idleUntil = clock.pending().now + idleHorizonMs
  const isAnimating = () => {
    const { frames, nextTimer } = clock.pending()
    return frames > 0 || nextTimer <= idleUntil
  }
  const withinBudget = () => realNow() - startedAt < budgetMs
  const later = clock.timersAfter(idleUntil)
  const postpone = by => later.forEach(timer => (timer.time += by))
  clock.stopRealtimeSimulation()
  postpone(jumpMs)
  let advanced = 0
  while (advanced < jumpMs && isAnimating() && withinBudget()) {
    await clock.increment(stepMs)
    advanced += stepMs
  }
  postpone(advanced - jumpMs)
  return { outcome: jumped, spent: realNow() - startedAt }
}

const resumeIn = ({ key, simulation }) =>
  window[Symbol.for(key)]?.startRealtimeSimulation(simulation)

const createClock = page => {
  let present = true
  let spent = 0
  const inPage = (fn, args) =>
    pTimeout((async () => page.mainFrame().evaluate(fn, args))(), {
      milliseconds: JUMP_TIMEOUT,
      fallback: () => null
    }).catch(() => null)
  const resume = () => inPage(resumeIn, { key: CLOCK_KEY, simulation: SIMULATION })
  const advance = async () => {
    if (!present) return false
    const result = await inPage(jump, {
      key: CLOCK_KEY,
      jumpMs: JUMP_MS,
      stepMs: JUMP_STEP_MS,
      idleHorizonMs: IDLE_HORIZON_MS,
      budgetMs: JUMP_BUDGET_MS,
      jumped: JUMPED
    })
    const jumped = result?.outcome === JUMPED
    spent += jumped ? result.spent : 0
    present = jumped && spent <= EXTRACTION_BUDGET_MS
    if (!present) await resume()
    return jumped
  }
  return { advance, resume, isPresent: () => present }
}

module.exports = { installClock, createClock, patchClock, CLOCK_KEY, CLOCK_SCRIPT }
