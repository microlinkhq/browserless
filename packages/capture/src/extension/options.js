'use strict'

const { DEFAULT, DEFAULT_CODEC_BY_TYPE, normalizeType } = require('../constants')

const MIME_TYPES_BY_TYPE = Object.freeze({
  webm: Object.freeze({ video: 'video/webm', audio: 'audio/webm' }),
  mp4: Object.freeze({ video: 'video/mp4', audio: 'audio/mp4' })
})

const SUPPORTED_TYPES = Object.freeze(Object.keys(MIME_TYPES_BY_TYPE))

const getCodec = ({ codec, type, video }) => {
  if (codec === undefined || codec === null) {
    return video ? DEFAULT_CODEC_BY_TYPE[type] : undefined
  }

  if (typeof codec !== 'string') {
    throw new TypeError(`Expected \`codec\` to be a string. Received ${typeof codec}.`)
  }

  const normalizedCodec = codec.trim()
  if (!normalizedCodec) {
    throw new TypeError('Expected `codec` to be a non-empty string.')
  }

  return normalizedCodec
}

const getMimeType = ({ type, audio, video, codec }) => {
  const normalizedType = type === undefined || type === null ? DEFAULT.type : normalizeType(type)

  const mimeTypes = MIME_TYPES_BY_TYPE[normalizedType]

  if (!mimeTypes) {
    throw new TypeError(
      `Unsupported \`type\` "${type}". Supported types: ${SUPPORTED_TYPES.join(', ')}.`
    )
  }

  const streamMimeType = audio && !video ? mimeTypes.audio : mimeTypes.video
  const resolvedCodec = getCodec({ codec, type: normalizedType, video })

  return resolvedCodec ? `${streamMimeType};codecs=${resolvedCodec}` : streamMimeType
}

const getScaledSize = viewport => {
  const dpr = Math.max(Number(viewport.deviceScaleFactor) || 1, 1)
  return {
    width: Math.round(viewport.width * dpr),
    height: Math.round(viewport.height * dpr)
  }
}

// Tab capture is change-driven: without a frame-rate floor Chromium only
// delivers a frame when the page repaints, so a mostly-static page records at a
// few fps. Pinning `minFrameRate` === `maxFrameRate` makes the capturer's
// refresh timer re-deliver the last frame, yielding a constant cadence.
const getVideoConstraints = (videoConstraints, viewport, fps) => {
  if (videoConstraints) return videoConstraints

  const { width, height } = getScaledSize(viewport)

  return {
    mandatory: {
      minWidth: width,
      minHeight: height,
      maxWidth: width,
      maxHeight: height,
      minFrameRate: fps,
      maxFrameRate: fps
    }
  }
}

// The MediaRecorder default (~2.5 Mbps) is too low for a DPR-scaled viewport and
// the video turns blocky. Scale the target bitrate with the pixel throughput
// (width × height × fps), clamped to a sane range.
const BITS_PER_PIXEL = 0.07
const MIN_VIDEO_BITRATE = 2_000_000
const MAX_VIDEO_BITRATE = 12_000_000

const getVideoBitrate = (viewport, fps) => {
  const { width, height } = getScaledSize(viewport)
  const target = Math.round(width * height * fps * BITS_PER_PIXEL)
  return Math.min(Math.max(target, MIN_VIDEO_BITRATE), MAX_VIDEO_BITRATE)
}

const isTrackObject = value => value && typeof value === 'object' && !Array.isArray(value)

const getOpts = (value, defaultValue, name) => {
  const resolvedValue = value === undefined ? defaultValue : value

  if (typeof resolvedValue === 'boolean') {
    return {
      enabled: resolvedValue,
      constraints: undefined
    }
  }

  if (isTrackObject(resolvedValue)) {
    const constraints =
      Object.keys(resolvedValue).length === 0
        ? undefined
        : resolvedValue.constraints !== undefined
          ? resolvedValue.constraints
          : resolvedValue

    if (constraints !== undefined && !isTrackObject(constraints)) {
      throw new TypeError(`Expected \`${name}.constraints\` to be an object`)
    }

    return {
      enabled: true,
      constraints
    }
  }

  throw new TypeError(`Expected \`${name}\` to be a boolean or an object`)
}

module.exports = {
  getMimeType,
  getOpts,
  getVideoBitrate,
  getVideoConstraints
}
