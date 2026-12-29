'use strict'

const os = require('os')

const MB = 2 ** 20

const HEAP_CHECK_MS = 100

const MIN_HEAP_CHECK_MS = 5

const HEAP_GROWTH_MB_PER_MS = 10

const SEMI_SPACES_PER_YOUNG_GENERATION = 3

const POINTER_COMPRESSION_HEAP_MB = 4096

const MAX_FLAG_MB = 2 ** 63

const UNCONSTRAINED_MEMORY = 2 ** 64

// A thread that allocates past `resourceLimits` before Node.js can stop it
// aborts the whole process, so the host stops the worker well below them.
const HEAP_HEADROOM_MB = 1024

const splitNodeOptions = (options = '') =>
  (options.match(/(?:[^ "]|"(?:\\.|[^"\\])*")+/g) ?? []).map(option =>
    option.replace(/\\(.)|"/g, (_, escaped) => escaped ?? '')
  )

const STARTUP_OPTIONS = [...splitNodeOptions(process.env.NODE_OPTIONS), ...process.execArgv]

const getStartupFlag = (name, parse) => {
  let value = 0
  STARTUP_OPTIONS.forEach((option, index) => {
    const [flag, inline] = option.split('=')
    if (flag.replaceAll('_', '-').replace(/^-{1,2}/, '--') !== `--${name}`) return
    value = parse(inline ?? STARTUP_OPTIONS[index + 1]) ?? value
  })
  return value
}

const parseMegabytes = raw => {
  if (!/^\s*\+?\d+$/.test(raw)) return undefined
  const megabytes = Number(raw)
  return megabytes < MAX_FLAG_MB ? megabytes : undefined
}

const parsePercentage = raw => {
  const percentage = Number(raw)
  return percentage > 0 && percentage <= 100 ? percentage : undefined
}

const getAvailableMemoryMb = () => {
  const constrained = process.constrainedMemory()
  if (constrained > 0 && constrained < UNCONSTRAINED_MEMORY) return Math.floor(constrained / MB)
  const totalMb = Math.floor(os.totalmem() / MB)
  return process.config.variables.v8_enable_pointer_compression
    ? Math.min(totalMb, POINTER_COMPRESSION_HEAP_MB)
    : totalMb
}

const percentage = getStartupFlag('max-old-space-size-percentage', parsePercentage)

const getProcessOldSpaceMb = () =>
  percentage
    ? Math.floor((getAvailableMemoryMb() * percentage) / 100)
    : getStartupFlag('max-old-space-size', parseMegabytes)

const semiSpaceMb = getStartupFlag('max-semi-space-size', parseMegabytes)

const PROCESS_YOUNG_SPACE_MB = semiSpaceMb
  ? SEMI_SPACES_PER_YOUNG_GENERATION * 2 ** Math.ceil(Math.log2(semiSpaceMb))
  : 0

const getHeapCeilingMb = (worker, heap) => {
  const youngMb = PROCESS_YOUNG_SPACE_MB || worker.resourceLimits.maxYoungGenerationSizeMb
  const observedMb = heap.heap_size_limit / MB - youngMb
  const processMb = getProcessOldSpaceMb()
  return processMb ? Math.min(observedMb, processMb) : observedMb
}

const getHeapPolicy = (worker, heap, limitMb) => {
  const ceilingMb = getHeapCeilingMb(worker, heap)
  const effectiveMb = Math.min(limitMb, ceilingMb - Math.min(HEAP_HEADROOM_MB, ceilingMb / 2))
  const delay = Math.min(
    HEAP_CHECK_MS,
    Math.max(MIN_HEAP_CHECK_MS, (ceilingMb - effectiveMb) / HEAP_GROWTH_MB_PER_MS)
  )
  return { effectiveMb, delay }
}

const watchHeap = (worker, limitMb, onExceeded) => {
  let stopped = false
  let timer
  let policy
  const check = async () => {
    const heap = await worker.getHeapStatistics().catch(() => {})
    if (stopped) return
    if (heap) {
      policy ??= getHeapPolicy(worker, heap, limitMb)
      if (heap.used_heap_size > policy.effectiveMb * MB) return onExceeded(policy.effectiveMb)
    }
    timer = setTimeout(check, policy?.delay ?? MIN_HEAP_CHECK_MS)
  }
  timer = setTimeout(check, MIN_HEAP_CHECK_MS)
  return () => {
    stopped = true
    clearTimeout(timer)
  }
}

module.exports = { HEAP_HEADROOM_MB, watchHeap }
