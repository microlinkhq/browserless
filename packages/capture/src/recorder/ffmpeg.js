'use strict'

const { spawn } = require('child_process')

const { DEFAULT_ENCODER_BY_CONTAINER, ENCODER_PROFILES } = require('./encoders')
const { normalizeType, toTimerDelay } = require('../constants')

const FFMPEG_PATH = process.env.FFMPEG_PATH || 'ffmpeg'

// mp4 must be fragmented to stream to stdout (non-seekable output).
const CONTAINER_ARGS = {
  mp4: ['-movflags', '+frag_keyframe+empty_moov+default_base_moof', '-f', 'mp4', 'pipe:1'],
  webm: ['-f', 'webm', 'pipe:1']
}

// Chrome's JPEGs are bt601, and Chrome plays a clip left that way as bt709 (up
// to 28 levels off). Full-range bt709 with an sRGB transfer, the labels of a
// `page.record()` clip, plays flat colors within 3; limited range is up to 14
// off. ffmpeg 8 drops the primaries and transfer given as output options, so
// `setparams` sets them. A JPEG made from the clip has to go back to bt601.
const PAGE_COLORS = {
  filter: [
    'format=rgb24',
    'scale=out_color_matrix=bt709:out_range=pc',
    'format=yuvj420p',
    'setparams=colorspace=bt709:color_primaries=bt709:color_trc=iec61966-2-1'
  ],
  args: [
    '-pix_fmt',
    'yuvj420p',
    '-color_range',
    'pc',
    '-colorspace',
    'bt709',
    '-color_primaries',
    'bt709',
    '-color_trc',
    'iec61966-2-1'
  ]
}

const DEFAULT_COLORS = { filter: [], args: ['-pix_fmt', 'yuv420p'] }

const resolveEncoder = (encoder, container) => {
  const profile = ENCODER_PROFILES[encoder]
  return profile && profile.container === container
    ? profile
    : ENCODER_PROFILES[DEFAULT_ENCODER_BY_CONTAINER[container]]
}

const getOutputArgs = ({ type, width, height, fps, encoder, pageColors = false }) => {
  const container = normalizeType(type) === 'webm' ? 'webm' : 'mp4'
  const { codec } = resolveEncoder(encoder, container)
  const colors = pageColors && codec[0] === 'libx264' ? PAGE_COLORS : DEFAULT_COLORS
  return [
    '-loglevel',
    'error',
    '-f',
    'matroska',
    '-fpsprobesize',
    '0',
    '-probesize',
    '32',
    '-analyzeduration',
    '0',
    '-i',
    'pipe:0',
    '-y',
    '-an',
    '-r',
    String(fps),
    '-vf',
    [
      `crop=min(iw\\,${width}):min(ih\\,${height}):0:0`,
      `pad=${width}:${height}:0:0:gray`,
      ...colors.filter
    ].join(','),
    '-threads',
    '1',
    '-c:v',
    ...codec,
    ...colors.args,
    ...CONTAINER_ARGS[container]
  ]
}

const spawnFfmpeg = ({ ffmpegPath = FFMPEG_PATH, args, timeout }) => {
  const ffmpeg = spawn(ffmpegPath, args, { stdio: ['pipe', 'pipe', 'pipe'] })

  const chunks = []
  let stderr = ''
  ffmpeg.stdout.on('data', chunk => chunks.push(chunk))
  ffmpeg.stderr.on('data', chunk => (stderr += chunk.toString()))
  ffmpeg.stdin.on('error', () => {})

  let kill
  const output = new Promise((resolve, reject) => {
    const killWith = error => {
      clearTimeout(timer)
      ffmpeg.kill('SIGKILL')
      reject(error)
    }
    kill = () => killWith(new Error('ffmpeg was killed'))
    const timer = timeout
      ? setTimeout(
        () => killWith(new Error(`ffmpeg did not finish within ${timeout}ms`)),
        toTimerDelay(timeout)
      )
      : null
    timer?.unref()

    ffmpeg.on('error', err => {
      clearTimeout(timer)
      reject(
        new Error(
          `ffmpeg failed to start (${ffmpegPath}): ${err.message}. Install ffmpeg to use the screencast, screenshot, or frames mode.`
        )
      )
    })
    ffmpeg.on('close', code => {
      clearTimeout(timer)
      code === 0
        ? resolve(Buffer.concat(chunks))
        : reject(new Error(`ffmpeg exited ${code}: ${stderr.slice(-300)}`))
    })
  })

  return { stdin: ffmpeg.stdin, output, kill }
}

module.exports = {
  getOutputArgs,
  spawnFfmpeg
}
