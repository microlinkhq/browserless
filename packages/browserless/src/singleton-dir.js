'use strict'

const { readlinkSync, rmdirSync, unlinkSync } = require('fs')
const { channel } = require('diagnostics_channel')
const { AsyncLocalStorage } = require('async_hooks')
const path = require('path')

const USER_DATA_DIR_FLAG = '--user-data-dir='
const SINGLETON_FILES = ['SingletonSocket', 'SingletonCookie']

const launching = new AsyncLocalStorage()
const running = new Set()

const attempt = fn => {
  try {
    return fn()
  } catch {}
}

const singletonDirOf = ({ pid, spawnargs }) => {
  const flag = spawnargs.findLast(arg => arg.startsWith(USER_DATA_DIR_FLAG))
  if (flag === undefined) return
  const readLink = name =>
    attempt(() => readlinkSync(path.join(flag.slice(USER_DATA_DIR_FLAG.length), name)))

  const isOwner = readLink('SingletonLock')?.endsWith(`-${pid}`)
  const socket = isOwner && readLink('SingletonSocket')
  return socket ? path.dirname(socket) : undefined
}

const remove = child => {
  running.delete(child)
  const dir = singletonDirOf(child)
  if (dir === undefined) return
  for (const file of SINGLETON_FILES) attempt(() => unlinkSync(path.join(dir, file)))
  attempt(() => rmdirSync(dir))
}

// Puppeteer deletes the profile, and the links in it, from its own exit
// listeners, so both listeners here go first.
process.prependListener('exit', () => running.forEach(remove))

const track = child =>
  child.once('spawn', () => {
    running.add(child)
    child.prependOnceListener('exit', () => remove(child))
  })

// A launch that times out rejects before Chrome is killed and never exposes its
// process, so the process is taken from Node.js when it is created.
channel('child_process').subscribe(({ process: child }) => {
  if (launching.getStore()) track(child)
})

/**
 * Chrome keeps its singleton socket in a temp folder that it removes only when
 * it quits by itself. Runs `launch` and removes the folder of any Chrome it
 * starts, however that Chrome ends.
 */
module.exports = launch => launching.run(true, launch)
