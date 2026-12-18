#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const SKIPPED_TEST_PREFIXES = ['chore(release):', 'docs:', 'ci:']
export const CONTRIBUTORS_MESSAGE = 'build: contributors'
const SKIP_WORKFLOW_MARKERS = [
  '[skip ci]',
  '[ci skip]',
  '[no ci]',
  '[skip actions]',
  '[actions skip]'
]
const SKIP_CHECKS_TRAILER = /\n\n\n(?:[\w-]+:.*\n)*skip-checks: ?true$/

const testJobSkips = message => {
  const caseless = message.toLowerCase()
  return (
    caseless === CONTRIBUTORS_MESSAGE ||
    SKIPPED_TEST_PREFIXES.some(prefix => caseless.startsWith(prefix))
  )
}

const skipsWorkflow = message =>
  SKIP_WORKFLOW_MARKERS.some(marker => message.includes(marker)) ||
  SKIP_CHECKS_TRAILER.test(message)

export const awaitingTests = newestFirst =>
  newestFirst.filter(
    (message, index) => !testJobSkips(message) && !(index === 0 && skipsWorkflow(message))
  )

const newerMessages = (testedSha, cwd) =>
  execFileSync('git', ['log', '-z', '--format=%B', `${testedSha}..HEAD`], { cwd, encoding: 'utf8' })
    .split('\0')
    .slice(0, -1)
    .map(message => message.trimEnd())

export const releaseGate = (testedSha, cwd = process.cwd()) => {
  const pending = awaitingTests(newerMessages(testedSha, cwd)).map(
    message => message.split('\n')[0]
  )
  return { release: pending.length === 0, pending }
}

const main = ([testedSha]) => {
  if (!testedSha) throw new Error('usage: release-gate.mjs <tested commit sha>')
  const { release, pending } = releaseGate(testedSha)
  if (!release) {
    console.log(
      `::notice::Not releasing ${testedSha}: ${pending.length} newer commit(s) on master were not tested by this run, so a later tested run releases them. Newest: ${pending[0]}`
    )
  }
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `release=${release}\n`)
  else console.log(`release=${release}`)
}

const isEntry = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href

if (isEntry) main(process.argv.slice(2))
