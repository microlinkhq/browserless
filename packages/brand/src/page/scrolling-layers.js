'use strict'

const findScrollingLayers = async ({ documentKey }) => {
  const MIN_LAYER_SHARE = 0.5
  const MAX_PROBED_CHILDREN = 10
  const MAX_PROBE_DEPTH = 4
  const PROBE_DISTANCE = 200
  const MIN_FOLLOWED_SHARE = 0.5
  const SETTLE_STEP_MS = 50
  const MAX_SETTLE_MS = 600
  const FOLLOW_QUIET_MS = 300
  const SETTLED_PX = 1

  const viewportHeight = window.innerHeight
  const root = document.documentElement
  if (!root) return
  const roomBelow = root.scrollHeight - viewportHeight - window.scrollY
  const roomAbove = window.scrollY
  const step =
    roomBelow >= roomAbove
      ? Math.min(PROBE_DISTANCE, roomBelow)
      : -Math.min(PROBE_DISTANCE, roomAbove)
  if (step === 0) return

  const tallestChildOf = box =>
    [...box.children]
      .slice(0, MAX_PROBED_CHILDREN)
      .reduce(
        (tallest, child) =>
          !tallest || child.offsetHeight > tallest.offsetHeight ? child : tallest,
        null
      )

  const tallestChainOf = layer => {
    const chain = [layer]
    for (
      let child = tallestChildOf(layer);
      child && chain.length <= MAX_PROBE_DEPTH;
      child = tallestChildOf(child)
    ) {
      chain.push(child)
    }
    return chain
  }

  const layers = []
  for (const element of document.body?.querySelectorAll('*') ?? []) {
    if (window.getComputedStyle(element).position !== 'fixed') continue
    if (element.getBoundingClientRect().height < viewportHeight * MIN_LAYER_SHARE) continue
    const probes = tallestChainOf(element)
    if (probes.some(probe => probe.offsetHeight > viewportHeight)) layers.push({ element, probes })
  }
  if (!layers.length) return

  const topsOf = () =>
    layers.map(({ probes }) => probes.map(probe => probe.getBoundingClientRect().top))
  const isStill = (tops, previous) =>
    tops.every((top, index) => Math.abs(top - previous[index]) < SETTLED_PX)
  const pause = () => new Promise(resolve => setTimeout(resolve, SETTLE_STEP_MS))
  const settle = async (isPlaced, quietMs = SETTLE_STEP_MS) => {
    let previous = topsOf()
    const stillFor = layers.map(() => 0)
    for (let waited = 0; waited < MAX_SETTLE_MS; waited += SETTLE_STEP_MS) {
      await pause()
      const tops = topsOf()
      tops.forEach((layerTops, index) => {
        stillFor[index] = isStill(layerTops, previous[index]) ? stillFor[index] + SETTLE_STEP_MS : 0
      })
      const placed = tops.every(
        (layerTops, index) => isPlaced(layerTops, index) || stillFor[index] >= quietMs
      )
      previous = tops
      if (placed) return tops
    }
    return previous
  }

  const probe = {}
  globalThis[`${documentKey}:scrolling-probe`] = probe
  const isCurrent = () => globalThis[`${documentKey}:scrolling-probe`] === probe

  const home = { top: window.scrollY, left: window.scrollX }
  const before = await settle(() => false)
  if (!isCurrent()) return
  const isFollowing = (tops, index) =>
    tops.some(
      (top, probe) =>
        (before[index][probe] - top) * Math.sign(step) >= Math.abs(step) * MIN_FOLLOWED_SHARE
    )
  window.scrollTo({ top: home.top + step, left: home.left, behavior: 'instant' })
  const after = await settle(isFollowing, FOLLOW_QUIET_MS)
  if (!isCurrent()) return
  window.scrollTo({ ...home, behavior: 'instant' })
  await settle((tops, index) => isStill(tops, before[index]))
  if (!isCurrent()) return

  globalThis[`${documentKey}:scrolling-layers`] = new WeakSet(
    layers.filter((layer, index) => isFollowing(after[index], index)).map(({ element }) => element)
  )
}

const forgetScrollingLayers = async ({ documentKey, home, waitsForRest }) => {
  const RESTORE_CHECK_MS = 50
  const MAX_RESTORE_MS = 1000
  delete globalThis[`${documentKey}:scrolling-layers`]
  delete globalThis[`${documentKey}:scrolling-probe`]
  if (!home) return
  const position = () => `${window.scrollX},${window.scrollY}`
  const goHome = () => {
    window.scrollTo({ ...home, behavior: 'instant' })
    return position()
  }
  let target = goHome()
  if (!waitsForRest) return
  const giveUpAt = Date.now() + MAX_RESTORE_MS
  while (true) {
    await new Promise(resolve => setTimeout(resolve, RESTORE_CHECK_MS))
    if (position() === target || Date.now() >= giveUpAt) return
    target = goHome()
  }
}

module.exports = { findScrollingLayers, forgetScrollingLayers }
