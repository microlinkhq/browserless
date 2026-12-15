'use strict'

const { writeHeader, writeClusterHeader } = require('./ebml')
const { getOutputArgs, spawnFfmpeg } = require('./ffmpeg')
const openRecordingWindow = require('../recording-window')
const { DEFAULT, DEFAULT_QUALITY, ENCODE_FLUSH_MS, NOOP } = require('../constants')

const ENCODER_EXIT_GRACE_MS = 1000

// vp8/h264 require even dimensions.
const even = value => Math.round(value) & ~1

const getDeviceSize = ({ width, height, deviceScaleFactor }) => {
  const scale = deviceScaleFactor > 0 ? deviceScaleFactor : 1
  return { width: even(width * scale), height: even(height * scale) }
}

const waitForWritable = stdin =>
  new Promise(resolve => {
    const done = () => {
      stdin.off('close', done)
      stdin.off('drain', done)
      stdin.off('error', done)
      resolve()
    }

    stdin.once('close', done)
    stdin.once('drain', done)
    stdin.once('error', done)
  })

// Maps incoming frames onto a constant-fps grid by their real (compositor swap)
// timestamp, and muxes them into a Matroska stream for ffmpeg. Ported from the
// timing logic in Playwright's FfmpegVideoRecorder (Apache-2.0).
const createFrameMuxer = ({ stdin, fps, durationMs }) => {
  let firstTs
  let last = null
  // ffmpeg's stdin dies with EPIPE on early abort or crash; the failure surfaces via the `output` promise in record().
  let writable = true
  const stopWriting = () => (writable = false)
  stdin.once('error', stopWriting)
  stdin.once('close', stopWriting)

  // Cleared only while it is still the settled promise, so a later emit that extended the chain is not clobbered.
  let tail = null

  const chain = emitPromise => {
    tail = emitPromise
    const reset = () => {
      if (tail === emitPromise) tail = null
    }
    emitPromise.then(reset, reset)
    return emitPromise
  }

  // A frame's cluster header and payload must reach ffmpeg contiguously. Write
  // both back-to-back (Node queues them in order regardless of the backpressure
  // hint), then await a single `drain`. Splitting them across an `await` would
  // let a concurrent emit — flush() racing the last in-flight capture write —
  // splice between the header and its payload and corrupt the Matroska stream.
  const emitNow = (buffer, frameNumber) => {
    if (!writable) return
    const timestampMs = Math.max(0, Math.round((frameNumber * 1000) / fps))
    const headerWritten = stdin.write(writeClusterHeader(timestampMs, buffer.length))
    const payloadWritten = stdin.write(buffer)
    if (headerWritten && payloadWritten) return
    return waitForWritable(stdin)
  }

  const enqueueEmit = (buffer, frameNumber) => {
    if (!tail) {
      const result = emitNow(buffer, frameNumber)
      if (!result || typeof result.then !== 'function') return result
      return chain(Promise.resolve(result))
    }

    return chain(
      tail.then(
        () => emitNow(buffer, frameNumber),
        () => emitNow(buffer, frameNumber)
      )
    )
  }

  return {
    // Emit a frame straight into its slot on the fps grid, for sources whose
    // frames are already on it (the frames mode steps virtual time 1/fps at a
    // time). Computing the slot back from `frame / fps` seconds would floor
    // some frames into the previous slot (`1 / 49 * 49 < 1`).
    writeFrame: (buffer, frameNumber) => enqueueEmit(buffer, frameNumber),
    write: (buffer, tsSeconds) => {
      if (firstTs === undefined) firstTs = tsSeconds
      // Hard-bound the clip to `duration`; async screencast stop can deliver a
      // few frames past the deadline that would otherwise lengthen the video.
      if ((tsSeconds - firstTs) * 1000 > durationMs) return
      const frameNumber = Math.floor((tsSeconds - firstTs) * fps)
      const prev = last
      last = { buffer, frameNumber }
      if (prev && frameNumber !== prev.frameNumber) {
        return enqueueEmit(prev.buffer, prev.frameNumber)
      }
    },
    flush: async () => {
      if (!last) return
      await enqueueEmit(last.buffer, last.frameNumber)
      // Hold the last frame out to the full requested duration. Screencast is
      // change-driven (no frame after the last repaint), so without this a page
      // that goes static produces a clip shorter than `duration`. ffmpeg `-r`
      // duplicates the held frame to fill the gap.
      const endFrameNumber = Math.floor((durationMs / 1000) * fps)
      if (endFrameNumber > last.frameNumber) await enqueueEmit(last.buffer, endFrameNumber)
    }
  }
}

const openEncoder = ({
  type,
  width,
  height,
  fps,
  duration,
  encoder,
  ffmpegPath,
  timeout,
  pageColors
}) => {
  const { stdin, output, kill } = spawnFfmpeg({
    ffmpegPath,
    args: getOutputArgs({ type, width, height, fps, encoder, pageColors }),
    timeout
  })
  const muxer = createFrameMuxer({ stdin, fps, durationMs: duration })
  stdin.write(writeHeader(width, height))
  const end = () => stdin.end()
  const abandon = () => {
    end()
    const grace = setTimeout(kill, ENCODER_EXIT_GRACE_MS)
    output.finally(() => clearTimeout(grace)).catch(NOOP)
  }
  return { muxer, output, end, abandon }
}

const record = async (page, opts, viewport, { onStarted, getSize, startSource }) => {
  const {
    duration = DEFAULT.duration,
    fps = DEFAULT.fps,
    type = DEFAULT.type,
    encoder,
    quality = DEFAULT_QUALITY,
    ffmpegPath
  } = opts
  const { width, height } = getSize(viewport)

  const { muxer, output, end, abandon } = openEncoder({
    type,
    width,
    height,
    fps,
    duration,
    encoder,
    ffmpegPath,
    // Bound the whole process so a stuck ffmpeg can't hang the capture: the
    // recording window (`duration`) plus generous headroom for the post-
    // `stdin.end()` encode flush (slower than realtime for heavy encoders).
    timeout: Math.ceil(duration * 2) + ENCODE_FLUSH_MS
  })

  let stopSource = NOOP
  const recording = await openRecordingWindow({
    duration,
    onStarted,
    start: async () => {
      stopSource = await startSource({ page, muxer, width, height, fps, quality })
    },
    stop: async () => {
      try {
        await stopSource()
        await muxer.flush()
      } finally {
        end()
      }
    }
  })

  if (recording.failure()) abandon()
  let buffer
  try {
    buffer = await output
  } catch (error) {
    // Prefer the underlying capture/navigation failure over a downstream ffmpeg
    // error (a non-zero exit is expected when an early abort leaves little data).
    throw recording.failure() || error
  }
  await recording.settle()
  return buffer
}

module.exports = { even, getDeviceSize, createFrameMuxer, openEncoder, record }
