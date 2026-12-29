'use strict'

const { parentPort, workerData } = require('worker_threads')

const { serializeErrors, reviveErrors } = require('./serialize-errors')

const { config, flags } = workerData

const computedCache = new Map()

let analyzed = {}

const resolveConfigUntimed = async () => {
  const { default: Log } = await import('lighthouse/core/lib/lighthouse-logger.js')
  const { initializeConfig } = await import('lighthouse/core/config/config.js')
  Log.setLevel(flags?.logLevel || 'error')
  const { resolvedConfig } = await initializeConfig('navigation', config, flags)
  Log.takeTimeEntries()
  return resolvedConfig
}

const pickShift = ({ args }) => {
  const { weighted_score_delta, impacted_nodes } = args.data // eslint-disable-line camelcase
  return { args: { data: { weighted_score_delta, impacted_nodes } } } // eslint-disable-line camelcase
}

// What `TraceElements` reads of each computed artifact, and nothing else: the
// whole of them would take longer to copy than to compute.
const computeForTraceElements = async ({ trace, SourceMaps, settings, HostDPR }) => {
  const [{ TraceEngineResult }, { ProcessedTrace }, { CumulativeLayoutShift }, TraceElements] =
    await Promise.all([
      import('lighthouse/core/computed/trace-engine-result.js'),
      import('lighthouse/core/computed/processed-trace.js'),
      import('lighthouse/core/computed/metrics/cumulative-layout-shift.js'),
      import('lighthouse/core/gather/gatherers/trace-elements.js').then(
        ({ default: gatherer }) => gatherer
      )
    ])
  const context = { settings, computedCache }

  const engine = await TraceEngineResult.request({ trace, settings, SourceMaps, HostDPR }, context)
  const { mainThreadEvents, timeOriginEvt } = await ProcessedTrace.request(trace, context)
  const nodes = await TraceElements.getTraceEngineElements(
    engine,
    timeOriginEvt.args.data?.navigationId
  )
  const { impactByNodeId } = await CumulativeLayoutShift.request(trace, context)
  const insightSet = [...engine.insights.values()].at(-1)
  const shifts = (engine.data.LayoutShifts.clusters ?? []).flatMap(({ events }) => events)

  return {
    TraceEngineResult: {
      insights: new Map(
        insightSet && [['last', { navigation: insightSet.navigation, model: { nodes } }]]
      ),
      data: { LayoutShifts: { clusters: [{ events: shifts.map(pickShift) }] } }
    },
    ProcessedTrace: {
      mainThreadEvents: mainThreadEvents.filter(({ name }) => name === 'Animation'),
      timeOriginEvt
    },
    CumulativeLayoutShift: { impactByNodeId }
  }
}

const analyzeTrace = async input => {
  analyzed = { Trace: input.trace, SourceMaps: input.SourceMaps }
  try {
    return { computed: await computeForTraceElements(input) }
  } catch (error) {
    return { errors: await serializeErrors({ error }) }
  }
}

const audit = async ({ artifacts, artifactErrors }, resolvedConfig) => {
  const { Runner } = await import('lighthouse/core/runner.js')
  const { lhr, report } = await Runner.audit(
    { ...analyzed, ...artifacts, ...(await reviveErrors(artifactErrors)) },
    { resolvedConfig, computedCache }
  )
  return config.settings.output === 'json' ? { lhr } : { report }
}

const tasks = { analyzeTrace, audit }

const configured = resolveConfigUntimed()

const run = async ({ task, input }) => tasks[task](input, await configured)

parentPort.on('message', message =>
  run(message).then(
    answer => parentPort.postMessage(answer),
    error =>
      process.nextTick(() => {
        throw error
      })
  )
)
