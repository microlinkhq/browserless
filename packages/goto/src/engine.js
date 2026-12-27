'use strict'

const { PuppeteerBlocker } = require('@ghostery/adblocker-puppeteer')
const { gunzip } = require('zlib')
const { promisify } = require('util')
const fs = require('fs/promises')
const path = require('path')

const debug = require('debug-logfmt')('browserless:goto:adblock')

const ENGINE_PATH = path.resolve(__dirname, 'engine.bin')

const ENGINE_SOURCE_PATH = path.resolve(__dirname, 'engine-source.json.gz')

const decompress = promisify(gunzip)

const parseEngine = ({ filters, resources }) => {
  const engine = PuppeteerBlocker.parse(filters)
  engine.updateResources(resources, String(resources.length))
  return engine
}

const parseEngineSource = async () =>
  parseEngine(JSON.parse(await decompress(await fs.readFile(ENGINE_SOURCE_PATH))))

/**
 * The adblocker only deserializes engines written by its own `ENGINE_VERSION`,
 * which changes in patch releases. The consumer's install picks that version,
 * so it can differ from the one that built `engine.bin`.
 */
const loadEngine = async () => {
  const buffer = await fs.readFile(ENGINE_PATH)
  try {
    return PuppeteerBlocker.deserialize(new Uint8Array(buffer))
  } catch (error) {
    debug('engine:parse', { reason: error.message })
    return parseEngineSource()
  }
}

module.exports = { ENGINE_PATH, ENGINE_SOURCE_PATH, loadEngine, parseEngine }
