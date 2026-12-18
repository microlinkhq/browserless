'use strict'

const { getBrowserContext, runServer } = require('@browserless/test')
const { readFile, rm, stat, writeFile } = require('node:fs/promises')
const { randomUUID } = require('node:crypto')
const { default: test } = require('ava')
const sharp = require('sharp')
const path = require('node:path')
const os = require('node:os')

const createScreenshot = require('..')

const WEBP_MAX_SIDE = 16383
const TALL_PAGE_HEIGHT = 14000

const page = (height = 0) =>
  `<html><body style="margin:0;background:#c84"><h1>ok</h1><div style="height:${height}px"></div></body></html>`

const shoot = async (t, opts, html = page()) => {
  const browserless = await getBrowserContext(t)
  const url = await runServer(t, ({ req, res }) => {
    if (req.url.startsWith('/missing')) {
      res.statusCode = 404
      return res.end()
    }
    res.setHeader('content-type', 'text/html')
    res.end(html)
  })
  return browserless.withPage(
    (page, goto) => async () =>
      createScreenshot({ goto })(page)(url, {
        adblock: false,
        timeout: 20000,
        waitUntil: 'load',
        viewport: { width: 800, height: 600, deviceScaleFactor: 1 },
        ...opts,
        overlay:
          typeof opts.overlay === 'function'
            ? opts.overlay(url)
            : { browser: 'dark', background: '#c1c1c1', ...opts.overlay }
      })
  )()
}

const tmpFile = (t, ext) => {
  const filepath = path.join(os.tmpdir(), `overlay-path-${randomUUID()}${ext}`)
  t.teardown(() => rm(filepath, { force: true }))
  return filepath
}

const exists = filepath =>
  stat(filepath).then(
    () => true,
    () => false
  )

for (const waitUntil of ['load', 'auto']) {
  test(`a failed overlay background leaves nothing at path (waitUntil ${waitUntil})`, async t => {
    const filepath = tmpFile(t, '.png')
    await t.throwsAsync(
      shoot(t, {
        waitUntil,
        path: filepath,
        overlay: url => ({ browser: 'dark', background: new URL('/missing.png', url).href })
      })
    )
    t.false(await exists(filepath))
  })

  test(`a webp overlay past the side limit leaves nothing at path (waitUntil ${waitUntil})`, async t => {
    const filepath = tmpFile(t, '.webp')
    const error = await t.throwsAsync(
      shoot(t, { waitUntil, path: filepath, fullPage: true }, page(TALL_PAGE_HEIGHT))
    )
    t.is(error.code, 'EIMAGESIZE')
    t.false(await exists(filepath))
  })
}

test('a failed overlay keeps the file that was at path', async t => {
  const filepath = tmpFile(t, '.png')
  await writeFile(filepath, 'previous')
  await t.throwsAsync(
    shoot(t, {
      path: filepath,
      overlay: url => ({ browser: 'dark', background: new URL('/missing.png', url).href })
    })
  )
  t.is(await readFile(filepath, 'utf8'), 'previous')
})

test('a successful overlay writes the framed image to path', async t => {
  const filepath = tmpFile(t, '.png')
  await shoot(t, { path: filepath })
  const { width, height } = await sharp(filepath).metadata()
  t.true(width > 800, 'the file has the margin around the capture')
  t.true(height > 600 && height < WEBP_MAX_SIDE)
})

test('a .jpg path with quality and an overlay captures and writes a jpeg', async t => {
  const filepath = tmpFile(t, '.jpg')
  await shoot(t, { path: filepath, quality: 80 })
  t.is((await sharp(filepath).metadata()).format, 'jpeg')
})

test('a full page .jpg path with an overlay writes a jpeg', async t => {
  const filepath = tmpFile(t, '.jpg')
  await shoot(t, { path: filepath, fullPage: true, quality: 80 }, page(1200))
  t.is((await sharp(filepath).metadata()).format, 'jpeg')
})

for (const [ext, format] of [
  ['.jpeg', 'jpeg'],
  ['.JPG', 'jpeg'],
  ['.webp', 'webp']
]) {
  test(`a ${ext} path with quality and an overlay writes a ${format}`, async t => {
    const filepath = tmpFile(t, ext)
    await shoot(t, { path: filepath, quality: 80 })
    t.is((await sharp(filepath).metadata()).format, format)
  })
}

test('a jpeg type with quality wins over a .png path for the capture', async t => {
  const filepath = tmpFile(t, '.png')
  await shoot(t, { path: filepath, type: 'jpeg', quality: 80 })
  t.is((await sharp(filepath).metadata()).format, 'jpeg')
})
