'use strict'

const { getBrowserContext, runServer } = require('@browserless/test')
const { default: test } = require('ava')
const sharp = require('sharp')

const overlay = require('../src/overlay')

const RED = { r: 255, g: 0, b: 0 }

const image = background =>
  sharp({ create: { width: 200, height: 100, channels: 3, background } })
    .png()
    .toBuffer()

const imageServer = async t => {
  const requests = []
  const png = await image(RED)
  const url = await runServer(t, ({ req, res }) => {
    requests.push({ url: req.url, header: req.headers['x-background'] })
    if (req.url === '/redirect') {
      res.writeHead(302, { location: '/image.png' })
      return res.end()
    }
    res.setHeader('content-type', 'image/png')
    if (req.url === '/never') return
    if (req.url === '/cut-off') {
      res.setHeader('content-length', png.length + 1)
      return res.write(png, () => res.destroy())
    }
    res.end(png)
  })
  return { requests, url: path => new URL(path, url).toString() }
}

const firstPixel = async buffer =>
  [...(await sharp(buffer).removeAlpha().raw().toBuffer())].slice(0, 3)

test('an image background is downloaded with the given got options', async t => {
  const server = await imageServer(t)
  const framed = await overlay(await image('#fff'), {
    background: server.url('/image.png'),
    gotOpts: { headers: { 'x-background': 'yes' } }
  })
  t.deepEqual(await firstPixel(framed), [255, 0, 0])
  t.deepEqual(server.requests, [{ url: '/image.png', header: 'yes' }])
})

test('an image background needs no got options', async t => {
  const server = await imageServer(t)
  const framed = await overlay(await image('#fff'), { background: server.url('/image.png') })
  t.deepEqual(await firstPixel(framed), [255, 0, 0])
})

test('a hook can refuse the background, with its error code', async t => {
  const server = await imageServer(t)
  const refuse = () => {
    throw Object.assign(new Error('refused'), { code: 'EREFUSED' })
  }
  const error = await t.throwsAsync(
    overlay(await image('#fff'), {
      background: server.url('/image.png'),
      gotOpts: { hooks: { beforeRequest: [refuse] } }
    })
  )
  t.is(error.code, 'EREFUSED')
  t.deepEqual(server.requests, [])
})

test('a hook can refuse where the background redirects', async t => {
  const server = await imageServer(t)
  const refuse = () => {
    throw Object.assign(new Error('refused'), { code: 'EREFUSED' })
  }
  const error = await t.throwsAsync(
    overlay(await image('#fff'), {
      background: server.url('/redirect'),
      gotOpts: { hooks: { beforeRedirect: [refuse] } }
    })
  )
  t.is(error.code, 'EREFUSED')
  t.deepEqual(
    server.requests.map(({ url }) => url),
    ['/redirect']
  )
})

test('a timeout limits the background download', async t => {
  const server = await imageServer(t)
  const error = await t.throwsAsync(
    overlay(await image('#fff'), {
      background: server.url('/never'),
      gotOpts: { timeout: { request: 100 }, retry: { limit: 0 } }
    })
  )
  t.is(error.code, 'ETIMEDOUT')
})

test('a retry limit keeps retrying a cut off background', async t => {
  const server = await imageServer(t)
  const error = await t.throwsAsync(
    overlay(await image('#fff'), {
      background: server.url('/cut-off'),
      gotOpts: { retry: { limit: 1 } }
    })
  )
  t.is(error.code, 'ERR_HTTP_CONTENT_LENGTH_MISMATCH')
  t.is(server.requests.length, 2)
})

test('only `overlay.gotOpts` reaches the background of a screenshot', async t => {
  const browserless = await getBrowserContext(t)
  const server = await imageServer(t)
  const headers = value => ({ headers: { 'x-background': value } })
  const capture = overlayGotOpts =>
    browserless.screenshot(server.url('/image.png'), {
      adblock: false,
      gotOpts: headers('page'),
      overlay: { background: server.url('/background'), ...overlayGotOpts }
    })
  const backgroundHeaders = () =>
    server.requests.filter(({ url }) => url === '/background').map(({ header }) => header)

  await capture({})
  await capture({ gotOpts: headers('overlay') })

  t.deepEqual(backgroundHeaders(), [undefined, 'overlay'])
})
