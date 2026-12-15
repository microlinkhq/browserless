'use strict'

const { execFileSync } = require('child_process')
const { default: test } = require('ava')

const { spawnFfmpeg } = require('../src/recorder/ffmpeg')
const { ENCODERS } = require('../src/recorder/encoders')
const { even, getDeviceSize, openEncoder } = require('../src/recorder')
const { hasEncoder, isFfmpegAvailable } = require('./helpers/ffmpeg')

if (!isFfmpegAvailable && process.env.CI) {
  test('ffmpeg and ffprobe are installed', t => {
    t.fail('The ffmpeg tests need `ffmpeg` and `ffprobe` on the PATH when CI is set.')
  })
}

const testWithFfmpeg = isFfmpegAvailable ? test : test.skip

const FRAMES = 30

const lavfiFrame = input =>
  execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    input,
    '-frames:v',
    '1',
    '-f',
    'mjpeg',
    '-'
  ])

const jpegFrame = (width, height) => lavfiFrame(`testsrc=size=${width}x${height},format=yuvj420p`)

const averageColor = (video, crop) =>
  Array.from(
    execFileSync(
      'ffmpeg',
      [
        '-loglevel',
        'error',
        '-i',
        'pipe:0',
        '-vf',
        `${crop},scale=1:1:flags=area`,
        '-frames:v',
        '1',
        '-f',
        'rawvideo',
        '-pix_fmt',
        'rgb24',
        '-'
      ],
      { input: video }
    ).subarray(0, 3)
  )

const encodeFrames = async ({ frame, width, height, ...opts }) => {
  const fps = 30
  const { muxer, output, end } = openEncoder({
    type: 'mp4',
    width,
    height,
    fps,
    duration: (FRAMES * 1000) / fps,
    timeout: 20000,
    ...opts
  })
  for (let index = 0; index < FRAMES; index++) await muxer.writeFrame(frame, index)
  end()
  return output
}

const describe = video =>
  execFileSync(
    'ffprobe',
    [
      '-v',
      'error',
      '-count_frames',
      '-show_entries',
      'stream=width,height,nb_read_frames',
      '-of',
      'csv=p=0',
      '-'
    ],
    { input: video, encoding: 'utf8' }
  )
    .trim()
    .split(',')
    .map(Number)

const probeFormat = video => {
  const { streams, format } = JSON.parse(
    execFileSync(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'stream=codec_name:format=format_name', '-of', 'json', '-'],
      { input: video, encoding: 'utf8' }
    )
  )
  return { codec: streams[0].codec_name, containers: format.format_name.split(',') }
}

const SMALL = { width: 160, height: 120 }

const encodeSmall = opts =>
  encodeFrames({ frame: jpegFrame(SMALL.width, SMALL.height), ...SMALL, ...opts })

const ENCODED_AS = {
  'h264-ultrafast': { type: 'mp4', codec: 'h264', library: 'libx264' },
  'h264-veryfast': { type: 'mp4', codec: 'h264', library: 'libx264' },
  'h264-medium': { type: 'mp4', codec: 'h264', library: 'libx264' },
  h265: { type: 'mp4', codec: 'hevc', library: 'libx265' },
  av1: { type: 'mp4', codec: 'av1', library: 'libsvtav1' },
  vp8: { type: 'webm', codec: 'vp8', library: 'libvpx' },
  vp9: { type: 'webm', codec: 'vp9', library: 'libvpx-vp9' }
}

test('every published encoder has an expected output', t => {
  t.deepEqual(Object.keys(ENCODED_AS).sort(), [...ENCODERS].sort())
})

for (const [encoder, { type, codec, library }] of Object.entries(ENCODED_AS)) {
  const run = isFfmpegAvailable && hasEncoder(library) ? test : test.skip
  run(`the \`${encoder}\` encoder writes ${codec} into ${type}`, async t => {
    const video = await encodeSmall({ type, encoder })
    const format = probeFormat(video)
    t.is(format.codec, codec)
    t.true(format.containers.includes(type))
  })
}

