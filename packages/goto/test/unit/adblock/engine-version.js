'use strict'

const { PuppeteerBlocker, Request } = require('@ghostery/adblocker-puppeteer')
const { default: test } = require('ava')
const fs = require('fs/promises')

const { ENGINE_PATH, ENGINE_SOURCE_PATH, loadEngine } = require('../../../src/engine')

const { readFile } = fs

const withFiles = async (overrides, fn) => {
  const reads = []
  fs.readFile = async (file, ...args) => {
    reads.push(file)
    const override = overrides[file]
    return override ? override(await readFile(file, ...args)) : readFile(file, ...args)
  }
  try {
    return { result: await fn(), reads }
  } finally {
    fs.readFile = readFile
  }
}

const fromAnotherVersion = buffer => {
  const bytes = Buffer.from(buffer)
  bytes.writeUInt16BE(bytes.readUInt16BE(0) + 1, 0)
  return bytes
}

const isBlocked = engine =>
  engine.match(
    Request.fromRawDetails({
      url: 'https://www.googletagmanager.com/gtm.js',
      sourceUrl: 'https://news.example.org/',
      type: 'script'
    })
  ).match

test.serial('the prebuilt engine loads without reading its source', async t => {
  const { result, reads } = await withFiles({}, loadEngine)
  t.deepEqual(reads, [ENGINE_PATH])
  t.true(isBlocked(result))
})

test.serial('an engine another adblocker version built is parsed from its source', async t => {
  const outdated = fromAnotherVersion(await readFile(ENGINE_PATH))
  t.throws(() => PuppeteerBlocker.deserialize(new Uint8Array(outdated)), {
    message: /version mismatch/
  })

  const prebuilt = await loadEngine()
  const { result, reads } = await withFiles({ [ENGINE_PATH]: fromAnotherVersion }, loadEngine)
  t.deepEqual(reads, [ENGINE_PATH, ENGINE_SOURCE_PATH])
  t.true(isBlocked(result))
  t.true(Buffer.from(result.serialize()).equals(prebuilt.serialize()))
})

test.serial('a missing engine is an error, not a reason to parse its source', async t => {
  const missing = () => Promise.reject(new Error('engine.bin is missing'))
  await t.throwsAsync(withFiles({ [ENGINE_PATH]: missing }, loadEngine), {
    message: 'engine.bin is missing'
  })
})
