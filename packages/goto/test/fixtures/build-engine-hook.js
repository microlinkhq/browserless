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
  ghostery: '||ads.example^$script\n||doubleclick.net^',
  hagezi: '||tracker.example^\n||googletagmanager.com^'
}
if (process.env.EMPTY_LIST) lists[process.env.EMPTY_LIST] = ''

const reply = body => {
  const promise = Promise.resolve(body)
  promise.text = () => promise
  promise.buffer = () => Promise.resolve(new Uint8Array(Buffer.from(body)))
  promise.json = () => promise.then(JSON.parse)
  return promise
}

Module.prototype.require = function (id) {
  if (id === 'got') {
    const got = url => {
      if (url === 'https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/pro.txt') {
        return reply(lists.hagezi)
      }
      if (url.endsWith('/ublock-origin/resources.json')) return reply(resources)
      return reply(lists.ghostery)
    }
    got.defaults = realRequire.apply(this, arguments).default.defaults
    got.extend = options => {
      if (options.timeout?.request !== 60000) throw new Error('download is missing its timeout')
      return got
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
