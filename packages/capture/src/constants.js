'use strict'

const { createHash } = require('crypto')
const path = require('path')

const { key } = require('../extension/manifest.json')

const EXTENSION_ID_LENGTH = 32
const HEX_TO_ID_ALPHABET = 'abcdefghijklmnop'

const deriveExtensionId = publicKey =>
  createHash('sha256')
    .update(Buffer.from(publicKey, 'base64'))
    .digest('hex')
    .slice(0, EXTENSION_ID_LENGTH)
    .replace(/./g, hexDigit => HEX_TO_ID_ALPHABET[parseInt(hexDigit, 16)])

const MAX_TIMER_MS = 2 ** 31 - 1

const toTimerDelay = ms => Math.min(ms, MAX_TIMER_MS)

const normalizeType = type => String(type).trim().toLowerCase().replace(/^\./, '')

module.exports = {
  DEFAULT: Object.freeze({ duration: 5000, type: 'mp4', fps: 60 }),
  DEFAULT_CODEC_BY_TYPE: Object.freeze({
    webm: 'vp9',
    mp4: 'avc1.640028'
  }),
  DEFAULT_QUALITY: 90,
  ENCODE_FLUSH_MS: 10_000,
  EMPTY_VIDEO_MESSAGE:
    'No video data was captured. Increase `duration` or verify the page renders.',
  EXTENSION_ID: deriveExtensionId(key),
  EXTENSION_PATH: path.join(__dirname, '..', 'extension'),
  MAX_TIMER_MS,
  TYPES: Object.freeze(['webm', 'mp4']),
  NOOP: () => {},
  normalizeType,
  toTimerDelay
}
