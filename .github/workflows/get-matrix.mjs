import { readdir, readFile } from 'fs/promises'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))

const SHARD_PREFIX = 'shard:'

const packages = []

const packagesPath = join(__dirname, '../../packages')

for (const packagePath of await readdir(packagesPath)) {
  const pkg = join(packagesPath, packagePath, 'package.json')
  const { name, scripts } = JSON.parse(await readFile(pkg))
  if (!scripts?.test || scripts.test === 'exit 0') continue
  const filter = `./packages/${packagePath}`
  const shards = Object.keys(scripts).filter(script => script.startsWith(SHARD_PREFIX))
  if (shards.length === 0) packages.push({ name, filter, script: 'test', job: name })
  for (const script of shards) {
    packages.push({ name, filter, script, job: `${name} (${script.slice(SHARD_PREFIX.length)})` })
  }
}

console.log(JSON.stringify({ package: packages }))
