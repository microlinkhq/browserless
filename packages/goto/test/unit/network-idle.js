'use strict'

const { default: test } = require('ava')

const networkIdle = require('../../src/network-idle')

const IDLE_WINDOW_MS = 500

const createPage = ({ onWaitForNetworkIdle = () => Promise.resolve() } = {}) => {
  const listeners = new Map()
  const waits = []
  return {
    waits,
    waitForNetworkIdle: options => {
      waits.push(options)
      return onWaitForNetworkIdle(options, waits.length)
    },
    on (event, handler) {
      if (!listeners.has(event)) listeners.set(event, new Set())
      listeners.get(event).add(handler)
      return this
    },
    off (event, handler) {
      listeners.get(event)?.delete(handler)
      return this
    },
    emit (event) {
      for (const handler of listeners.get(event) ?? []) handler()
    },
    listenerCount (event) {
      return listeners.get(event)?.size ?? 0
    }
  }
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

test('an untracked page waits the full idle window with puppeteer concurrency 2', async t => {
  const page = createPage()

  await networkIdle.waitForIdle(page)

  t.deepEqual(page.waits, [{ idleTime: IDLE_WINDOW_MS, concurrency: 2 }])
})

test('a quiet page is credited the window it already served', async t => {
  const page = createPage()
  networkIdle.track(page)
  await wait(120)

  await networkIdle.waitForIdle(page)

  t.is(page.waits.length, 1)
  t.true(page.waits[0].idleTime <= IDLE_WINDOW_MS - 100)
})

test('traffic within the concurrency allowance keeps the credit', async t => {
  const page = createPage()
  networkIdle.track(page)
  await wait(120)
  page.emit('request')
  page.emit('request')

  await networkIdle.waitForIdle(page)

  t.true(page.waits[0].idleTime <= IDLE_WINDOW_MS - 100)
})

test('exceeding the concurrency allowance restores the full window', async t => {
  const page = createPage()
  networkIdle.track(page)
  await wait(120)
  for (let i = 0; i < 3; i++) page.emit('request')

  await networkIdle.waitForIdle(page)

  t.is(page.waits[0].idleTime, IDLE_WINDOW_MS)
})

test('credit restarts once the page drops back to the allowance', async t => {
  const page = createPage()
  networkIdle.track(page)
  for (let i = 0; i < 4; i++) page.emit('request')
  page.emit('requestfinished')
  page.emit('requestfailed')
  await wait(120)

  await networkIdle.waitForIdle(page)

  t.true(page.waits[0].idleTime <= IDLE_WINDOW_MS - 100)
})

test('a failed request settles the same as a finished one', async t => {
  const page = createPage()
  networkIdle.track(page)
  for (let i = 0; i < 3; i++) page.emit('request')
  page.emit('requestfailed')
  await wait(120)

  await networkIdle.waitForIdle(page)

  t.true(page.waits[0].idleTime <= IDLE_WINDOW_MS - 100)
})

test('settling more requests than were started does not hide later traffic', async t => {
  const page = createPage()
  networkIdle.track(page)
  page.emit('requestfinished')
  page.emit('requestfinished')
  await wait(120)
  for (let i = 0; i < 3; i++) page.emit('request')

  await networkIdle.waitForIdle(page)

  t.is(page.waits[0].idleTime, IDLE_WINDOW_MS)
})

test('tracking twice reuses the first tracker rather than double counting', t => {
  const page = createPage()
  networkIdle.track(page)
  networkIdle.track(page)

  t.is(page.listenerCount('request'), 1)
  t.is(page.listenerCount('requestfinished'), 1)
  t.is(page.listenerCount('requestfailed'), 1)
})

test('crediting can be turned off', async t => {
  const page = createPage()
  networkIdle.track(page)
  await wait(120)

  await networkIdle.waitForIdle(page, { credit: false })

  t.is(page.waits[0].idleTime, IDLE_WINDOW_MS)
})

test('the window asked for is never negative', async t => {
  const page = createPage()
  networkIdle.track(page)
  await wait(IDLE_WINDOW_MS + 100)

  await networkIdle.waitForIdle(page)

  t.is(page.waits[0].idleTime, 0)
})

test('activity during a credited wait asks for a fresh window', async t => {
  let release
  const page = createPage({
    onWaitForNetworkIdle: (_options, call) =>
      call === 1 ? new Promise(resolve => (release = resolve)) : Promise.resolve()
  })
  networkIdle.track(page)
  await wait(120)

  const pending = networkIdle.waitForIdle(page)
  while (page.waits.length === 0) await wait(5)

  for (let i = 0; i < 3; i++) page.emit('request')
  page.emit('requestfinished')
  release()
  await pending

  t.is(page.waits.length, 2)
  t.true(page.waits[0].idleTime < IDLE_WINDOW_MS)
  t.true(page.waits[1].idleTime >= IDLE_WINDOW_MS - 50)
})

test('a wait that stays quiet is asked for once', async t => {
  const page = createPage()
  networkIdle.track(page)

  await networkIdle.waitForIdle(page)

  t.is(page.waits.length, 1)
})
