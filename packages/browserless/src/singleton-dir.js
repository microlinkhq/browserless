'use strict'

const { readlinkSync, rmdirSync, unlinkSync } = require('fs')
const path = require('path')

const USER_DATA_DIR_FLAG = '--user-data-dir='
const SINGLETON_FILES = ['SingletonSocket', 'SingletonCookie']

const pendingDirs = new Set()

const attempt = fn => {
  try {
    return fn()
  } catch {}
}

const singletonDirOf = ({ spawnargs = [] }) => {
  const flag = spawnargs.find(arg => arg.startsWith(USER_DATA_DIR_FLAG))
  if (flag === undefined) return
  const userDataDir = flag.slice(USER_DATA_DIR_FLAG.length)
  const socket = attempt(() => readlinkSync(path.join(userDataDir, SINGLETON_FILES[0])))
  return socket && path.dirname(socket)
}

const remove = dir => {
  for (const file of SINGLETON_FILES) attempt(() => unlinkSync(path.join(dir, file)))
  attempt(() => rmdirSync(dir))
  pendingDirs.delete(dir)
}

process.on('exit', () => pendingDirs.forEach(remove))

// Chrome removes this folder only when it quits by itself, not when it is killed.
const removeSingletonDirOnExit = child => {
  const dir = child && singletonDirOf(child)
  if (!dir) return
  pendingDirs.add(dir)
  child.once('exit', () => remove(dir))
}

module.exports = removeSingletonDirOnExit
