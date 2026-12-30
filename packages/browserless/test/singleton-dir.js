'use strict'

const {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync
} = require('fs')
const { withOfflineArgs } = require('@browserless/test/offline')
const { setTimeout: delay } = require('timers/promises')
const { spawnSync } = require('child_process')
const { EventEmitter } = require('events')
const { default: test } = require('ava')
const { tmpdir } = require('os')
const path = require('path')

const removeSingletonDirOnExit = require('../src/singleton-dir')
const driver = require('../src/driver')

const WAIT_STEP = 50
const WAIT_LIMIT = 10_000

const userDataDirOf = browser =>
  browser
    .process()
    .spawnargs.find(arg => arg.startsWith('--user-data-dir='))
    .split('=')[1]

const singletonDirOf = browser =>
  path.dirname(readlinkSync(path.join(userDataDirOf(browser), 'SingletonSocket')))

const isGone = async dir => {
  for (let waited = 0; waited < WAIT_LIMIT && existsSync(dir); waited += WAIT_STEP) { await delay(WAIT_STEP) }
  return !existsSync(dir)
}

const createFakeChrome = (t, files) => {
  const root = mkdtempSync(path.join(tmpdir(), 'singleton-dir-'))
  t.teardown(() => rmSync(root, { recursive: true, force: true }))
  const profile = path.join(root, 'profile')
  const dir = path.join(root, 'chrome')
  mkdirSync(profile)
  mkdirSync(dir)
  for (const file of files) writeFileSync(path.join(dir, file), '')
  symlinkSync(path.join(dir, 'SingletonSocket'), path.join(profile, 'SingletonSocket'))
  const child = Object.assign(new EventEmitter(), { spawnargs: [`--user-data-dir=${profile}`] })
  return { child, dir }
}

for (const [how, stop] of [
  ['killed by a forced close', browser => driver.close(browser, { force: true })],
  ['killed by a signal', browser => browser.process().kill('SIGKILL')],
  ['closed', browser => driver.close(browser)]
]) {
  test(`a browser ${how} leaves no temp folder`, async t => {
    const browser = await driver.spawn(withOfflineArgs())
    const dir = singletonDirOf(browser)
    t.true(existsSync(dir))

    await stop(browser)

    t.true(await isGone(dir))
  })
}

test('a process that exits with its browser open leaves no temp folder', async t => {
  const script = `
    const { withOfflineArgs } = require('@browserless/test/offline')
    const { readlinkSync } = require('fs')
    const driver = require('./src/driver')
    driver.spawn(withOfflineArgs()).then(browser => {
      const profile = browser.process().spawnargs.find(arg => arg.startsWith('--user-data-dir=')).split('=')[1]
      process.stdout.write(readlinkSync(profile + '/SingletonSocket'), () => process.exit(0))
    })
  `
  const { stdout } = spawnSync(process.execPath, ['-e', script], {
    cwd: path.join(__dirname, '..'),
    encoding: 'utf8'
  })

  t.is(path.basename(stdout), 'SingletonSocket')
  t.true(await isGone(path.dirname(stdout)))
})

test('the folder stays while its browser runs', t => {
  const { child, dir } = createFakeChrome(t, ['SingletonSocket', 'SingletonCookie'])

  removeSingletonDirOnExit(child)
  t.true(existsSync(path.join(dir, 'SingletonSocket')))

  child.emit('exit')
  t.false(existsSync(dir))
})

test('a folder that holds anything else is kept', t => {
  const { child, dir } = createFakeChrome(t, ['SingletonSocket', 'notes.txt'])

  removeSingletonDirOnExit(child)
  child.emit('exit')

  t.true(existsSync(path.join(dir, 'notes.txt')))
})

test('a browser without a process or a profile is ignored', t => {
  t.notThrows(() => removeSingletonDirOnExit(null))
  t.notThrows(() => removeSingletonDirOnExit({}))
  t.notThrows(() => removeSingletonDirOnExit({ spawnargs: ['--user-data-dir=/does/not/exist'] }))
})
