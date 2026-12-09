'use strict'

const { spawnSync } = require('child_process')

const hasBinary = name => !spawnSync(name, ['-version']).error

const isFfmpegAvailable = hasBinary('ffmpeg') && hasBinary('ffprobe')

const encodersListing = isFfmpegAvailable
  ? spawnSync('ffmpeg', ['-hide_banner', '-encoders'], { encoding: 'utf8' }).stdout
  : ''

const hasEncoder = library => encodersListing.includes(` ${library} `)

module.exports = { hasEncoder, isFfmpegAvailable }
