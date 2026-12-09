'use strict'

const { EXTENSION_ID, EXTENSION_PATH, NOOP } = require('../constants')

const BACKGROUND_PATH = `chrome-extension://${EXTENSION_ID}/background.js`
const WORKER_TARGET_TIMEOUT = 1000
const workerRuntimes = new WeakMap()
const openingWorkerRuntimes = new WeakMap()

const isBackgroundWorker = target =>
  target.type() === 'service_worker' && target.url() === BACKGROUND_PATH

const createWorkerRuntime = browser => {
  const getWorker = async () => {
    const target =
      browser.targets().find(isBackgroundWorker) ||
      (await browser
        .waitForTarget(isBackgroundWorker, { timeout: WORKER_TARGET_TIMEOUT })
        .catch(NOOP))

    return target && target.worker().catch(NOOP)
  }

  const evaluate = async (fn, arg) => {
    const worker = await getWorker()
    if (!worker) throw new Error('Unable to access capture extension service worker runtime.')
    return worker.evaluate(fn, arg)
  }

  return { evaluate }
}

const connect = async browser => {
  const workerRuntime = createWorkerRuntime(browser)
  const isWorkerReady = await workerRuntime
    .evaluate(
      () =>
        typeof globalThis.START_RECORDING === 'function' &&
        typeof globalThis.STOP_RECORDING === 'function'
    )
    .catch(() => false)

  if (!isWorkerReady) {
    throw new Error(
      `Unable to connect to capture extension service worker. Launch Chromium with extension support using \`${EXTENSION_PATH}\`.`
    )
  }

  return workerRuntime
}

const open = async ({ browser }) => {
  const known = workerRuntimes.get(browser) || openingWorkerRuntimes.get(browser)
  if (known) return known

  const opening = connect(browser)
  openingWorkerRuntimes.set(browser, opening)

  try {
    const workerRuntime = await opening
    workerRuntimes.set(browser, workerRuntime)
    return workerRuntime
  } finally {
    openingWorkerRuntimes.delete(browser)
  }
}

const getTabIdFromTargetId = ({ worker, targetId }) =>
  worker.evaluate(async targetId => {
    if (
      !globalThis.chrome.debugger ||
      typeof globalThis.chrome.debugger.getTargets !== 'function'
    ) {
      return
    }

    const targets = await globalThis.chrome.debugger.getTargets()
    const target = targets.find(target => target && target.id === targetId)
    return Number.isInteger(target && target.tabId) ? target.tabId : undefined
  }, targetId)

const startRecording = ({ extension, settings }) =>
  extension.evaluate(settings => globalThis.START_RECORDING(settings), settings)

const stopRecording = ({ extension, index }) =>
  extension.evaluate(index => globalThis.STOP_RECORDING(index), index)

module.exports = {
  open,
  getTabIdFromTargetId,
  startRecording,
  stopRecording
}
