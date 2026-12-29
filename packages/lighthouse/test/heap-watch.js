'use strict'

const { execFileSync } = require('child_process')
const { default: test } = require('ava')
const { totalmem } = require('os')
const path = require('path')

const { watchHeap } = require('../src/heap-watch')

const MB = 2 ** 20

const FIXTURE = path.join(__dirname, 'fixtures/heap-policy.js')

const env = { ...process.env }
delete env.NODE_OPTIONS

const getPolicy = ({ flags = [], nodeOptions, ...options } = {}) =>
  JSON.parse(
    execFileSync(process.execPath, [...flags, FIXTURE, JSON.stringify(options)], {
      env: nodeOptions === undefined ? env : { ...env, NODE_OPTIONS: nodeOptions },
      stdio: ['ignore', 'pipe', 'ignore']
    })
  )

const effectiveFor = ceilingMb => ceilingMb - Math.min(1024, ceilingMb / 2)

const memoryMb = () => {
  const constrained = process.constrainedMemory()
  return Math.floor((constrained > 0 && constrained < 2 ** 64 ? constrained : totalmem()) / MB)
}

test('the heap limit is kept when the worker has room above it', t => {
  t.deepEqual(getPolicy(), { effectiveMb: 1024, delay: 100 })
  t.deepEqual(getPolicy({ nodeOptions: '' }), { effectiveMb: 1024, delay: 100 })
  t.deepEqual(getPolicy({ limitMb: 128 }), { effectiveMb: 128, delay: 100 })
  t.deepEqual(getPolicy({ flags: ['--max-old-space-size=4096'] }), {
    effectiveMb: 1024,
    delay: 100
  })
})

test('the heap limit stays below the heap limit of the process', t => {
  const heap = '--max-heap-size=1024'
  const cases = [
    { flags: ['--max-old-space-size=256'] },
    { flags: ['--max-old-space-size=256', heap] },
    { flags: ['--max_old_space_size=256', heap] },
    { flags: ['-max-old-space-size=+256', heap] },
    { flags: ['--max-old-space-size= 256', heap] },
    { flags: ['--max-old-space-size=512', '--max-old-space-size=256', heap] },
    { flags: ['--max-old-space-size=256', '--max-old-space-size=-1', heap] },
    { flags: ['--max-old-space-size=256', '--max-old-space-size=9223372036854775808', heap] },
    { flags: ['--max-old-space-size=256', '--max-semi-space-size=128'] },
    { flags: ['--max-old-space-size=512'], runtimeFlag: '--max-old-space-size=256' },
    { nodeOptions: `--max-old-space-size=256 ${heap}` },
    { nodeOptions: `--no-warnings "--max-old-space-size=2\\56" ${heap}` },
    { nodeOptions: `--max-old-space-size=256 --title="a \\" --max-old-space-size=512" ${heap}` },
    { nodeOptions: '--max-old-space-size=512', flags: ['--max-old-space-size=256', heap] },
    { runtimeFlag: '--max-old-space-size=256' }
  ]
  for (const options of cases) {
    t.deepEqual(getPolicy(options), { effectiveMb: 128, delay: 12.8 }, JSON.stringify(options))
  }
})

test('the heap limit leaves 1024 MB below a large process limit', t => {
  t.deepEqual(getPolicy({ flags: ['--max-old-space-size=4096'], limitMb: 4096 }), {
    effectiveMb: 3072,
    delay: 100
  })
})

test('the heap limit is checked at most every 5 ms', t => {
  t.deepEqual(getPolicy({ flags: ['--max-old-space-size=64'] }), { effectiveMb: 32, delay: 5 })
})

test('the heap limit accounts for the semi space of the process', t => {
  t.is(
    getPolicy({ flags: ['--max-heap-size=1024', '--max-semi-space-size=100'] }).effectiveMb,
    effectiveFor(1024 - 3 * 128)
  )
  t.is(
    getPolicy({ nodeOptions: '--max-heap-size=1024 --max_semi_space_size=128' }).effectiveMb,
    effectiveFor(1024 - 3 * 128)
  )
  t.is(
    getPolicy({
      flags: ['--max-heap-size=1024', '--max-semi-space-size=128', '--max-semi-space-size=0']
    }).effectiveMb,
    getPolicy({ flags: ['--max-heap-size=1024'] }).effectiveMb
  )
})

test('the heap limit follows --max-old-space-size-percentage', t => {
  const percentage = (256 / memoryMb()) * 100
  const ceilingMb = Math.floor((memoryMb() * percentage) / 100)
  const expected = effectiveFor(ceilingMb)
  const heap = '--max-heap-size=1024'
  const cases = [
    { flags: [`--max-old-space-size-percentage=${percentage}`, heap] },
    { flags: ['--max-old-space-size-percentage', `${percentage}`, heap] },
    { flags: [`--max_old_space_size_percentage=${percentage}`, heap] },
    { flags: ['--max-old-space-size=128', `--max-old-space-size-percentage=${percentage}`, heap] },
    { nodeOptions: `--max-old-space-size-percentage=${percentage} ${heap}` }
  ]
  for (const options of cases) {
    t.is(getPolicy(options).effectiveMb, expected, JSON.stringify(options))
  }
})

test('--max-old-space-size-percentage counts the memory the process may use', t => {
  const flags = ['--max-old-space-size-percentage=50']
  t.is(getPolicy({ flags, constrainedMb: 400 }).effectiveMb, effectiveFor(200))
  t.is(getPolicy({ flags, constrainedMb: 2 ** 44, totalMb: 400 }).effectiveMb, effectiveFor(200))
  t.is(
    getPolicy({
      flags: ['--max-old-space-size-percentage=5'],
      constrainedMb: 0,
      pointerCompression: true
    }).effectiveMb,
    effectiveFor(204)
  )
  t.is(
    getPolicy({ flags, constrainedMb: 0, pointerCompression: true, totalMb: 400 }).effectiveMb,
    effectiveFor(200)
  )
})

test('a --max-old-space-size of 0 leaves the heap limit alone', t => {
  t.is(
    getPolicy({ flags: ['--max-old-space-size=256', '--max-old-space-size=0'] }).effectiveMb,
    1024
  )
  t.is(
    getPolicy({
      flags: ['--max-old-space-size=256', '--max-old-space-size-percentage=0.0000001']
    }).effectiveMb,
    1024
  )
})

test('a heap check in flight when the watch stops does nothing', async t => {
  let checks = 0
  const asked = Promise.withResolvers()
  const worker = {
    resourceLimits: { maxYoungGenerationSizeMb: 96 },
    getHeapStatistics: () => {
      checks++
      const heap = Promise.withResolvers()
      asked.resolve(heap.resolve)
      return heap.promise
    }
  }
  const stop = watchHeap(worker, 128, () => t.fail('exceeded after stop'))
  const reply = await asked.promise
  stop()
  reply({ heap_size_limit: 1248 * MB, used_heap_size: 0 })
  await new Promise(resolve => setTimeout(resolve, 150))
  t.is(checks, 1)
})
