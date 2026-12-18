#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const SKIPPED_TEST_PREFIXES = ['chore(release):', 'docs:', 'ci:']
export const CONTRIBUTORS_SUBJECT = 'build: contributors'

const runSkipsTests = subject =>
  subject === CONTRIBUTORS_SUBJECT ||
  SKIPPED_TEST_PREFIXES.some(prefix => subject.startsWith(prefix))

export const awaitingTests = subjects => subjects.filter(subject => !runSkipsTests(subject))

const newerSubjects = (testedSha, cwd) =>
  execFileSync('git', ['log', '--format=%s', `${testedSha}..HEAD`], { cwd, encoding: 'utf8' })
    .split('\n')
    .filter(Boolean)

export const releaseGate = (testedSha, cwd = process.cwd()) => {
  const pending = awaitingTests(newerSubjects(testedSha, cwd))
  return { release: pending.length === 0, pending }
}

const main = ([testedSha]) => {
  if (!testedSha) throw new Error('usage: release-gate.mjs <tested commit sha>')
  const { release, pending } = releaseGate(testedSha)
  if (!release) {
    console.log(
      `::notice::Not releasing ${testedSha}: ${pending.length} newer commit(s) on master are still to be tested, and the run of the newest releases them. Newest: ${pending[0]}`
    )
  }
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `release=${release}\n`)
  else console.log(`release=${release}`)
}

const isEntry = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href

if (isEntry) main(process.argv.slice(2))
