import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PackageGraph, Project, collectPackages, getPackagesForOption } from '@lerna-lite/core'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const FORCE_PUBLISH = '--force-publish'
const PUBLISHED_DEPENDENCY_FIELDS = ['dependencies', 'optionalDependencies', 'peerDependencies']

const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/
const WORKSPACE_EXACT_RANGES = ['', '*']

const isPin = spec => {
  const range = spec.replace(/^workspace:/, '')
  return WORKSPACE_EXACT_RANGES.includes(range) || EXACT_VERSION.test(range)
}

const PUBLIC_ACCESS = 'public'

const isScoped = name => name.startsWith('@')

export const findPrivateScopes = graph =>
  [...graph.values()]
    .map(node => node.pkg)
    .filter(pkg => !pkg.private && isScoped(pkg.name) && pkg.get('publishConfig')?.access !== PUBLIC_ACCESS)
    .map(pkg => `${pkg.name} has no publishConfig.access "${PUBLIC_ACCESS}", so its first publish fails with E402`)

const isFlag = arg => arg === undefined || arg.startsWith('-')

export const forcePublishOf = releaseScript => {
  const args = releaseScript.trim().split(/\s+/)
  const index = args.findIndex(arg => arg === FORCE_PUBLISH || arg.startsWith(`${FORCE_PUBLISH}=`))
  if (index === -1) return undefined
  const [, names] = args[index].split('=')
  if (names) return names
  const next = args[index + 1]
  return isFlag(next) ? true : next
}

export const loadPackageGraph = async root =>
  new PackageGraph(await new Project(root).getPackages(), 'allDependencies', 'auto')

const releasedPackages = (graph, forced, changed) =>
  new Set(
    collectPackages(graph, {
      isCandidate: (_, name) => name === changed || forced.has('*') || forced.has(name)
    }).map(node => node.name)
  )

const publishedPinners = (graph, name) =>
  [...graph.get(name).localDependents.values()].filter(
    dependent =>
      !dependent.pkg.private &&
      PUBLISHED_DEPENDENCY_FIELDS.some(field => {
        const spec = dependent.pkg[field]?.[name]
        return spec !== undefined && isPin(spec)
      })
  )

export const findStalePins = (graph, forcePublish) => {
  const forced = getPackagesForOption(forcePublish)
  const stalePins = new Set()

  for (const changed of graph.keys()) {
    const released = releasedPackages(graph, forced, changed)
    for (const name of released) {
      for (const pinner of publishedPinners(graph, name)) {
        if (!released.has(pinner.name)) {
          stalePins.add(`a release of ${changed} bumps ${name} but not ${pinner.name}, which pins it`)
        }
      }
    }
  }

  return [...stalePins]
}

const main = async root => {
  const { scripts } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const graph = await loadPackageGraph(root)
  const stalePins = findStalePins(graph, forcePublishOf(scripts.release))
  const privateScopes = findPrivateScopes(graph)

  if (privateScopes.length > 0) {
    console.error(privateScopes.join('\n'))
    process.exit(1)
  }

  if (stalePins.length > 0) {
    console.error(stalePins.join('\n'))
    console.error(
      `\n${stalePins.length} release(s) would publish a package that pins an older version of another`
    )
    process.exit(1)
  }

  console.log(`release bumps every dependent (${graph.size} packages)`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv[2] ?? ROOT)
