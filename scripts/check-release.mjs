import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PackageGraph, Project, collectPackages, getPackagesForOption } from '@lerna-lite/core'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const FORCE_PUBLISH = /--force-publish(?:=(?<names>\S+))?(?=\s|$)/

export const forcePublishOf = releaseScript => {
  const match = releaseScript.match(FORCE_PUBLISH)
  if (!match) return undefined
  return match.groups.names ?? true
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
    dependent => !dependent.pkg.private && name in (dependent.pkg.dependencies ?? {})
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
