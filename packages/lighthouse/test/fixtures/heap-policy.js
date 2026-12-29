'use strict'

const { Worker } = require('worker_threads')
const v8 = require('v8')
const os = require('os')

const { HEAP_HEADROOM_MB, watchHeap } = require('../../src/heap-watch')

const MB = 2 ** 20

const {
  limitMb = 1024,
  runtimeFlag,
  constrainedMb,
  totalMb,
  pointerCompression
} = JSON.parse(process.argv[2])

if (runtimeFlag) v8.setFlagsFromString(runtimeFlag)
if (constrainedMb !== undefined) process.constrainedMemory = () => constrainedMb * MB
if (totalMb) os.totalmem = () => totalMb * MB
if (pointerCompression) {
  Object.defineProperty(process, 'config', {
    value: { variables: { v8_enable_pointer_compression: 1 } }
  })
  os.totalmem = () => 2 ** 40
}

const worker = new Worker('setInterval(() => {}, 1000)', {
  eval: true,
  resourceLimits: { maxOldGenerationSizeMb: limitMb + HEAP_HEADROOM_MB }
})

worker.once('online', () => {
  const getHeapStatistics = worker.getHeapStatistics.bind(worker)
  let checks = 0
  worker.getHeapStatistics = async () => {
    const heap = { ...(await getHeapStatistics()) }
    if (constrainedMb !== undefined) heap.heap_size_limit = 2 ** 50
    checks++
    return checks > 1 ? { ...heap, used_heap_size: Infinity } : heap
  }
  const schedule = global.setTimeout
  let delay
  global.setTimeout = (callback, ms) => {
    delay = ms
    return schedule(callback, ms)
  }
  watchHeap(worker, limitMb, effectiveMb => {
    process.stdout.write(JSON.stringify({ effectiveMb, delay }))
    worker.terminate()
  })
})
