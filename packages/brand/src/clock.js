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
const SETTLE_MS = 1000
const PAGE_LEAD_MS = 4000
const IDLE_HORIZON_MS = 2000
const QUIET_MS = 500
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
  var lastNow = 0;
  var runningBlock = null;
  var standingShift = 0;
  var timerHold = 0;
  function pageNow() {
    lastNow = Math.max(lastNow, virtualTime + nativeNow() - virtualSetAt);
    return lastNow;
  }`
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
    return runningBlock && isStandingLoop(runningBlock) ? pageNow() - standingShift : pageNow();
  }`
  ],
  [
    'simulation',
    'simulationTime += fixedFrameDuration;',
    () => 'simulationTime = Math.max(simulationTime + fixedFrameDuration, virtualTime);'
  ],
  [
    'date',
    `var VirtualDate = class Date extends oldDate {
    constructor() {
      if (!arguments.length) {
        super(virtualNow() + startTime);
      } else {
        super(...arguments);
      }
    }
  };`,
    () => `var VirtualDate = function Date(year, monthIndex, day, hours, minutes, seconds, milliseconds) {
    var args = arguments.length ? Array.prototype.slice.call(arguments) : [virtualNow() + startTime];
    return Reflect.construct(oldDate, args, new.target);
  };
  Object.defineProperty(VirtualDate, 'prototype', { value: oldDate.prototype, writable: false });
  VirtualDate.parse = oldDate.parse;
  VirtualDate.UTC = oldDate.UTC;`
  ],
  [
    'timer origin',
    `pendingBlocks.push({
      time: timeout + virtualNow(),
      id: id,
      fn: blockFn,
      args: args
    });`,
    () => `pendingBlocks.push({
      time: timeout + pageNow() + timerHold,
      hold: timerHold,
      id: id,
      fn: blockFn,
      args: args,
      delay: timeout,
      standing: runningBlock ? runningBlock.standing : false,
      periodic: runningBlock !== null && runningBlock.delay === timeout
    });`
  ],
  [
    'running block',
    'runPageCallback(function () { block.fn.apply(exportObject, block.args); });',
    found => `var outerBlock = runningBlock;
    runningBlock = block;
    ${found}
    runningBlock = outerBlock;`
  ],
  [
    'interval origin',
    '    lastCallId = virtualSetTimeout(intervalFn, interval);\n    // according',
    () => `    lastCallId = virtualSetTimeout(intervalFn, interval);
    pendingBlocks.forEach(function (block) {
      if (block.id === lastCallId) block.periodic = true;
    });
    // according`
  ],
  [
    'date now',
    `  VirtualDate.now = function () {
    return virtualNow() + startTime;
  };`,
    () => `  VirtualDate.now = function () {
    return Math.floor(virtualNow() + startTime);
  };`
  ],
  [
    'pending',
    'exports.version = version;',
    found => `${found}
  exports.pending = function () {
    var nextTimer = Infinity;
    for (var index = 0; index < pendingBlocks.length; index++) {
      var block = pendingBlocks[index];
      if (!isStandingLoop(block)) nextTimer = Math.min(nextTimer, block.time);
    }
    return { frames: animationFrameBlocks.length, nextTimer: nextTimer, now: virtualTime };
  };
  function isStandingLoop(block) {
    return block.standing && block.periodic;
  }
  exports.shiftStanding = function (by) {
    standingShift += by;
  };
  exports.standStill = function () {
    pendingBlocks.forEach(function (block) { block.standing = true; });
  };
  exports.holdTimers = function (by) {
    pendingBlocks.forEach(function (block) {
      block.time += by - block.hold;
      block.hold = by;
    });
    timerHold = by;
  };
  exports.timersAfter = function (time) {
    return pendingBlocks.filter(function (block) { return block.time > time || isStandingLoop(block); });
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

const CONSTRUCTORS = ['Date', 'CustomEvent']

const PAGE_ANIMATION_CONTROLS = ['pause', 'finish', 'cancel', 'reverse', 'updatePlaybackRate']
const PAGE_PLAY_STATE_CHANGES = ['pause', 'cancel', 'startTime']
const PAGE_ANIMATION_SETTERS = ['currentTime', 'playbackRate', 'startTime']
const LOOP_AFTER_MS = 1500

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
  ['performance', 'now'],
  ['Date', 'now']
]

const CLOCK_SCRIPT = `(() => {
  const key = Symbol.for(${JSON.stringify(CLOCK_KEY)})
  if (window[key]) return
  const nativeToString = Function.prototype.toString
  const paths = ${JSON.stringify(MASKED)}
  const constructors = ${JSON.stringify(CONSTRUCTORS)}
  const natives = paths.map(([owner, name]) => {
    const native = globalThis[owner][name]
    return { source: nativeToString.call(native), length: native.length }
  });
  ${patchClock(TIMEWEB)};
  const clock = window.timeweb
  delete window.timeweb
  Object.defineProperty(window, key, { value: clock })
  const masked = new WeakMap()
  const asMethod = (name, virtual) => ({ [name] (...args) { return virtual.apply(this, args) } })[name]
  paths.forEach(([ownerName, name], index) => {
    const owner = globalThis[ownerName]
    const replaced = constructors.includes(name) ? owner[name] : asMethod(name, owner[name])
    Object.defineProperty(replaced, 'name', { value: name, configurable: true })
    Object.defineProperty(replaced, 'length', { value: natives[index].length, configurable: true })
    masked.set(replaced, natives[index].source)
    owner[name] = replaced
  })
  const virtualNow = performance.now
  delete performance.now
  Object.defineProperty(Performance.prototype, 'now', { value: virtualNow, configurable: true, enumerable: true, writable: true })
  const toString = ({ toString () {
    return masked.has(this) ? masked.get(this) : nativeToString.call(this)
  } }).toString
  masked.set(toString, nativeToString.call(nativeToString))
  const animationProto = Animation.prototype
  const touched = new WeakSet()
  const playStateByPage = new WeakSet()
  const playStateChanges = ${JSON.stringify(PAGE_PLAY_STATE_CHANGES)}
  const currentTime = Object.getOwnPropertyDescriptor(animationProto, 'currentTime')
  clock.animations = {
    touched,
    playStateByPage,
    pause: animationProto.pause,
    play: animationProto.play,
    finish: animationProto.finish,
    seek: currentTime.set
  };
  ${JSON.stringify(PAGE_ANIMATION_CONTROLS)}.forEach(name => {
    const native = animationProto[name]
    const ownsPlayState = playStateChanges.includes(name)
    const replaced = asMethod(name, function (...args) {
      const result = native.apply(this, args)
      touched.add(this)
      if (ownsPlayState) playStateByPage.add(this)
      return result
    })
    Object.defineProperty(replaced, 'length', { value: native.length, configurable: true })
    masked.set(replaced, nativeToString.call(native))
    animationProto[name] = replaced
  });
  ${JSON.stringify(PAGE_ANIMATION_SETTERS)}.forEach(name => {
    const native = Object.getOwnPropertyDescriptor(animationProto, name)
    const ownsPlayState = playStateChanges.includes(name)
    const set = Object.getOwnPropertyDescriptor({ set [name] (value) {
      native.set.call(this, value)
      touched.add(this)
      if (ownsPlayState) playStateByPage.add(this)
    } }, name).set
    masked.set(set, nativeToString.call(native.set))
    Object.defineProperty(animationProto, name, { ...native, set })
  })
  Function.prototype.toString = toString
  clock.config({ minimumTimeout: ${MIN_TIMER_MS} })
  clock.startRealtimeSimulation(${JSON.stringify(SIMULATION)})
})()`

const installClock = async page => {
  const { identifier } = await page.evaluateOnNewDocument(CLOCK_SCRIPT)
  return () => page.removeScriptToEvaluateOnNewDocument(identifier)
}

const jump = async ({
  key,
  maxJumpMs,
  leadMs,
  stepMs,
  settleMs,
  quietMs,
  loopAfterMs,
  idleHorizonMs,
  budgetMs,
  jumped
}) => {
  const clock = window[Symbol.for(key)]
  const realNow = () => clock.realtime.performance.now()
  const startedAt = realNow()
  const idleUntil = clock.pending().now + idleHorizonMs
  let changedAt = clock.pending().now
  const loops = clock.loops ?? (clock.loops = { streaks: new WeakMap(), looping: new WeakSet() })
  const changedValue = record =>
    record.type !== 'attributes' ||
    record.target.getAttribute(record.attributeName) !== record.oldValue
  const isNewChange = (record, now) => {
    const { target } = record
    if (!changedValue(record) || loops.looping.has(target)) return false
    const streak = loops.streaks.get(target)
    const continues = streak && now - streak.last <= stepMs * 2
    const from = continues ? streak.from : now
    loops.streaks.set(target, { from, last: now })
    if (now - from <= loopAfterMs) return true
    loops.looping.add(target)
    return false
  }
  const markChanged = records => {
    const { now } = clock.pending()
    if (records.filter(record => isNewChange(record, now)).length) changedAt = now
  }
  const changes = new window.MutationObserver(markChanged)
  const observedRoots = () => {
    const roots = [document]
    for (const root of roots) {
      const elements = root.querySelectorAll('*')
      for (let index = 0; index < elements.length; index++) {
        if (elements[index].shadowRoot) roots.push(elements[index].shadowRoot)
      }
    }
    return roots
  }
  const sawChanges = () => markChanged(changes.takeRecords())
  const isAnimating = () => {
    const { frames, nextTimer, now } = clock.pending()
    return nextTimer <= idleUntil || (frames > 0 && now - changedAt <= quietMs)
  }
  const withinBudget = () => realNow() - startedAt < budgetMs
  const jumpMs = Math.min(leadMs, maxJumpMs)
  const held = clock.held ?? (clock.held = new Map())
  const { touched, playStateByPage, pause, play, finish, seek } = clock.animations
  const followsPageTime = animation =>
    animation.effect !== null && animation.timeline === document.timeline
  const endOf = animation => animation.effect.getComputedTiming().endTime
  const known = new Set(document.getAnimations())
  const adoptBorn = () => {
    const { now } = clock.pending()
    for (const animation of document.getAnimations()) {
      if (known.has(animation)) continue
      if (animation.playState !== 'running') continue
      known.add(animation)
      held.set(animation, now - animation.currentTime / animation.playbackRate)
    }
  }
  const letGo = animation => {
    held.delete(animation)
    if (animation.playState === 'paused' && !playStateByPage.has(animation)) play.call(animation)
  }
  const holdAt = now =>
    held.forEach((anchor, animation) => {
      if (touched.has(animation) || animation.playState === 'idle' || !followsPageTime(animation)) {
        letGo(animation)
        return
      }
      const at = (now - anchor) * animation.playbackRate
      if (at >= endOf(animation)) {
        finish.call(animation)
        held.delete(animation)
        return
      }
      seek.call(animation, at)
      pause.call(animation)
    })
  const isSettling = () => [...held.keys()].some(animation => Number.isFinite(endOf(animation)))
  const step = async () => {
    await clock.increment(stepMs)
    sawChanges()
    adoptBorn()
    holdAt(clock.pending().now)
  }
  const later = clock.timersAfter(idleUntil)
  const postpone = by => later.forEach(timer => (timer.time += by))
  clock.stopRealtimeSimulation()
  postpone(jumpMs)
  let advanced = 0
  try {
    observedRoots().forEach(root =>
      changes.observe(root, {
        subtree: true,
        attributes: true,
        attributeOldValue: true,
        childList: true,
        characterData: true
      })
    )
    while (advanced < jumpMs && isAnimating() && withinBudget()) {
      await step()
      advanced += stepMs
    }
  } finally {
    postpone(advanced - jumpMs)
    changes.disconnect()
  }
  const settleFor = Math.min(settleMs, leadMs - advanced)
  let settled = 0
  clock.holdTimers(settleMs)
  try {
    while (settled < settleFor && isSettling() && withinBudget()) {
      await step()
      settled += stepMs
    }
  } finally {
    clock.holdTimers(0)
    postpone(settled)
  }
  clock.shiftStanding(advanced + settled)
  return { outcome: jumped, spent: realNow() - startedAt, advanced: advanced + settled }
}

const standStillIn = ({ key }) => {
  window[Symbol.for(key)].standStill()
  return true
}

const evaluateClock = (page, fn, args) =>
  pTimeout((async () => page.mainFrame().evaluate(fn, args))(), {
    milliseconds: JUMP_TIMEOUT,
    fallback: () => null
  }).catch(() => null)

const resumeIn = ({ key, simulation }) => {
  const clock = window[Symbol.for(key)]
  const { playStateByPage, play } = clock.animations
  clock.held?.forEach(
    (anchor, animation) =>
      animation.playState === 'paused' && !playStateByPage.has(animation) && play.call(animation)
  )
  clock.held?.clear()
  clock.startRealtimeSimulation(simulation)
  return true
}

const createClock = (page, { present: startsPresent = true } = {}) => {
  let present = startsPresent
  let stopped = false
  let spent = 0
  let led = 0
  const inPage = (fn, args) => evaluateClock(page, fn, args)
  const resume = async () => {
    if (!stopped) return
    stopped = (await inPage(resumeIn, { key: CLOCK_KEY, simulation: SIMULATION })) !== true
  }
  const start = async () => {
    if (present) present = (await inPage(standStillIn, { key: CLOCK_KEY })) === true
  }
  const advance = async () => {
    if (!present) return false
    stopped = true
    const result = await inPage(jump, {
      key: CLOCK_KEY,
      maxJumpMs: JUMP_MS,
      leadMs: PAGE_LEAD_MS - led,
      stepMs: JUMP_STEP_MS,
      settleMs: SETTLE_MS,
      quietMs: QUIET_MS,
      loopAfterMs: LOOP_AFTER_MS,
      idleHorizonMs: IDLE_HORIZON_MS,
      budgetMs: JUMP_BUDGET_MS,
      jumped: JUMPED
    })
    const jumped = result?.outcome === JUMPED
    spent += jumped ? result.spent : 0
    led += jumped ? result.advanced : 0
    present = jumped && spent <= EXTRACTION_BUDGET_MS && led < PAGE_LEAD_MS
    if (!present) await resume()
    return jumped
  }
  return { start, advance, resume, isPresent: () => present }
}

module.exports = { installClock, createClock, patchClock, CLOCK_KEY }
