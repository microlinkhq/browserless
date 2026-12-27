import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const installScript = join(root, '.github/workflows/install.sh')

const canvasDirectory = readdirSync(join(root, 'node_modules/.pnpm'))
  .filter(name => name.startsWith('canvas@'))
  .map(name => join(root, 'node_modules/.pnpm', name, 'node_modules/canvas'))
  .find(directory => existsSync(join(directory, 'Readme.md')) && existsSync(join(directory, 'binding.gyp')))

if (!canvasDirectory) throw new Error('canvas is not installed')

const requiredPackages = () => {
  const readme = readFileSync(join(canvasDirectory, 'Readme.md'), 'utf8')
  const ubuntu = readme.split('\n').find(line => line.startsWith('Ubuntu | '))
  const packages = ubuntu.match(/apt-get install ([^`]+)/)[1].trim().split(/\s+/)
  const gyp = readFileSync(join(canvasDirectory, 'binding.gyp'), 'utf8')
  if (gyp.includes('pkg-config ')) packages.push('pkg-config')
  if (gyp.includes('pkg-config pixman-1 ')) packages.push('libpixman-1-dev')
  return packages
}

const runInstall = (env = {}, script = installScript) => {
  const directory = mkdtempSync(join(tmpdir(), 'install-sh-'))
  const log = join(directory, 'log')
  writeFileSync(log, '')
  const write = (name, body) => {
    const path = join(directory, name)
    writeFileSync(path, `#!/bin/sh\n${body}`)
    chmodSync(path, 0o755)
  }
  write('pnpm', `
echo "pnpm $*" >> "$LOG"
[ "$1" = install ] && [ "$#" -eq 1 ] || exit 127
if [ -n "\${PNPM_FAILS:-}" ]; then
  count=0
  [ -f "$LOG.count" ] && count=$(cat "$LOG.count")
  count=$((count + 1))
  echo "$count" > "$LOG.count"
  [ "$count" -gt "$PNPM_FAILS" ] || exit 1
fi
exit 0
`)
  write('sudo', `
[ "$1" = apt-get ] || exit 127
echo "sudo $*" >> "$LOG"
exec "$@"
`)
  write('apt-get', `
echo "apt-get $*" >> "$LOG"
if [ "$1" = update ] && [ "$#" -eq 1 ]; then
  [ -z "\${APT_UPDATE_FAIL:-}" ] || exit 1
  exit 0
fi
if [ "$1" = install ]; then
  [ -z "\${APT_INSTALL_FAIL:-}" ] || exit 1
  exit 0
fi
exit 127
`)
  const result = spawnSync('/bin/sh', [script], {
    env: { PATH: `${directory}:/usr/bin:/bin`, LOG: log, ...env },
    encoding: 'utf8'
  })
  const output = readFileSync(log, 'utf8')
  rmSync(directory, { recursive: true, force: true })
  return { status: result.status, log: output }
}

const lines = log => log.trim().split('\n').filter(Boolean)

test('a successful pnpm install does not install system packages', () => {
  const result = runInstall()
  assert.equal(result.status, 0)
  assert.deepEqual(lines(result.log), ['pnpm install'])
})

test('a failed pnpm install installs the canvas build packages and retries', () => {
  const result = runInstall({ PNPM_FAILS: '1' })
  assert.equal(result.status, 0)
  const output = lines(result.log)
  assert.deepEqual(output.filter(line => line.startsWith('pnpm ')), ['pnpm install', 'pnpm install'])
  assert.ok(output.includes('sudo apt-get update'))
  const install = output.find(line => line.startsWith('sudo apt-get install '))
  const args = install.split(/\s+/)
  assert.ok(args.includes('-y'))
  assert.ok(args.includes('--no-install-recommends'))
  for (const name of requiredPackages()) assert.ok(args.includes(name), name)
})

test('a failed retry fails the script', () => {
  const result = runInstall({ PNPM_FAILS: '2' })
  assert.notEqual(result.status, 0)
  assert.deepEqual(lines(result.log).filter(line => line.startsWith('pnpm ')), ['pnpm install', 'pnpm install'])
})

test('a failed apt-get update fails the script before the retry', () => {
  const result = runInstall({ PNPM_FAILS: '1', APT_UPDATE_FAIL: '1' })
  assert.notEqual(result.status, 0)
  assert.equal(result.log.includes('apt-get install'), false)
  assert.deepEqual(lines(result.log).filter(line => line.startsWith('pnpm ')), ['pnpm install'])
})

test('a failed apt-get install fails the script before the retry', () => {
  const result = runInstall({ PNPM_FAILS: '1', APT_INSTALL_FAIL: '1' })
  assert.notEqual(result.status, 0)
  assert.deepEqual(lines(result.log).filter(line => line.startsWith('pnpm ')), ['pnpm install'])
})

test('an unset package list aborts instead of installing nothing', () => {
  const directory = mkdtempSync(join(tmpdir(), 'install-sh-'))
  const script = join(directory, 'install.sh')
  writeFileSync(script, readFileSync(installScript, 'utf8').replace(/^CANVAS_BUILD_DEPS=.*\n/m, ''))
  const result = runInstall({ PNPM_FAILS: '1' }, script)
  rmSync(directory, { recursive: true, force: true })
  assert.notEqual(result.status, 0)
  assert.equal(result.log.includes('apt-get install'), false)
  assert.deepEqual(lines(result.log).filter(line => line.startsWith('pnpm ')), ['pnpm install'])
})

test('every workflow that sets up pnpm installs through the fallback script', () => {
  const workflows = readdirSync(join(root, '.github/workflows')).filter(name => name.endsWith('.yml'))
  assert.ok(workflows.includes('main.yml'))
  assert.ok(workflows.includes('pull_request.yml'))
  for (const name of workflows) {
    const source = readFileSync(join(root, '.github/workflows', name), 'utf8')
    const setups = source.split('\n').filter(line => line.includes('pnpm/action-setup')).length
    const installs = source.split('\n').filter(line => line.includes('sh .github/workflows/install.sh')).length
    assert.equal(setups, installs, name)
  }
})

test('a production install can build the adblock engine', () => {
  const readManifest = path => JSON.parse(readFileSync(join(root, path), 'utf8'))
  const workspace = readManifest('package.json')
  const goto = readManifest('packages/goto/package.json')
  assert.equal(workspace.scripts.postinstall, 'pnpm --filter @browserless/goto run prepack')
  assert.equal(workspace.dependencies.got, goto.devDependencies.got)
})
