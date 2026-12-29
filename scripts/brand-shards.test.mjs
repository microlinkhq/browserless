import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import test from 'node:test'

const brand = fileURLToPath(new URL('../packages/brand/', import.meta.url))
const manifest = JSON.parse(readFileSync(join(brand, 'package.json'), 'utf8'))

const SUITE_FILES = [
  'src/nested.test.js',
  'test.js',
  'test/index.js',
  'test/page/nested.js',
  'test/unit.js'
]

const STUB = `const { relative } = require('node:path')
const test = require('ava').default
const { BRAND_TRANSPORT = 'pipe', BRAND_CLOCK = 'on' } = process.env
test(\`[\${relative(process.cwd(), __filename)} \${BRAND_TRANSPORT} \${BRAND_CLOCK}]\`, t => t.pass())
`

const createSuite = () => {
  const cwd = mkdtempSync(join(tmpdir(), 'brand-shards-'))
  symlinkSync(join(brand, 'node_modules'), join(cwd, 'node_modules'))
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ name: 'suite', ava: manifest.ava }))
  for (const file of SUITE_FILES) {
    mkdirSync(dirname(join(cwd, file)), { recursive: true })
    writeFileSync(join(cwd, file), STUB)
  }
  return cwd
}

const executions = async (script, cwd) => {
  const { BRAND_TRANSPORT, BRAND_CLOCK, ...env } = process.env
  env.PATH = `${join(brand, 'node_modules/.bin')}:${env.PATH}`
  const { stdout } = await promisify(execFile)('sh', ['-c', `${script} --tap`], { cwd, env })
  return Array.from(stdout.matchAll(/^ok .*\[(.+)\]$/gm), ([, execution]) => execution)
}

test('the shards run every test file once, plus the two reruns of the browser suite', async t => {
  const cwd = createSuite()
  t.after(() => rmSync(cwd, { recursive: true, force: true }))

  const shards = Object.entries(manifest.scripts).filter(([name]) => name.startsWith('shard:'))
  const runs = await Promise.all(shards.map(([, script]) => executions(script, cwd)))

  assert.deepEqual(
    runs.flat().sort(),
    [
      ...SUITE_FILES.map(file => `${file} pipe on`),
      'test/index.js pipe off',
      'test/index.js websocket on'
    ].sort()
  )
})
