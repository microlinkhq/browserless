import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import test from 'node:test'

const root = new URL('../', import.meta.url)

const jobs = JSON.parse(
  execFileSync(process.execPath, ['.github/workflows/get-matrix.mjs'], { cwd: root })
).package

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

test('both workflows run the script of the job', () => {
  for (const workflow of ['main', 'pull_request']) {
    const source = readFileSync(new URL(`.github/workflows/${workflow}.yml`, root), 'utf8')
    assert.match(source, /exec c8 pnpm run "\$\{\{ matrix\.package\.script \}\}"/)
    assert.match(source, /name: Test \$\{\{ matrix\.package\.job \}\}/)
  }
})
