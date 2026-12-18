import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath, pathToFileURL } from 'node:url'

import {
  CONTRIBUTORS_MESSAGE,
  SKIPPED_TEST_PREFIXES,
  awaitingTests,
  releaseGate
} from './release-gate.mjs'

const scripts = dirname(fileURLToPath(import.meta.url))
const cli = join(scripts, 'release-gate.mjs')
const root = join(scripts, '..')
const workflow = readFileSync(join(root, '.github/workflows/main.yml'), 'utf8')

const jobBlock = name => {
  const start = workflow.indexOf(`\n  ${name}:\n`)
  const next = workflow.slice(start + 1).search(/\n {2}[a-z]+:\n/)
  return workflow.slice(start, next === -1 ? undefined : start + 1 + next)
}

const repoWith = subjects => {
  const cwd = mkdtempSync(join(tmpdir(), 'release-gate-'))
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'master')
  git('config', 'user.email', 'gate@example.com')
  git('config', 'user.name', 'gate')
  git('config', 'commit.gpgsign', 'false')
  git('commit', '-q', '--allow-empty', '-m', 'fix: the tested commit')
  const tested = git('rev-parse', 'HEAD')
  for (const subject of subjects) git('commit', '-q', '--allow-empty', '--allow-empty-message', '--cleanup=verbatim', '-m', subject)
  return { cwd, tested }
}

test('the prefixes match the ones the test job skips', () => {
  const skipped = [...jobBlock('test').matchAll(/startsWith\(github\.event\.head_commit\.message, '([^']+)'\)/g)]
    .map(([, prefix]) => prefix)
  assert.deepEqual(skipped.sort(), [...SKIPPED_TEST_PREFIXES].sort())
})

test('the contributors message is the one whose run skips the contributors job and so the tests', () => {
  assert.match(jobBlock('contributors'), new RegExp(`message != '${CONTRIBUTORS_MESSAGE}'`))
  assert.match(jobBlock('test'), /needs: \[contributors, matrix\]/)
})

test('a rejected contributors push does not skip the tests of that commit', () => {
  assert.match(jobBlock('contributors'), /name: Push changes\n\s+continue-on-error: true\n/)
})

const SERIALIZED =
  /concurrency:\n\s+group: release-\$\{\{ github\.ref \}\}\n\s+cancel-in-progress: false\n\s+queue: max\n/

test('the jobs that write to master share one queue, and nothing else is serialized', () => {
  assert.doesNotMatch(workflow.slice(0, workflow.indexOf('\njobs:')), /concurrency:/)
  assert.match(jobBlock('contributors'), SERIALIZED)
  assert.match(jobBlock('release'), SERIALIZED)
  assert.equal(workflow.match(/concurrency:/g).length, 2)
})

test('a held release can be run by hand, and only master releases', () => {
  assert.match(workflow.slice(0, workflow.indexOf('\njobs:')), /\n {2}workflow_dispatch:\n/)
  assert.match(jobBlock('release'), /\n {4}if: github\.ref == 'refs\/heads\/master'\n/)
})

test('the release job runs the gate before releasing', () => {
  const release = jobBlock('release')
  assert.match(release, /name: Release gate\n\s+id: gate\n/)
  assert.match(release, /node scripts\/release-gate\.mjs \$\{\{ github\.sha \}\}/)
  assert.match(release, /if: steps\.gate\.outputs\.release == 'true'\n\s+env:[\s\S]*pnpm run release/)
  assert.ok(release.indexOf('git pull origin master') < release.indexOf('release-gate.mjs'))
})

for (const message of [
  'chore(release): v17.1.2',
  'docs: fix a typo',
  'Docs: fix a typo',
  'ci: retry the install',
  'CI: retry the install',
  'docs: a subject\n\nwith a body',
  CONTRIBUTORS_MESSAGE,
  'Build: Contributors',
  'fix: a fix [skip ci]',
  'fix: a fix [ci skip]',
  'fix: a fix [no ci]',
  'fix: a fix [skip actions]',
  'fix: a fix [actions skip]',
  'fix: a fix\n\nbody\n\n[skip ci]',
  'fix: a fix\n\n\nskip-checks: true',
  'fix: a fix\n\n\nco-authored-by: a <a@b.c>\nskip-checks:true'
]) {
  test(`does not hold a release back: ${JSON.stringify(message)}`, () => {
    assert.deepEqual(awaitingTests([message]), [])
  })
}

for (const message of [
  'fix(brand): a fix',
  'test: a test',
  'docs(readme): scoped',
  'build: contributors list',
  'build: contributors\n\nwith a body',
  'fix: mentions ci: and docs: later',
  'fix: a fix\n\nskip-checks: true',
  'fix: a fix\n\n\nskip-checks: false',
  'fix: a fix\n\n\nskip-checks: true\n\nmore body',
  ''
]) {
  test(`holds the release for its own run: ${JSON.stringify(message)}`, () => {
    assert.deepEqual(awaitingTests([message]), [message])
  })
}

for (const message of ['fix: a fix [skip ci]', 'fix: a fix\n\n\nskip-checks: true']) {
  test(`holds a buried commit that only skips the workflow: ${JSON.stringify(message)}`, () => {
    assert.deepEqual(awaitingTests(['docs: newest', message]), [message])
  })
}

for (const [name, subjects, expected] of [
  ['the tested commit is still the newest', [], { release: true, pending: [] }],
  [
    'only commits that skip tests landed after it',
    ['chore(release): v1.0.1', CONTRIBUTORS_MESSAGE],
    { release: true, pending: [] }
  ],
  [
    'a commit that its own run tests landed after it',
    ['test(brand): a test', 'ci: tweak'],
    { release: false, pending: ['test(brand): a test'] }
  ],
  [
    'a body keeps the contributors subject from skipping',
    ['build: contributors\n\nwith a body'],
    { release: false, pending: ['build: contributors'] }
  ],
  [
    'the newest commit skips the workflow with a trailer',
    ['fix: a fix\n\n\nskip-checks: true'],
    { release: true, pending: [] }
  ],
  [
    'a commit under the newest one is held even with a skip marker',
    ['fix: buried [skip ci]', 'docs: newest'],
    { release: false, pending: ['fix: buried [skip ci]'] }
  ],
  [
    'a commit without a message landed after it',
    [''],
    { release: false, pending: [''] }
  ]
]) {
  test(`release gate in a real repository: ${name}`, t => {
    const { cwd, tested } = repoWith(subjects)
    t.after(() => rmSync(cwd, { recursive: true, force: true }))
    assert.deepEqual(releaseGate(tested, cwd), expected)
  })
}

const runCli = (args, { cwd, output }) =>
  spawnSync(process.execPath, args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, GITHUB_OUTPUT: output }
  })

