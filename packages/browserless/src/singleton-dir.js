'use strict'

const { readlinkSync, rmdirSync, unlinkSync } = require('fs')
const { channel } = require('diagnostics_channel')
const { AsyncLocalStorage } = require('async_hooks')
const path = require('path')

const USER_DATA_DIR_FLAG = '--user-data-dir='
const SINGLETON_FILES = ['SingletonSocket', 'SingletonCookie']

const launching = new AsyncLocalStorage()
const singletonDirs = new Map()

const attempt = fn => {
  try {
    return fn()
  } catch {}
}

const readSingletonDir = ({ pid, spawnargs }) =>
  attempt(() => {
    const flag = spawnargs.findLast(arg => arg.startsWith(USER_DATA_DIR_FLAG))
    const userDataDir = flag.slice(USER_DATA_DIR_FLAG.length)
    const owner = readlinkSync(path.join(userDataDir, 'SingletonLock'))
    if (!owner.endsWith(`-${pid}`)) return
    return path.dirname(readlinkSync(path.join(userDataDir, 'SingletonSocket')))
  })

const locate = child => {
  const dir = singletonDirs.get(child) ?? readSingletonDir(child)
  singletonDirs.set(child, dir)
  return dir
}

const locateAll = () => [...singletonDirs.keys()].forEach(locate)

const remove = child => {
  const dir = locate(child)
  singletonDirs.delete(child)
  for (const file of SINGLETON_FILES) attempt(() => unlinkSync(path.join(dir, file)))
  attempt(() => rmdirSync(dir))
}

// Puppeteer deletes the profile, and the links in it, from its own exit
// listeners, so both listeners here go first.
process.prependListener('exit', () => [...singletonDirs.keys()].forEach(remove))

const track = child =>
  child.once('spawn', () => {
    singletonDirs.set(child)
    child.prependOnceListener('exit', () => remove(child))
  })

// A launch that times out never exposes its process, so the process is taken
// from Node.js when it is created.
channel('child_process').subscribe(({ process: child }) => {
  if (launching.getStore()) track(child)
})

/**
 * Chrome keeps its singleton socket in a temp folder that it removes only when
 * it quits by itself. Runs `launch` and removes the folder of any Chrome it
 * starts, however that Chrome ends.
 *
 * The folder is located when the launch settles, because a Chrome that hangs
 * while quitting has already deleted the links to it, and again on exit,
 * because a launch can time out before Chrome creates them.
 */
module.exports = launch => {
  const launched = launching.run(true, launch)
  launched.then(locateAll, locateAll)
  return launched
}
