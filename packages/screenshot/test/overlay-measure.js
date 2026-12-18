'use strict'

const { default: test } = require('ava')
const path = require('path')

const sharpPath = require.resolve('sharp', { paths: [path.join(__dirname, '../src/overlay')] })
const sharp = require(sharpPath)
const measuredTexts = []
require.cache[sharpPath].exports = new Proxy(sharp, {
  apply: (target, self, args) => {
    const [, text] = /<text[^>]*>(.*?)<tspan/.exec(args[0].toString())
    measuredTexts.push(text)
    return Reflect.apply(target, self, args)
  }
})

const { addressLabel } = require('../src/overlay/browser-frame')

const BOX = { x: 384, width: 512 }

const measure = async url => {
  measuredTexts.length = 0
  const label = (await addressLabel(url, BOX, 1))?.text
  return { label, measured: measuredTexts.map(text => Array.from(text).length) }
}

test('a url that fits is measured once', async t => {
  const { label, measured } = await measure('microlink.io')
  t.is(label, 'microlink.io')
  t.deepEqual(measured, [12])
})

test('a missing or blank url is not measured', async t => {
  for (const url of [undefined, '', '   ']) {
    t.deepEqual((await measure(url)).measured, [])
  }
})

const sum = lengths => lengths.reduce((total, length) => total + length, 0)

test('measuring a long url lays out little more than the text that fits', async t => {
  const { label, measured } = await measure('W'.repeat(1500))
  const [whole, ...probes] = measured
  t.is(whole, 1500)
  t.true(sum(probes) < 20 * Array.from(label).length, `${sum(probes)} characters probed`)
})

test('a url past 2048 characters is never laid out whole', async t => {
  const { label, measured } = await measure('W'.repeat(100000))
  t.true(label.endsWith('\u2026'))
  t.true(Math.max(...measured) <= 2049, `${Math.max(...measured)} characters measured`)
  t.true(sum(measured) < 20 * Array.from(label).length, `${sum(measured)} characters measured`)
})
