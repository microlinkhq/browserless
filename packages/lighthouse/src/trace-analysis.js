'use strict'

const pickShift = ({ args }) => {
  const { weighted_score_delta, impacted_nodes } = args.data // eslint-disable-line camelcase
  return { args: { data: { weighted_score_delta, impacted_nodes } } } // eslint-disable-line camelcase
}

// What `TraceElements` reads of each computed artifact, and nothing else: the
// whole of them would take longer to copy than to compute.
const computeForTraceElements = async ({ trace, SourceMaps, settings, HostDPR }, computedCache) => {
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

module.exports = computeForTraceElements
