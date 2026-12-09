'use strict'

const { default: test } = require('ava')

const { waitForConsent } = require('../../../src/adblock')
const { createHarness, settlesWithin, elapsedFor } = require('../../fixtures/autoconsent-harness')

const DETECTION_GRACE_MS = 250
const TIMER_TOLERANCE_MS = 30
const SETTLE_MS = 1000

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

const openPopup = send => {
  send({ type: 'cmpDetected', cmp: 'test-cmp' })
  send({ type: 'popupFound', cmp: 'test-cmp' })
}

const closePopupAsDeclined = send => send({ type: 'optOutResult', result: false })

const closePopupAsDone = send => send({ type: 'autoconsentDone', cmp: 'test-cmp' })

test('messages before the init handshake are ignored and nothing waits', async t => {
  const debug = require('debug')
  debug.enable('browserless:goto:adblock')
  const lines = []
  const write = process.stderr.write
  process.stderr.write = (chunk, ...args) => {
    lines.push(String(chunk))
    return write.call(process.stderr, chunk, ...args)
  }
  t.teardown(() => {
    process.stderr.write = write
    debug.disable()
  })

  const { page, send } = createHarness()

  openPopup(send)
  await sleep(0)

  t.true(await settlesWithin(waitForConsent(page), 100))
  t.false(lines.some(line => line.includes('autoconsent:error')))
})

test('a consent wait follows its popup, and a later popup is waited for again', async t => {
  const { page, send } = createHarness()
  send({ type: 'init' })

  openPopup(send)
  const first = waitForConsent(page)
  t.false(await settlesWithin(first, DETECTION_GRACE_MS + 150), 'waits while the popup is open')
  closePopupAsDone(send)
  t.true(await settlesWithin(first, SETTLE_MS), 'ends when the popup closes')

  openPopup(send)
  const second = waitForConsent(page)
  t.false(await settlesWithin(second, DETECTION_GRACE_MS + 150), 'waits for the later popup')
  closePopupAsDone(send)
  t.true(await settlesWithin(second, SETTLE_MS))
})

test('waitForConsent resolves a page that has not started consent', async t => {
  const goto = require('../../../src')({ timeout: 30000 })
  const result = await goto.waitForConsent({})
  t.false(result.isRejected)
})

test('waitForConsent stops at the timeout it was given', async t => {
  const goto = require('../../../src')({ timeout: 30000 })
  const { page, send } = createHarness()
  send({ type: 'init' })
  openPopup(send)

  const result = await goto.waitForConsent(page, { timeout: 50 })
  t.true(result.isRejected)
})

test('a detection with no popup settles on its own', async t => {
  const { page, send } = createHarness()
  send({ type: 'init' })
  send({ type: 'cmpDetected', cmp: 'load' })

  const elapsed = await elapsedFor(waitForConsent(page))

  t.true(elapsed >= DETECTION_GRACE_MS - TIMER_TOLERANCE_MS)
  t.true(await settlesWithin(waitForConsent(page), 50))
})

test('closing a popup settles that popup, not one found while it was closing', async t => {
  const { page, client, send } = createHarness()
  send({ type: 'init' })
  openPopup(send)
  let probes = 0
  const probesDone = new Promise(resolve => {
    client.send = async (method, params) => {
      if (!Array.isArray(params?.arguments?.[0]?.value)) return {}
      probes += 1
      if (probes === 1) {
        closePopupAsDeclined(send)
        send({ type: 'popupFound', cmp: 'second' })
      }
      if (probes === 3) setTimeout(resolve, 100)
      return { result: { value: probes < 3 } }
    }
  })

  send({ type: 'autoconsentDone', cmp: 'youtube-desktop' })
  await probesDone

  const waiting = waitForConsent(page)
  t.false(await settlesWithin(waiting, 200), 'the second popup is still open')
  closePopupAsDeclined(send)
  t.true(await settlesWithin(waiting, SETTLE_MS))
})

test('closing when no popup is open does not probe', async t => {
  const { client, send } = createHarness()
  send({ type: 'init' })
  send({ type: 'cmpDetected', cmp: 'youtube-desktop' })
  let probes = 0
  client.send = async (method, params) => {
    if (Array.isArray(params?.arguments?.[0]?.value)) probes += 1
    return {}
  }

  send({ type: 'autoconsentDone', cmp: 'youtube-desktop' })
  await sleep(200)

  t.is(probes, 0)
})

test('a detection window asked for is kept when no detection started yet', async t => {
  const DETECT_FOR_MS = 750
  const { page, send } = createHarness()
  send({ type: 'init' })

  const elapsed = await elapsedFor(waitForConsent(page, { detectFor: DETECT_FOR_MS }))

  t.true(elapsed >= DETECT_FOR_MS - TIMER_TOLERANCE_MS)
})

test('a detection window asked for outlasts a shorter one already running', async t => {
  const DETECT_FOR_MS = 750
  const { page, send } = createHarness()
  send({ type: 'init' })

  waitForConsent(page)
  await sleep(200)
  const elapsed = await elapsedFor(waitForConsent(page, { detectFor: DETECT_FOR_MS }))

  t.true(elapsed >= DETECT_FOR_MS - TIMER_TOLERANCE_MS)
})

test('a detection window shorter than the grace is raised to the grace', async t => {
  const { page, send } = createHarness()
  send({ type: 'init' })

  const elapsed = await elapsedFor(waitForConsent(page, { detectFor: 40 }))

  t.true(elapsed >= DETECTION_GRACE_MS - TIMER_TOLERANCE_MS)
})

test('a finished detection opens the same grace for a shorter request', async t => {
  const { page, send } = createHarness()
  send({ type: 'init' })
  await waitForConsent(page)

  const elapsed = await elapsedFor(waitForConsent(page, { detectFor: 40 }))

  t.true(elapsed >= DETECTION_GRACE_MS - TIMER_TOLERANCE_MS)
})

test('a finished detection stays put when no longer window is asked for', async t => {
  const { page, send } = createHarness()
  send({ type: 'init' })
  await waitForConsent(page)

  const elapsed = await elapsedFor(waitForConsent(page))

  t.true(elapsed < DETECTION_GRACE_MS / 2)
})

test('a longer detection window is kept when a shorter one is asked for', async t => {
  const { page, send } = createHarness()
  send({ type: 'init' })

  const first = waitForConsent(page, { detectFor: 750 })
  const elapsed = await elapsedFor(waitForConsent(page, { detectFor: 100 }))
  await first

  t.true(elapsed >= 750 - TIMER_TOLERANCE_MS)
})

test('a detection that already finished opens the window that was asked for', async t => {
  const { page, send } = createHarness()
  send({ type: 'init' })
  const first = waitForConsent(page, { detectFor: 2000 })
  openPopup(send)
  closePopupAsDeclined(send)
  await first

  const elapsed = await elapsedFor(waitForConsent(page, { detectFor: 400 }))

  t.true(elapsed >= 400 - TIMER_TOLERANCE_MS)
  t.true(elapsed <= 600)
})

test('an open popup is not pushed back by a longer detection window', async t => {
  const { page, send } = createHarness()
  send({ type: 'init' })
  const first = waitForConsent(page)
  openPopup(send)

  const pending = waitForConsent(page, { detectFor: 750 })
  await sleep(300)
  closePopupAsDeclined(send)

  t.true(await settlesWithin(pending, 200))
  await first
})
