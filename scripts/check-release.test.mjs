import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'

import { findPrivateScopes, findStalePins, forcePublishOf, loadPackageGraph } from './check-release.mjs'

const fixtures = mkdtempSync(join(tmpdir(), 'check-release-'))
after(() => rmSync(fixtures, { recursive: true, force: true }))

let count = 0

const writeJson = (path, value) => {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, JSON.stringify(value))
}

const createWorkspace = async packages => {
  const root = join(fixtures, `workspace-${++count}`)
  writeJson(join(root, 'package.json'), { name: 'root', private: true })
  writeJson(join(root, 'lerna.json'), { version: '1.0.0', packages: ['packages/*'] })
  for (const [name, manifest] of Object.entries(packages)) {
    writeJson(join(root, 'packages', name.replace('/', '-'), 'package.json'), { name, version: '1.0.0', ...manifest })
  }
  return loadPackageGraph(root)
}

const cycleThroughDevDependency = () =>
  createWorkspace({
    core: { dependencies: { goto: '1.0.0' } },
    goto: { devDependencies: { core: '1.0.0' } },
    pdf: { dependencies: { goto: '1.0.0' } }
  })

test('a dev dependency cycle leaves a dependent of the dependent unbumped', async () => {
  assert.deepEqual(findStalePins(await cycleThroughDevDependency()), [
    'a release of core bumps goto but not pdf, which pins it'
  ])
})

test('force-publish bumps every dependent across a cycle', async () => {
  assert.deepEqual(findStalePins(await cycleThroughDevDependency(), true), [])
})

test('force-publish of one package does not cover the others', async () => {
  assert.deepEqual(findStalePins(await cycleThroughDevDependency(), 'core'), [
    'a release of core bumps goto but not pdf, which pins it'
  ])
})

test('a chain without cycles bumps every dependent', async () => {
  const graph = await createWorkspace({
    base: {},
    middle: { dependencies: { base: '1.0.0' } },
    top: { dependencies: { middle: '1.0.0' } }
  })
  assert.deepEqual(findStalePins(graph), [])
})

test('a private dependent is never published, so it pins nothing', async () => {
  const graph = await createWorkspace({
    core: { dependencies: { goto: '1.0.0' } },
    goto: { devDependencies: { core: '1.0.0' } },
    benchmark: { private: true, dependencies: { goto: '1.0.0' } }
  })
  assert.deepEqual(findStalePins(graph), [])
})

const optionalPin = (dependencyField, spec = '1.0.0') =>
  createWorkspace({
    core: { dependencies: { goto: '1.0.0' } },
    goto: { devDependencies: { core: '1.0.0' } },
    pdf: { [dependencyField]: { goto: spec } }
  })

test('an optional dependency is published, so it pins too', async () => {
  assert.deepEqual(findStalePins(await optionalPin('optionalDependencies')), [
    'a release of core bumps goto but not pdf, which pins it'
  ])
})

test('a peer dependency is published, so it pins too', async () => {
  assert.deepEqual(findStalePins(await optionalPin('peerDependencies')), [
    'a release of core bumps goto but not pdf, which pins it'
  ])
})

test('a workspace star is published as the exact version, so it pins', async () => {
  assert.deepEqual(findStalePins(await optionalPin('dependencies', 'workspace:*')), [
    'a release of core bumps goto but not pdf, which pins it'
  ])
})

test('a bare workspace protocol is published as the exact version, so it pins', async () => {
  assert.deepEqual(findStalePins(await optionalPin('dependencies', 'workspace:')), [
    'a release of core bumps goto but not pdf, which pins it'
  ])
})

test('an exact prerelease version pins', async () => {
  assert.deepEqual(findStalePins(await optionalPin('dependencies', 'workspace:1.0.0-beta.1+build.5')), [
    'a release of core bumps goto but not pdf, which pins it'
  ])
})

test('an open range accepts the new version, so it pins nothing', async () => {
  assert.deepEqual(findStalePins(await optionalPin('peerDependencies', '>=1')), [])
})

test('force-publish is read from the release script', () => {
  assert.equal(forcePublishOf('lerna publish --yes --force-publish --sort'), true)
  assert.equal(forcePublishOf('lerna publish --yes --force-publish'), true)
  assert.equal(forcePublishOf('lerna publish --yes --force-publish '), true)
  assert.equal(forcePublishOf('lerna publish --force-publish=core,pdf --yes'), 'core,pdf')
  assert.equal(forcePublishOf('lerna publish --force-publish core,pdf --yes'), 'core,pdf')
  assert.equal(forcePublishOf('lerna publish --yes --force-publisher'), undefined)
  assert.equal(forcePublishOf('lerna publish --yes --sort'), undefined)
})

test('a scoped package without public access is reported', async () => {
  const graph = await createWorkspace({ '@scope/new': {} })
  assert.deepEqual(findPrivateScopes(graph), [
    '@scope/new has no publishConfig.access "public", so its first publish fails with E402'
  ])
})

test('a scoped package with public access passes', async () => {
  const graph = await createWorkspace({ '@scope/new': { publishConfig: { access: 'public' } } })
  assert.deepEqual(findPrivateScopes(graph), [])
})

test('unscoped and private packages need no access field', async () => {
  const graph = await createWorkspace({ plain: {}, '@scope/internal': { private: true } })
  assert.deepEqual(findPrivateScopes(graph), [])
})
