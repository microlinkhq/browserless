'use strict'

const { BroadcastChannel } = require('worker_threads')
const { EventEmitter } = require('events')
const path = require('path')

const runLighthouse = require('../../src/lighthouse')

const channel = new BroadcastChannel('commanded-audit')
channel.onmessage = ({ data }) => {
  if (data === 'running') channel.postMessage({ name: 'hoard' })
}

runLighthouse({
  url: 'http://127.0.0.1',
  page: Object.assign(new EventEmitter(), { isClosed: () => false }),
  signal: new AbortController().signal,
  auditWorker: true,
  config: {
    extends: 'lighthouse:default',
    audits: [path.join(__dirname, 'commanded-audit.mjs')],
    settings: { onlyAudits: ['commanded-audit'], output: 'json', auditMode: process.argv[2] }
  }
})
  .then(
    () => process.send({ code: 'RESOLVED' }),
    ({ code, message }) => process.send({ code, message })
  )
  .finally(() => channel.close())