for (const [name, subjects, release, notice] of [
  ['releases the newest commit', [], true, /^$/],
  [
    'holds and names the newest pending commit',
    ['fix: older', 'fix: newest'],
    false,
    /^::notice::Not releasing [0-9a-f]{40}: 2 newer commit\(s\).*Newest: fix: newest\n$/
  ]
]) {
  test(`cli ${name}, writing the step output`, t => {
    const { cwd, tested } = repoWith(subjects)
    t.after(() => rmSync(cwd, { recursive: true, force: true }))
    const output = join(cwd, 'output')
    const { status, stdout } = runCli([cli, tested], { cwd, output })
    assert.equal(status, 0)
    assert.match(stdout, notice)
    assert.equal(readFileSync(output, 'utf8'), `release=${release}\n`)
  })
}

test('cli prints the verdict outside GitHub Actions', t => {
  const { cwd, tested } = repoWith([])
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  assert.equal(runCli([cli, tested], { cwd, output: '' }).stdout, 'release=true\n')
})

test('cli refuses to run without the tested sha', () => {
  const { status, stderr } = runCli([cli], { cwd: root, output: '' })
  assert.equal(status, 1)
  assert.match(stderr, /usage: release-gate\.mjs <tested commit sha>/)
})

test('importing the gate runs nothing', () => {
  const code = `import(${JSON.stringify(pathToFileURL(cli).href)})`
  const { status, stdout, stderr } = runCli(['-e', code], { cwd: root, output: '' })
  assert.deepEqual({ status, stdout, stderr }, { status: 0, stdout: '', stderr: '' })
})
