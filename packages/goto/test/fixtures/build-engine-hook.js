'use strict'

const Module = require('module')
const fs = require('fs')
const path = require('path')

const realRequire = Module.prototype.require
const resources = JSON.stringify({
  redirects: [
    { name: 'noop.js', aliases: [], body: 'void 0', contentType: 'application/javascript' }
  ],
  scriptlets: []
})

const lists = {
  ghostery: '||ads.example^$script',
  hagezi: '||tracker.example^'
}
if (process.env.EMPTY_LIST) lists[process.env.EMPTY_LIST] = ''

const downHosts = (process.env.DOWN_HOSTS || '').split(',')
const HAGEZI_HOSTS = ['hagezi-mirror.dnsbunker.org', 'gitlab.com', 'codeberg.org']
const HAGEZI_RETRIES = 2
const LIST_RETRIES = 6

const reply = body => {
  const promise = Promise.resolve(body)
  promise.text = () => promise
  promise.buffer = () => Promise.resolve(new Uint8Array(Buffer.from(body)))
  promise.json = () => promise.then(JSON.parse)
  return promise
}

Module.prototype.require = function (id) {
  if (id === 'got') {
    const createGot = retries => url => {
      const { host } = new URL(url)
      const isHagezi = HAGEZI_HOSTS.includes(host)
      const expected = isHagezi ? HAGEZI_RETRIES : LIST_RETRIES
      if (retries !== expected) throw new Error(`${url} retries ${retries} times, not ${expected}`)
      if (isHagezi && downHosts.includes(host)) throw new Error(`${host} is down`)
      if (isHagezi) return reply(lists.hagezi)
      if (url.endsWith('/ublock-origin/resources.json')) return reply(resources)
      return reply(lists.ghostery)
    }
    const got = {
      defaults: realRequire.apply(this, arguments).default.defaults,
      extend: options => {
        if (options.timeout?.request !== 60000) throw new Error('download is missing its timeout')
        return createGot(options.retry.limit)
      }
    }
    return { default: got }
  }
  if (id === 'fs') {
    const real = realRequire.apply(this, arguments)
    return new Proxy(real, {
      get (target, property, receiver) {
        if (property !== 'writeFile') {
          const value = Reflect.get(target, property, receiver)
          return typeof value === 'function' ? value.bind(target) : value
        }
        return (file, data, options, done) => {
          const callback = typeof options === 'function' ? options : done
          fs.writeFileSync(path.join(process.env.ENGINE_DIR, path.basename(file)), data)
          callback(null)
        }
      }
    })
  }
  return realRequire.apply(this, arguments)
}
