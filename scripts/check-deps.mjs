import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { builtinModules } from 'node:module'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PACKAGES_DIR = join(ROOT, 'packages')
const SCANNED_DIRECTORIES = ['src', 'test', 'scripts', 'examples', 'benchmarks', 'extension']
const DEPENDENCY_FIELDS = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies'
]
const SOURCE_FILE = /\.[cm]?js$/
const IGNORED_DIRECTORIES = new Set(['node_modules', 'dist', 'build', 'snapshots', 'vendor'])

const ALLOWED_UNDECLARED = {
  benchmark: {
    'puppeteer-firefox': 'required by src/index.js for the Firefox run; tracked in #1094'
  }
}

const REQUIRE_CALL = /\brequire(?:\.resolve)?\(\s*(['"])([^'"\n]+)\1\s*\)/g
const IMPORT_FROM = /^[ \t]*(?:import|export)\b[^'"`;]*?\bfrom\s*(['"])([^'"\n]+)\1/gm
const IMPORT_SIDE_EFFECT = /^[ \t]*import\s*(['"])([^'"\n]+)\1/gm
const DYNAMIC_IMPORT = /\bimport\(\s*(['"])([^'"\n]+)\1\s*\)/g
const SPECIFIER_PATTERNS = [REQUIRE_CALL, IMPORT_FROM, IMPORT_SIDE_EFFECT, DYNAMIC_IMPORT]

const BUILTINS = new Set(builtinModules)

const listRootSourceFiles = directory =>
  readdirSync(directory, { withFileTypes: true })
    .filter(entry => entry.isFile() && SOURCE_FILE.test(entry.name))
    .map(entry => join(directory, entry.name))

const listPackageSourceFiles = directory => [
  ...listRootSourceFiles(directory),
  ...SCANNED_DIRECTORIES.flatMap(scanned => listSourceFiles(join(directory, scanned)))
]

const listSourceFiles = directory => {
  if (!existsSync(directory)) return []
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) return IGNORED_DIRECTORIES.has(entry.name) ? [] : listSourceFiles(path)
    return SOURCE_FILE.test(entry.name) ? [path] : []
  })
}

const specifiersOf = source =>
  SPECIFIER_PATTERNS.flatMap(pattern => [...source.matchAll(pattern)].map(match => match[2]))

const packageNameOf = specifier =>
  specifier.startsWith('@') ? specifier.split('/').slice(0, 2).join('/') : specifier.split('/')[0]

const isBuiltin = specifier =>
  specifier.startsWith('node:') || BUILTINS.has(specifier.split('/')[0])

const isRelative = specifier => specifier.startsWith('.')

const escapesPackage = (directory, file, specifier) => {
  const target = resolve(dirname(file), specifier)
  return target !== directory && !target.startsWith(directory + sep)
}

const readManifest = directory => JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'))

const declaredNames = manifest =>
  new Set(DEPENDENCY_FIELDS.flatMap(field => Object.keys(manifest[field] ?? {})))

const checkPackage = directory => {
  const manifest = readManifest(directory)
  const declared = declaredNames(manifest)
  const allowed = ALLOWED_UNDECLARED[basename(directory)] ?? {}
  const violations = []

  for (const file of listPackageSourceFiles(directory)) {
    const location = relative(ROOT, file)
    for (const specifier of specifiersOf(readFileSync(file, 'utf8'))) {
      if (isRelative(specifier)) {
        if (escapesPackage(directory, file, specifier)) {
          violations.push(`${location}: relative "${specifier}" escapes the package`)
        }
        continue
      }
      if (isBuiltin(specifier) || specifier.startsWith('/')) continue
      const name = packageNameOf(specifier)
      if (name === manifest.name || declared.has(name) || name in allowed) continue
      violations.push(`${location}: "${name}" is not declared in ${basename(directory)}/package.json`)
    }
  }

  return violations
}

const packageDirectories = readdirSync(PACKAGES_DIR)
  .map(name => join(PACKAGES_DIR, name))
  .filter(
    directory => statSync(directory).isDirectory() && existsSync(join(directory, 'package.json'))
  )

const violations = packageDirectories.flatMap(checkPackage)

if (violations.length > 0) {
  console.error(violations.join('\n'))
  console.error(`\n${violations.length} dependency declaration problem(s)`)
  process.exit(1)
}

console.log(`dependency declarations ok (${packageDirectories.length} packages)`)
