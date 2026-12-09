'use strict'

// Video encoder profiles, keyed by name and tagged with the container they mux
// into. The MediaRecorder-style `codec` (e.g. avc1.640028) does not apply to
// ffmpeg and is ignored here. Selectable per-request via the `encoder` opt so
// combinations can be benchmarked against each other in production. The mp4
// default is `h264-veryfast`: benchmarking showed `ultrafast` produced ~5x
// larger files for the same end-to-end latency (its only edge — lower CPU — did
// not translate into faster requests), so veryfast is the better default.
const ENCODER_PROFILES = {
  'h264-ultrafast': { container: 'mp4', codec: ['libx264', '-preset', 'ultrafast'] },
  'h264-veryfast': { container: 'mp4', codec: ['libx264', '-preset', 'veryfast'] },
  'h264-medium': { container: 'mp4', codec: ['libx264', '-preset', 'medium'] },
  h265: { container: 'mp4', codec: ['libx265', '-preset', 'ultrafast', '-tag:v', 'hvc1'] },
  av1: { container: 'mp4', codec: ['libsvtav1', '-preset', '8', '-crf', '35'] },
  vp8: {
    container: 'webm',
    // vp8 realtime config (from Playwright) — predictable under load, unlike vp9
    // realtime which drops frames.
    codec: [
      'libvpx',
      '-qmin',
      '0',
      '-qmax',
      '50',
      '-crf',
      '8',
      '-deadline',
      'realtime',
      '-speed',
      '8',
      '-b:v',
      '1M'
    ]
  },
  vp9: {
    container: 'webm',
    codec: ['libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-crf', '30', '-b:v', '0']
  }
}

const DEFAULT_ENCODER_BY_CONTAINER = { mp4: 'h264-veryfast', webm: 'vp8' }

module.exports = {
  DEFAULT_ENCODER_BY_CONTAINER,
  ENCODER_PROFILES,
  ENCODERS: Object.keys(ENCODER_PROFILES)
}
