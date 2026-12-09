'use strict'

const { execFileSync, spawnSync } = require('child_process')
const { default: test } = require('ava')

const { getOutputArgs, spawnFfmpeg } = require('../src/recorder/ffmpeg')
const { ENCODERS } = require('../src/recorder/encoders')
const { createFrameMuxer, getDeviceSize } = require('../src/recorder')
const { writeHeader } = require('../src/recorder/ebml')

const argsFor = opts => getOutputArgs({ width: 1280, height: 800, fps: 60, ...opts })

test('defaults to libx264 for mp4 and libvpx (vp8) for webm', t => {
  t.true(argsFor({ type: 'mp4' }).includes('libx264'))
  t.true(argsFor({ type: 'webm' }).includes('libvpx'))
})

test('mp4 default preset is veryfast (not the bloated ultrafast)', t => {
  t.true(argsFor({ type: 'mp4' }).join(' ').includes('-preset veryfast'))
})

test('normalizes `type` (case / leading dot) when picking the container', t => {
  for (const type of ['webm', 'WEBM', '.webm', ' webm ']) {
    t.true(argsFor({ type }).includes('libvpx'), `expected webm for ${JSON.stringify(type)}`)
  }
  t.true(argsFor({ type: '.mp4' }).includes('libx264'))
})

test('encoder opt selects the requested codec', t => {
  t.true(argsFor({ type: 'mp4', encoder: 'av1' }).includes('libsvtav1'))
  t.true(argsFor({ type: 'mp4', encoder: 'h264-medium' }).join(' ').includes('-preset medium'))
  t.true(argsFor({ type: 'webm', encoder: 'vp9' }).includes('libvpx-vp9'))
})

test('an encoder incompatible with the container falls back to the container default', t => {
  // vp9 only muxes into webm; requesting it for mp4 must not produce a webm codec.
  t.true(argsFor({ type: 'mp4', encoder: 'vp9' }).includes('libx264'))
  // h264 for webm falls back to vp8.
  t.true(argsFor({ type: 'webm', encoder: 'h264-medium' }).includes('libvpx'))
})

test('an unknown encoder falls back to the container default', t => {
  t.true(argsFor({ type: 'mp4', encoder: 'nope' }).includes('libx264'))
})

test('mp4 output is fragmented so it can stream to stdout', t => {
  const args = argsFor({ type: 'mp4' }).join(' ')
  t.true(args.includes('+frag_keyframe+empty_moov'))
  t.true(args.endsWith('pipe:1'))
})

test('exports the encoder profile names', t => {
  t.true(ENCODERS.includes('h264-ultrafast'))
  t.true(ENCODERS.includes('vp8'))
  t.true(ENCODERS.includes('av1'))
})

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
  const { stdin, output } = spawnFfmpeg({
    args: getOutputArgs({ type: 'mp4', width, height, fps, ...opts }),
    timeout: 20000
  })
  const muxer = createFrameMuxer({ stdin, fps, durationMs: (FRAMES * 1000) / fps })
  stdin.write(writeHeader(width, height))
  for (let index = 0; index < FRAMES; index++) await muxer.writeFrame(frame, index)
  stdin.end()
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

const testWithFfmpeg = spawnSync('ffprobe', ['-version']).error ? test.skip : test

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

testWithFfmpeg("`pageColors` writes the page's colors as full-range bt709", async t => {
  const width = 64 * PAGE_COLORS.length
  const video = await encodeFrames({ frame: colorFrame(), width, height: 64, pageColors: true })
  t.deepEqual(JSON.parse(colorTags(video)).streams[0], {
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

const PAGE_COLOR_ARGS = [
  'format=rgb24',
  'scale=out_color_matrix=bt709:out_range=pc',
  'format=yuvj420p',
  'setparams=colorspace=bt709:color_primaries=bt709:color_trc=iec61966-2-1',
  '-pix_fmt yuvj420p',
  '-color_range pc',
  '-colorspace bt709',
  '-color_primaries bt709',
  '-color_trc iec61966-2-1'
]

test('only H.264 takes `pageColors`, and no mode gets it by default', t => {
  const plain = argsFor({ type: 'mp4' }).join(' ')
  t.true(plain.includes('-pix_fmt yuv420p'))
  t.false(plain.includes('bt709'))
  t.deepEqual(argsFor({ type: 'mp4', pageColors: false }), argsFor({ type: 'mp4' }))
  const colored = argsFor({ type: 'mp4', pageColors: true }).join(' ')
  for (const piece of PAGE_COLOR_ARGS) t.true(colored.includes(piece), piece)
  for (const opts of [
    { type: 'webm' },
    { type: 'webm', encoder: 'vp9' },
    { type: 'mp4', encoder: 'h265' },
    { type: 'mp4', encoder: 'av1' }
  ]) {
    t.deepEqual(argsFor({ ...opts, pageColors: true }), argsFor(opts))
  }
})

test('spawnFfmpeg kills the process and rejects when it exceeds the timeout', async t => {
  // `sleep` stands in for a hung encoder that never exits on its own.
  const { output } = spawnFfmpeg({ ffmpegPath: 'sleep', args: ['10'], timeout: 100 })
  await t.throwsAsync(() => output, { message: /did not finish within 100ms/ })
})

test('a missing ffmpeg names every mode that needs it', async t => {
  const { output } = spawnFfmpeg({ ffmpegPath: '/no/such/ffmpeg', args: [] })
  const error = await t.throwsAsync(() => output)
  t.true(error.message.includes('screencast'))
  t.true(error.message.includes('screenshot'))
  t.true(error.message.includes('frames'))
})
