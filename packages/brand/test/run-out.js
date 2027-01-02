'use strict'

const { setTimeout: delay } = require('node:timers/promises')
const { mock } = require('node:test')
const { default: test } = require('ava')

const { RAN_OUT, createRunOut } = require('../src/run-out')
const { readStates } = require('../src/cdp')

const never = () => new Promise(() => {})

const nextTurn = () => new Promise(resolve => setImmediate(resolve))

const collectUnhandled = t => {
  const reasons = []
  const onUnhandled = reason => reasons.push(reason)
  process.on('unhandledRejection', onUnhandled)
  t.teardown(() => process.off('unhandledRejection', onUnhandled))
  return reasons
}

const controlTimers = (t, apis = ['setTimeout', 'Date']) => {
  mock.timers.enable({ apis })
  t.teardown(() => mock.timers.reset())
}

test.serial('a deadline that passes with nothing waiting on it rejects nothing', async t => {
  controlTimers(t)
  const unhandled = collectUnhandled(t)
  createRunOut(Date.now() + 100)
  mock.timers.tick(100)
  await nextTurn()
  t.deepEqual(unhandled, [])
})

test.serial(
  'a release deadline that passes before any state is forced rejects nothing',
  async t => {
    controlTimers(t)
    const unhandled = collectUnhandled(t)
    let ranOut = 0
    const deadline = Date.now() + 100
    const reading = readStates(
      { send: async (method, { backendNodeIds }) => ({ nodeIds: backendNodeIds }) },
      {
        backendNodeIds: [1],
        readCandidates: never,
        deadline,
        releaseDeadline: deadline - 1,
        onRanOut: () => ranOut++
      }
    )
    mock.timers.tick(99)
    await nextTurn()
    t.deepEqual(unhandled, [])
    t.is(ranOut, 0)
    mock.timers.tick(1)
    t.deepEqual(await reading, {})
    t.is(ranOut, 1)
  }
)

test.serial('a read still waiting at the deadline runs out of time', async t => {
  controlTimers(t)
  const reading = createRunOut(Date.now() + 100).within(never())
  mock.timers.tick(100)
  await t.throwsAsync(reading, { any: true, is: RAN_OUT })
})

test.serial('a read runs out of time when its timer fires before the clock gets there', async t => {
  controlTimers(t, ['setTimeout'])
  const reading = createRunOut(Date.now() + 60000).within(never())
  mock.timers.tick(60000)
  await t.throwsAsync(reading, { any: true, is: RAN_OUT })
})

test.serial('a read started after the deadline passed runs out of time', async t => {
  controlTimers(t)
  const { within } = createRunOut(Date.now() + 100)
  mock.timers.tick(100)
  await t.throwsAsync(within(Promise.resolve('late')), { any: true, is: RAN_OUT })
})

test.serial('a read that ends in time answers its value or its own error', async t => {
  controlTimers(t)
  const { within } = createRunOut(Date.now() + 100)
  mock.timers.tick(99)
  t.is(await within(Promise.resolve('read')), 'read')
  await t.throwsAsync(within(Promise.reject(new Error('gone'))), { message: 'gone' })
})

test.serial('a read with no deadline takes as long as it needs', async t => {
  const { within } = createRunOut(Infinity)
  t.is(await within(delay(10, 'read')), 'read')
})
