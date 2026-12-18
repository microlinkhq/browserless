import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

import {
  CONTRIBUTORS_SUBJECT,
  SKIPPED_TEST_PREFIXES,
  awaitingTests,
  releaseGate
} from './release-gate.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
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
  for (const subject of subjects) git('commit', '-q', '--allow-empty', '-m', subject)
  return { cwd, tested }
}

test('the prefixes match the ones the test job skips', () => {
  const skipped = [...jobBlock('test').matchAll(/startsWith\(github\.event\.head_commit\.message, '([^']+)'\)/g)]
    .map(([, prefix]) => prefix)
  assert.deepEqual(skipped.sort(), [...SKIPPED_TEST_PREFIXES].sort())
})

test('the contributors subject is the one whose run skips the contributors job and so the tests', () => {
  assert.match(jobBlock('contributors'), new RegExp(`message != '${CONTRIBUTORS_SUBJECT}'`))
  assert.match(jobBlock('test'), /needs: \[contributors, matrix\]/)
})

test('the release job is the only one serialized, and it runs the gate before releasing', () => {
  assert.doesNotMatch(workflow.slice(0, workflow.indexOf('\njobs:')), /concurrency:/)
  const release = jobBlock('release')
  assert.match(release, /concurrency:\n\s+group: release-\$\{\{ github\.ref \}\}\n\s+cancel-in-progress: false/)
  assert.match(release, /node scripts\/release-gate\.mjs \$\{\{ github\.sha \}\}/)
  assert.match(release, /if: steps\.gate\.outputs\.release == 'true'\n\s+env:[\s\S]*pnpm run release/)
  assert.ok(release.indexOf('git pull origin master') < release.indexOf('release-gate.mjs'))
})

test('commits whose own run skips the tests do not hold a release back', () => {
  assert.deepEqual(
    awaitingTests([
      'chore(release): v17.1.2',
      'docs: fix a typo',
      'ci: retry the install',
      CONTRIBUTORS_SUBJECT
    ]),
    []
  )
})

test('any other newer commit holds the release for its own run', () => {
  assert.deepEqual(
    awaitingTests(['fix(brand): a fix', 'build: contributors list', 'docs(readme): scoped', 'test: a test']),
    ['fix(brand): a fix', 'build: contributors list', 'docs(readme): scoped', 'test: a test']
  )
})

for (const [name, subjects, expected] of [
  ['the tested commit is still the newest', [], { release: true, pending: [] }],
  [
    'only commits that skip tests landed after it',
    ['chore(release): v1.0.1', CONTRIBUTORS_SUBJECT],
    { release: true, pending: [] }
  ],
  [
    'a commit that its own run tests landed after it',
    ['test(brand): a test', 'ci: tweak'],
    { release: false, pending: ['test(brand): a test'] }
  ]
]) {
  test(`release gate in a real repository: ${name}`, t => {
    const { cwd, tested } = repoWith(subjects)
    t.after(() => rmSync(cwd, { recursive: true, force: true }))
    assert.deepEqual(releaseGate(tested, cwd), expected)
  })
}
