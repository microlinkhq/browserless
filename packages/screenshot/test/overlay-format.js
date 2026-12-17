'use strict'

const { getBrowserContext, runServer } = require('@browserless/test')
const { readFile, rm } = require('node:fs/promises')
const { randomUUID } = require('node:crypto')
const { default: test } = require('ava')
const path = require('node:path')
const os = require('node:os')

const createScreenshot = require('..')

const isJpeg = buf => buf[0] === 0xff && buf[1] === 0xd8
const isPng = buf => buf.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))
const isWebp = buf =>
  buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP'

const PAGE =
  '<html><body style="margin:0;background:linear-gradient(45deg,#c84,#26c,#4a8,#a2c)"><h1>ok</h1></body></html>'

const shoot = async (t, opts) => {
  const browserless = await getBrowserContext(t)
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(PAGE)
  })
  return browserless.withPage(
    (page, goto) => async () =>
      createScreenshot({ goto })(page)(url, {
        adblock: false,
        timeout: 10000,
        waitUntil: 'load',
        overlay: { browser: 'dark', background: '#c1c1c1' },
        ...opts
      })
  )()
}

const tmpFile = (t, ext) => {
  const filepath = path.join(os.tmpdir(), `overlay-format-${randomUUID()}${ext}`)
  t.teardown(() => rm(filepath, { force: true }))
  return filepath
}

test('an overlay with type jpeg is a jpeg', async t => {
  t.true(isJpeg(await shoot(t, { type: 'jpeg' })))
})

test('an overlay with type webp is a webp', async t => {
  t.true(isWebp(await shoot(t, { type: 'webp' })))
})

test('an overlay with type png is a png', async t => {
  t.true(isPng(await shoot(t, { type: 'png' })))
})

test('an overlay with no type or path is a png', async t => {
  t.true(isPng(await shoot(t, {})))
})

test('an overlay quality reaches the encoder', async t => {
  const low = await shoot(t, { type: 'jpeg', quality: 10 })
  const high = await shoot(t, { type: 'jpeg', quality: 100 })
  t.true(isJpeg(low) && isJpeg(high))
  t.true(low.length * 2 < high.length, `${low.length} vs ${high.length}`)
})

test('an overlay written to a .jpg path with no type is a jpeg file', async t => {
  const filepath = tmpFile(t, '.jpg')
  const info = await shoot(t, { path: filepath })
  t.is(info.format, 'jpeg')
  t.true(isJpeg(await readFile(filepath)))
})

test('an overlay type wins over the path extension', async t => {
  const filepath = tmpFile(t, '.png')
  const info = await shoot(t, { path: filepath, type: 'webp' })
  t.is(info.format, 'webp')
  t.true(isWebp(await readFile(filepath)))
})
