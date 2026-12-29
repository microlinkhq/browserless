import { execFileSync } from 'node:child_process'
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import test from 'node:test'

const root = new URL('../', import.meta.url)

const matrixOf = cwd =>
  JSON.parse(execFileSync(process.execPath, ['.github/workflows/get-matrix.mjs'], { cwd })).package

const jobs = matrixOf(root)

const manifests = readdirSync(new URL('packages/', root)).map(directory =>
  JSON.parse(readFileSync(new URL(`packages/${directory}/package.json`, root), 'utf8'))
)

const jobsOf = name => jobs.filter(job => job.name === name)

test('a package without shards keeps the job name the branch rules require', () => {
  assert.deepEqual(jobsOf('browserless'), [
    { name: 'browserless', filter: './packages/browserless', script: 'test', job: 'browserless' }
  ])
})

test('a package with shards gets one job for each of them, and none for the whole suite', () => {
  assert.deepEqual(
    jobsOf('@browserless/brand').map(({ job, script }) => [job, script]),
    [
      ['@browserless/brand (clock-off)', 'shard:clock-off'],
      ['@browserless/brand (index)', 'shard:index'],
      ['@browserless/brand (units)', 'shard:units'],
      ['@browserless/brand (websocket)', 'shard:websocket']
    ]
  )
})

test('every job has its own name', () => {
  assert.equal(new Set(jobs.map(({ job }) => job)).size, jobs.length)
})

test('a package without a test suite gets no job', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'get-matrix-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  cpSync(
    new URL('.github/workflows/get-matrix.mjs', root),
    join(cwd, '.github/workflows/get-matrix.mjs')
  )

  const fixtures = {
    'no-scripts': {},
    'no-test': { scripts: { build: 'tsc' } },
    'empty-test': { scripts: { test: 'exit 0' } },
    tested: { scripts: { test: 'ava' } }
  }
  for (const [name, manifest] of Object.entries(fixtures)) {
    mkdirSync(join(cwd, 'packages', name), { recursive: true })
    writeFileSync(
      join(cwd, 'packages', name, 'package.json'),
      JSON.stringify({ name, ...manifest })
    )
  }

  assert.deepEqual(
    matrixOf(cwd).map(({ job }) => job),
    ['tested']
  )
})

test('a package with shards runs all of them, and nothing else, as its test script', () => {
  const sharded = manifests.filter(({ scripts }) =>
    Object.keys(scripts ?? {}).some(script => script.startsWith('shard:'))
  )
  assert.notEqual(sharded.length, 0)
  for (const { name, scripts } of sharded) {
    assert.equal(scripts.test, 'pnpm run --sequential "/^shard:/"', name)
    assert.equal(scripts.pretest ?? scripts.posttest, undefined, name)
  }
})

test('both workflows run the script of the job', () => {
  for (const workflow of ['main', 'pull_request']) {
    const source = readFileSync(new URL(`.github/workflows/${workflow}.yml`, root), 'utf8')
    assert.match(source, /exec c8 pnpm run "\$\{\{ matrix\.package\.script \}\}"/)
    assert.match(source, /name: Test \$\{\{ matrix\.package\.job \}\}/)
    assert.match(source, /flag-name: \$\{\{ matrix\.package\.job \}\}/)
  }
})
