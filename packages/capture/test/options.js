'use strict'

const { default: test } = require('ava')

const {
  getMimeType,
  getOpts,
  getVideoBitrate,
  getVideoConstraints
} = require('../src/extension/options')

const VIEWPORT = { width: 1280, height: 800, deviceScaleFactor: 2 }

for (const [name, input, expected] of [
  ['the default type is mp4 with its default codec', {}, 'video/mp4;codecs=avc1.640028'],
  ['webm gets its default codec', { type: 'webm' }, 'video/webm;codecs=vp9'],
  ['the type is case-insensitive', { type: 'WEBM' }, 'video/webm;codecs=vp9'],
  ['the type ignores a leading dot and spaces', { type: ' .webm ' }, 'video/webm;codecs=vp9'],
  [
    'a custom codec replaces the default',
    { type: 'mp4', codec: 'avc1.640033' },
    'video/mp4;codecs=avc1.640033'
  ],
  ['a custom codec is trimmed', { type: 'webm', codec: ' vp8 ' }, 'video/webm;codecs=vp8'],
  ['audio only has no default codec', { audio: true, video: false }, 'audio/mp4'],
  [
    'audio only keeps a custom codec',
    { audio: true, video: false, codec: 'opus', type: 'webm' },
    'audio/webm;codecs=opus'
  ],
  [
    'audio with video is a video stream',
    { audio: true, video: true },
    'video/mp4;codecs=avc1.640028'
  ]
]) {
  test(`mime type: ${name}`, t => {
    t.is(getMimeType({ video: true, ...input }), expected)
  })
}

test('mime type: an unsupported type lists the supported ones', t => {
  t.throws(() => getMimeType({ type: 'avi', video: true }), {
    instanceOf: TypeError,
    message: 'Unsupported `type` "avi". Supported types: webm, mp4.'
  })
})

test('mime type: a codec must be a non-empty string', t => {
  t.throws(() => getMimeType({ codec: 1, video: true }), { message: /to be a string/ })
  t.throws(() => getMimeType({ codec: '  ', video: true }), { message: /non-empty string/ })
})

for (const [name, value, defaultValue, expected] of [
  ['the default applies to undefined', undefined, true, { enabled: true, constraints: undefined }],
  ['false disables the track', false, true, { enabled: false, constraints: undefined }],
  [
    'an empty object enables it without constraints',
    {},
    false,
    { enabled: true, constraints: undefined }
  ],
  [
    'an object is the constraints',
    { echoCancellation: false },
    false,
    { enabled: true, constraints: { echoCancellation: false } }
  ],
  [
    '`constraints` is unwrapped',
    { constraints: { width: 1 } },
    false,
    { enabled: true, constraints: { width: 1 } }
  ]
]) {
  test(`track option: ${name}`, t => {
    t.deepEqual(getOpts(value, defaultValue, 'video'), expected)
  })
}

test('track option: rejects values that are neither boolean nor object', t => {
  t.throws(() => getOpts(1, true, 'audio'), {
    message: 'Expected `audio` to be a boolean or an object'
  })
  t.throws(() => getOpts([], true, 'audio'), {
    message: 'Expected `audio` to be a boolean or an object'
  })
})

test('track option: `constraints` must be an object', t => {
  t.throws(() => getOpts({ constraints: 1 }, true, 'video'), {
    message: 'Expected `video.constraints` to be an object'
  })
})

test('video constraints pin the size in device pixels and the frame rate', t => {
  t.deepEqual(getVideoConstraints(undefined, VIEWPORT, 30), {
    mandatory: {
      minWidth: 2560,
      minHeight: 1600,
      maxWidth: 2560,
      maxHeight: 1600,
      minFrameRate: 30,
      maxFrameRate: 30
    }
  })
})

test('video constraints never scale a viewport below one device pixel per css pixel', t => {
  const { mandatory } = getVideoConstraints(undefined, { ...VIEWPORT, deviceScaleFactor: 0.5 }, 30)
  t.is(mandatory.maxWidth, 1280)
  t.is(mandatory.maxHeight, 800)
})

test('video constraints given by the caller are used as they are', t => {
  const custom = { mandatory: { maxWidth: 10 } }
  t.is(getVideoConstraints(custom, VIEWPORT, 30), custom)
})

test('video bitrate grows with the pixel throughput and stays within bounds', t => {
  const small = getVideoBitrate({ width: 320, height: 240, deviceScaleFactor: 1 }, 30)
  const medium = getVideoBitrate({ width: 1920, height: 1080, deviceScaleFactor: 1 }, 30)
  const large = getVideoBitrate({ width: 3840, height: 2160, deviceScaleFactor: 2 }, 60)
  t.true(small < medium && medium < large)
  t.is(small, 2_000_000)
  t.is(large, 12_000_000)
})
