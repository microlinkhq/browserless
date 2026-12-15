'use strict'

const { setTimeout } = require('timers/promises')
const debug = require('debug-logfmt')('browserless:capture')

const { closeServer, createWebSocketServer } = require('./server')
const extension = require('./runtime')
const createCapture = require('../create-capture')
const { getMimeType, getOpts, getVideoBitrate, getVideoConstraints } = require('./options')

const { DEFAULT, NOOP, toTimerDelay } = require('../constants')

let currentIndex = 0

const runWithDuration = async (label, fn, fields) => {
  const duration = debug.duration(label)

  try {
    const value = await fn()
    duration(fields)
    return value
  } catch (error) {
    duration({
      ...(fields || {}),
      error: error && error.message
    })
    throw error
  }
}

const createRecordingSession = ({ wss, index }) => {
  const { promise, resolve, reject } = Promise.withResolvers()
  let socket
  let isSettled = false

  const chunks = []

  const done = (error, value) => {
    if (isSettled) return
    isSettled = true
    wss.removeListener('connection', onConnection)

    if (socket) {
      socket.removeAllListeners('message').removeAllListeners('close').removeAllListeners('error')
    }

    if (error) return reject(error)
    resolve(value)
  }

  const onConnection = (ws, req) => {
    const url = new URL(req.url, 'ws://127.0.0.1')
    if (url.searchParams.get('index') !== String(index)) return
    socket = ws
    socket
      .on('message', buffer => chunks.push(buffer))
      .once('error', error => done(error))
      .once('close', () => done(null, Buffer.concat(chunks)))
  }

  wss.on('connection', onConnection)

  return promise
}

const getTargetId = async page => {
  const session = await page.target().createCDPSession().catch(NOOP)
  if (!session) return

  try {
    const result = await session.send('Target.getTargetInfo').catch(NOOP)
    return result && result.targetInfo && result.targetInfo.targetId
  } finally {
    await session.detach().catch(NOOP)
  }
}

const runExtension = async (page, opts, viewport, { onStarted }) => {
  const { duration = DEFAULT.duration, fps = DEFAULT.fps, audio, video, type, codec } = opts

  const audioOpts = getOpts(audio, false, 'audio')
  const videoOpts = getOpts(video, true, 'video')

  if (!audioOpts.enabled && !videoOpts.enabled) {
    throw new TypeError('At least one of `audio` or `video` must be true')
  }

  const browser = page.browser()
  const index = currentIndex++

  const streamMimeType = getMimeType({
    type,
    codec,
    audio: audioOpts.enabled,
    video: videoOpts.enabled
  })

  const resolvedVideoConstraints = getVideoConstraints(videoOpts.constraints, viewport, fps)
  const videoBitsPerSecond =
    opts.videoBitsPerSecond ||
    (videoOpts.enabled && !videoOpts.constraints ? getVideoBitrate(viewport, fps) : undefined)

  let worker
  let workerPromise
  let wsServerPromise
  let wss
  let port
  let recordingPromise
  let isRecordingStarted = false
  let captureError
  let buffer = Buffer.alloc(0)
  let targetId

  try {
    const targetIdPromise = runWithDuration('getPageTargetId', () => getTargetId(page))
    workerPromise = runWithDuration('extension.open', () => extension.open({ browser }))
    wsServerPromise = runWithDuration('createWebSocketServer', () => createWebSocketServer())

    const [_targetId, _worker, wsServer] = await Promise.all([
      targetIdPromise,
      workerPromise,
      wsServerPromise
    ])

    targetId = _targetId
    worker = _worker
    ;({ wss, port } = wsServer)
    if (!targetId) throw new Error('Cannot resolve page target id.')

    recordingPromise = createRecordingSession({ wss, index })

    const tabId = await runWithDuration(
      'extension.getTabIdFromTargetId',
      () =>
        extension.getTabIdFromTargetId({
          worker,
          targetId
        }),
      { targetId }
    )
    if (!Number.isInteger(tabId)) {
      throw new Error('Cannot resolve tab id for the current page target.')
    }

    await runWithDuration(
      'extension.startRecording',
      () =>
        extension.startRecording({
          extension: worker,
          settings: {
            index,
            port,
            tabId,
            duration: toTimerDelay(duration),
            video: videoOpts.enabled,
            audio: audioOpts.enabled,
            mimeType: streamMimeType,
            videoConstraints: resolvedVideoConstraints,
            audioConstraints: audioOpts.constraints,
            videoBitsPerSecond
          }
        }),
      { index, tabId }
    )
    isRecordingStarted = true

    await runWithDuration('onStarted', onStarted)
  } catch (error) {
    if (!worker && workerPromise) {
      worker = await runWithDuration('awaitWorkerAfterError', () => workerPromise.catch(NOOP))
    }
    if (!wss && wsServerPromise) {
      ;({ wss, port } =
        (await runWithDuration('awaitWebSocketServerAfterError', () =>
          wsServerPromise.catch(NOOP)
        )) || {})
    }
    captureError = error
  } finally {
    try {
      if (recordingPromise && isRecordingStarted && !captureError) {
        const safetyTimeoutMs = toTimerDelay(Math.ceil(duration * 1.5))
        const safetyTimer = new AbortController()
        const recordingWithTimeout = Promise.race([
          recordingPromise,
          setTimeout(safetyTimeoutMs, undefined, { signal: safetyTimer.signal }).then(() => {
            throw new Error('Recording timed out')
          })
        ]).finally(() => safetyTimer.abort())
        buffer = await runWithDuration('recordingPromise', () => recordingWithTimeout)
      } else if (recordingPromise) {
        recordingPromise.catch(NOOP)
      }
    } finally {
      if (worker) {
        await runWithDuration(
          'extension.stopRecording',
          () => extension.stopRecording({ extension: worker, index }).catch(NOOP),
          { index }
        )
      }
      await runWithDuration('closeServer', () => closeServer(wss))
    }
  }

  if (captureError) throw captureError

  return buffer
}

module.exports = createCapture({
  mode: 'extension',
  run: runExtension,
  videoOnly: false,
  emptyBufferMessage:
    'No video data was captured. Increase `duration` or verify playback in the tab.'
})