for (const [name, opts, expected] of [
  ['mp4 by default', {}, { codec: 'h264', container: 'mp4' }],
  ['webm without an encoder', { type: 'webm' }, { codec: 'vp8', container: 'webm' }],
  ['an uppercase type', { type: 'WEBM' }, { codec: 'vp8', container: 'webm' }],
  ['a type with a leading dot', { type: '.webm' }, { codec: 'vp8', container: 'webm' }],
  ['a type with spaces', { type: ' webm ' }, { codec: 'vp8', container: 'webm' }],
  [
    'an encoder that cannot mux into the type',
    { type: 'mp4', encoder: 'vp9' },
    { codec: 'h264', container: 'mp4' }
  ],
  [
    'the other way around',
    { type: 'webm', encoder: 'h264-medium' },
    { codec: 'vp8', container: 'webm' }
  ],
  ['an unknown encoder', { type: 'mp4', encoder: 'nope' }, { codec: 'h264', container: 'mp4' }]
]) {
  testWithFfmpeg(`the container default applies for ${name}`, async t => {
    const { codec, containers } = probeFormat(await encodeSmall(opts))
    t.is(codec, expected.codec)
    t.true(containers.includes(expected.container))
  })
}

for (const [name, viewport] of [
  ['an odd width', { width: 375, height: 240 }],
  ['an odd height', { width: 320, height: 241 }],
  ['an odd width and height', { width: 375, height: 667 }],
  ['an even size', { width: 320, height: 240 }]
]) {
  testWithFfmpeg(`encodes every frame of ${name}`, async t => {
    const { width, height } = getDeviceSize(viewport)
    const frame = jpegFrame(viewport.width, viewport.height)
    const video = await encodeFrames({ frame, width, height })
    t.deepEqual(describe(video), [width, height, FRAMES])
  })
}

for (const [name, frame] of [
  ['smaller than the video', [160, 120]],
  ['wider but shorter than the video', [375, 120]],
  // More than one pixel: yuv420 crop already rounds a one-pixel-odd side down.
  ['taller than the video', [320, 300]]
]) {
  testWithFfmpeg(`a frame ${name} keeps the size of the video`, async t => {
    const video = await encodeFrames({ frame: jpegFrame(...frame), width: 320, height: 240 })
    t.deepEqual(describe(video).slice(0, 2), [320, 240])
  })
}

testWithFfmpeg('a smaller frame sits at the top left on gray', async t => {
  const video = await encodeFrames({
    frame: lavfiFrame('color=c=red:s=160x120,format=yuvj420p'),
    width: 320,
    height: 240
  })
  const [red, green, blue] = averageColor(video, 'crop=2:2:0:0')
  t.true(red > 200 && green < 40 && blue < 40)
  t.true(averageColor(video, 'crop=2:2:318:238').every(channel => Math.abs(channel - 128) < 16))
})

testWithFfmpeg('a larger frame keeps the pixels at its top-left corner', async t => {
  const frame = lavfiFrame(
    [
      'color=c=black:s=400x300,format=yuvj420p[base]',
      'color=c=white:s=400x2,format=yuvj420p[top]',
      'color=c=white:s=2x300,format=yuvj420p[left]',
      '[base][top]overlay=0:0[withTop]',
      '[withTop][left]overlay=0:0'
    ].join(';')
  )
  const video = await encodeFrames({ frame, width: 320, height: 240 })
  t.true(averageColor(video, 'crop=32:2:40:0').every(channel => channel > 180))
  t.true(averageColor(video, 'crop=2:32:0:40').every(channel => channel > 180))
})

const PAGE_COLORS = [
  ['0x14A05A', [20, 160, 90]],
  ['0x1E3CDC', [30, 60, 220]],
  ['0xC81E3C', [200, 30, 60]],
  ['0x808080', [128, 128, 128]]
]
const COLOR_TOLERANCE = 5

