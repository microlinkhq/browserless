'use strict'

const { runServer } = require('@browserless/test')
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
