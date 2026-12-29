'use strict'

// Lighthouse analyzes the whole trace while it holds the page, only to know
// which elements to describe. This gatherer takes that analysis from
// `analyzeTrace` and lets the one of Lighthouse describe the elements.
const createTraceElements = async analyzeTrace => {
  const { default: TraceElements } = await import(
    'lighthouse/core/gather/gatherers/trace-elements.js'
  )

  return new (class extends TraceElements {
    async getArtifact (context) {
      const { Trace, SourceMaps } = context.dependencies
      const computed = await analyzeTrace({
        trace: Trace,
        SourceMaps,
        settings: context.settings,
        HostDPR: context.baseArtifacts.HostDPR
      })
      const computedCache = new Map(
        Object.entries(computed).map(([name, value]) => [name, { get: async () => value }])
      )
      return super.getArtifact({ ...context, computedCache })
    }
  })()
}

// Lighthouse only takes a gatherer in place of one of its own from a config
// that extends nothing, so the default one is merged here, as it would do.
const mergeDefaultConfig = async ({ extends: base, artifacts, ...config }) => {
  if (!base) return { ...config, artifacts }
  const [{ default: defaultConfig }, helpers] = await Promise.all([
    import('lighthouse/core/config/default-config.js'),
    import('lighthouse/core/config/config-helpers.js')
  ])
  const defaults = helpers.deepCloneConfigJson(defaultConfig)
  return {
    ...helpers.mergeConfigFragment(defaults, config),
    artifacts: helpers.mergeConfigFragmentArrayByKey(defaults.artifacts, artifacts, ({ id }) => id)
  }
}

module.exports = async (config, analyzeTrace) => {
  const [merged, instance] = await Promise.all([
    mergeDefaultConfig(config),
    createTraceElements(analyzeTrace)
  ])
  return {
    ...merged,
    artifacts: merged.artifacts?.map(artifact =>
      artifact.id === 'TraceElements' ? { ...artifact, gatherer: { instance } } : artifact
    )
  }
}