const colorFrame = () =>
  execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-filter_complex',
    [
      ...PAGE_COLORS.map(([hex], i) => `color=c=${hex}:s=64x64,format=rgb24[c${i}]`),
      `${PAGE_COLORS.map((_, i) => `[c${i}]`).join('')}hstack=${PAGE_COLORS.length},` +
        'scale=out_color_matrix=bt601:out_range=pc,format=yuvj420p'
    ].join(';'),
    '-frames:v',
    '1',
    '-q:v',
    '1',
    '-f',
    'mjpeg',
    '-'
  ])

const colorTags = video =>
  JSON.parse(
    execFileSync(
      'ffprobe',
      [
        '-v',
        'error',
        '-show_entries',
        'stream=color_range,color_space,color_transfer,color_primaries',
        '-of',
        'json',
        '-'
      ],
      { input: video, encoding: 'utf8' }
    )
  ).streams[0]

testWithFfmpeg("`pageColors` writes the page's colors as full-range bt709", async t => {
  const width = 64 * PAGE_COLORS.length
  const video = await encodeFrames({ frame: colorFrame(), width, height: 64, pageColors: true })
  t.deepEqual(colorTags(video), {
    color_range: 'pc',
    color_space: 'bt709',
    color_transfer: 'iec61966-2-1',
    color_primaries: 'bt709'
  })
  t.deepEqual(describe(video), [width, 64, FRAMES])
  PAGE_COLORS.forEach(([hex, expected], index) => {
    const actual = averageColor(video, `crop=32:32:${64 * index + 16}:16`)
    const worst = Math.max(...actual.map((value, i) => Math.abs(value - expected[i])))
    t.true(worst <= COLOR_TOLERANCE, `${hex}: ${actual}`)
  })
})

testWithFfmpeg('`pageColors` leaves the colors of the video alone unless it is H.264', async t => {
  const untouched = colorTags(await encodeSmall({ type: 'webm' }))
  t.deepEqual(colorTags(await encodeSmall({ type: 'webm', pageColors: true })), untouched)
})

testWithFfmpeg('no `pageColors` means the colors of the video are not relabeled', async t => {
  t.not(colorTags(await encodeSmall({})).color_transfer, 'iec61966-2-1')
})

test('spawnFfmpeg kills the process and rejects when it exceeds the timeout', async t => {
  // `sleep` stands in for a hung encoder that never exits on its own.
  const { output } = spawnFfmpeg({ ffmpegPath: 'sleep', args: ['10'], timeout: 100 })
  await t.throwsAsync(() => output, { message: /did not finish within 100ms/ })
})

test('spawnFfmpeg keeps a timeout longer than a timer can hold from firing at once', async t => {
  const { output } = spawnFfmpeg({ ffmpegPath: 'sleep', args: ['0.2'], timeout: 2 ** 40 })
  t.deepEqual(await output, Buffer.alloc(0))
})

test('kill settles the output even when a helper keeps the pipes open', async t => {
  const { output, kill } = spawnFfmpeg({
    ffmpegPath: 'sh',
    args: ['-c', 'sleep 3 & exec sleep 30']
  })
  kill()
  await t.throwsAsync(() => output, { message: 'ffmpeg was killed' })
})

for (const [value, side] of [
  [0.4, 2],
  [1, 2],
  [2, 2],
  [3, 2],
  [641, 640]
]) {
  test(`even sizes ${value} to ${side}`, t => {
    t.is(even(value), side)
  })
}

test('a viewport scaled below a pixel still gets a side the encoder takes', t => {
  t.deepEqual(getDeviceSize({ width: 2, height: 2, deviceScaleFactor: 0.5 }), {
    width: 2,
    height: 2
  })
})

test('a missing ffmpeg names every mode that needs it', async t => {
  const { output } = spawnFfmpeg({ ffmpegPath: '/no/such/ffmpeg', args: [] })
  const error = await t.throwsAsync(() => output)
  t.true(error.message.includes('screencast'))
  t.true(error.message.includes('screenshot'))
  t.true(error.message.includes('frames'))
})
