'use strict'

const { MAX_TALLY_ENTRIES } = require('../limits')
const { dominantRgbAt, toRgb, isNear, alphaOf: alphaOfHex } = require('./image')

const SAMPLE_COLUMNS = 16
const SAMPLE_ROWS = 200
const MIN_SAMPLE_ROW_HEIGHT = 10
const SAMPLE_MIN_REMAINING = 0.05
const HIDDEN_REMAINING = 1 / 255
const PIXEL_TOLERANCE = 6
const NEAR_TOLERANCE = 24
const MIN_SHOWN_WEIGHT = 0.05
const MIN_JUDGED_POINTS = 3
const MIN_REVEALED_OPACITY = 0.05
const MIN_UNMASKED_SHARE = 0.5
const MASKED_TRACKED_LENGTH = 7
const SHARE_NOISE = 0.01
const END_SHARE = 13
const SETTLED_ALPHA_TOLERANCE = 0.02

const createGrid = ({ width, height }) => {
  const rows = Math.max(1, Math.min(SAMPLE_ROWS, Math.ceil(height / MIN_SAMPLE_ROW_HEIGHT)))
  return {
    rows,
    samples: rows * SAMPLE_COLUMNS,
    x: column => ((column + 0.5) * width) / SAMPLE_COLUMNS,
    y: row => ((row + 0.5) * height) / rows
  }
}

const createIndex = (boxes, rowOf) => {
  const buckets = new Map()
  for (const box of boxes) {
    const [first, last] = rowOf(box)
    for (let row = first; row <= last; row++) {
      if (!buckets.has(row)) buckets.set(row, [])
      buckets.get(row).push(box)
    }
  }
  for (const bucket of buckets.values()) bucket.sort((a, b) => b.index - a.index)
  return (row, x, y) =>
    (buckets.get(row) ?? []).filter(
      box => x >= box.left && x < box.right && y >= box.top && y < box.bottom
    )
}

const rowSpan =
  (grid, documentHeight) =>
    ({ top, bottom }) =>
      [
        Math.max(0, Math.ceil((top * grid.rows) / documentHeight - 0.5)),
        Math.min(grid.rows - 1, Math.floor((bottom * grid.rows) / documentHeight - 0.5))
      ]

const declaredAlpha = ({ layer }) => layer.alpha

const liveAlpha = ({ live }) => live.alpha

const modelWeights = (stack, canvas, add, alphaOf = declaredAlpha) => {
  let remaining = 1
  for (const entry of stack) {
    if (remaining <= SAMPLE_MIN_REMAINING) return
    const alpha = alphaOf(entry)
    if (entry.layer.hex) add(entry.layer.hex, remaining * alpha, entry.layer)
    remaining *= 1 - alpha
  }
  if (remaining > SAMPLE_MIN_REMAINING) add(canvas, remaining, null)
}

const blend = (top, alpha, below) => [
  alpha * top[0] + (1 - alpha) * below[0],
  alpha * top[1] + (1 - alpha) * below[1],
  alpha * top[2] + (1 - alpha) * below[2]
]

const suffixComposites = (stack, canvasRgb) => {
  const composites = new Array(stack.length + 1)
  composites[stack.length] = canvasRgb
  let known = canvasRgb
  let throughToUnknown = 0
  for (let index = stack.length - 1; index >= 0; index--) {
    const { layer, live } = stack[index]
    if (!layer.hex && live.alpha > 0) {
      throughToUnknown = 1
    } else if (live.rgb) {
      known = blend(live.rgb, live.alpha, known)
      throughToUnknown *= 1 - live.alpha
    }
    composites[index] = throughToUnknown > HIDDEN_REMAINING ? null : known
  }
  return composites
}

const distance = (a, b) =>
  Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]))

const visibleFrom = (stack, pixel, canvasRgb) => {
  let nearest = -1
  let nearestDistance = NEAR_TOLERANCE
  const composites = suffixComposites(stack, canvasRgb)
  for (let start = 0; start <= stack.length; start++) {
    const color = composites[start]
    if (!color) continue
    if (isNear(color, pixel, PIXEL_TOLERANCE)) return start
    const gap = distance(color, pixel)
    if (gap <= nearestDistance) {
      nearest = start
      nearestDistance = gap
    }
  }
  return nearest
}

const isSameStack = (measured, captured) =>
  measured.length === captured.length &&
  measured.every(({ index }, position) => captured[position].index === index)

const toLive = (layer, hex, alpha) => {
  if (hex) return { rgb: toRgb(hex), alpha: alphaOfHex(hex) * alpha }
  return { rgb: null, alpha: layer.hex ? 0 : alpha }
}

const toLayers = layers =>
  layers.map((layer, index) => ({ ...layer, index, rgb: layer.hex ? toRgb(layer.hex) : null }))

const entriesOf = (painted, samples) =>
  [...painted.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, MAX_TALLY_ENTRIES)
    .map(([hex, weight]) => [hex, weight / samples])

const observeReveals = (layers, screens, late, lateScrollY = 0) => {
  const opacities = layers.map(() => 0)
  const seenBoxes = new Map()
  const seenShares = new Map()
  const judged = new Set()
  const observe = (index, opacity, share, box) => {
    if (layers[index].masked && share < MIN_UNMASKED_SHARE) return
    opacities[index] = Math.max(opacities[index], opacity)
    const bestShare = seenShares.get(index) ?? 0
    if (!layers[index].masked || share < bestShare - SHARE_NOISE) return
    seenShares.set(index, Math.max(bestShare, share))
    seenBoxes.set(index, box)
  }
  const boxAt = (scrollY, left, top, right, bottom) => ({
    left,
    right,
    top: top + scrollY,
    bottom: bottom + scrollY
  })
  for (const screen of screens) {
    for (const [
      index,
      left,
      top,
      right,
      bottom,
      ,
      opacity,
      endOpacity,
      share,
      ...end
    ] of screen.rects) {
      judged.add(index)
      const shown = Math.max(opacity, endOpacity)
      observe(index, shown, share, boxAt(screen.scrollY, left, top, right, bottom))
      if (end.length) {
        const [endLeft, endTop, endRight, endBottom, endShare, endOpacity = shown] = end
        observe(
          index,
          Math.max(shown, endOpacity),
          endShare,
          boxAt(screen.scrollY, endLeft, endTop, endRight, endBottom)
        )
      }
    }
    for (const [index, left, top, right, bottom, opacity, share] of screen.after ?? []) {
      observe(index, opacity, share, boxAt(screen.scrollY, left, top, right, bottom))
    }
  }
  for (const [index, left, top, right, bottom, opacity, share] of late) {
    observe(index, opacity, share, boxAt(lateScrollY, left, top, right, bottom))
  }
  const revealed = new Set(
    layers
      .filter(layer => layer.dormant && isRevealedTo(opacities[layer.index]))
      .map(({ index }) => index)
  )
  return { opacities, judged, revealed, seenBoxes }
}

const isRevealedTo = opacity => opacity >= MIN_REVEALED_OPACITY

const isPaintless = layer => layer.root && layer.hex === null

const clipLive = ({ clipped }, box) => {
  if (!clipped) return box
  const [left, top, right, bottom] = clipped
  return {
    left: box.left + left,
    top: box.top + top,
    right: box.right - right,
    bottom: box.bottom - bottom
  }
}

const lastScreenBottom = screens =>
  screens.length ? Math.max(...screens.map(({ scrollY, height }) => scrollY + height)) : 0

const revealedByKind = (layers, { judged, revealed }, screens) => {
  const shownKinds = new Set()
  const hiddenKinds = new Set()
  for (const { index, dormant, kind } of layers) {
    if (!dormant || !judged.has(index)) continue
    ;(revealed.has(index) ? shownKinds : hiddenKinds).add(kind)
  }
  const screensEnd = lastScreenBottom(screens)
  return layer =>
    layer.dormant &&
    !judged.has(layer.index) &&
    (!layer.masked || layer.top >= screensEnd) &&
    shownKinds.has(layer.kind) &&
    !hiddenKinds.has(layer.kind)
}

const settledAlphaOf = (layer, opacity) =>
  layer.hex ? Math.max(layer.alpha, alphaOfHex(layer.hex) * Math.min(1, opacity)) : layer.alpha

const BOX_EDGES = 4
const MOVED_TOLERANCE_PX = 2

const maskedMovedBetween = (layers, rects, after) => {
  const afterBoxes = new Map(after.map(([index, ...box]) => [index, box]))
  return rects
    .filter(([index, ...box]) => {
      if (!layers[index].masked) return false
      const afterBox = afterBoxes.get(index)
      return (
        afterBox !== undefined &&
        box
          .slice(0, BOX_EDGES)
          .some((edge, side) => Math.abs(edge - afterBox[side]) > MOVED_TOLERANCE_PX)
      )
    })
    .map(([index]) => index)
}

const judgeScreens = (layers, page, screens, late, lateScrollY) => {
  const grid = createGrid(page)
  const canvasRgb = toRgb(page.canvas)
  const seen = new Array(layers.length).fill(0)
  const missed = new Array(layers.length).fill(0)
  const reveals = observeReveals(layers, screens, late, lateScrollY)
  const isRevealedLikeItsKind = revealedByKind(layers, reveals, screens)
  const alphas = layers.map(layer => settledAlphaOf(layer, reveals.opacities[layer.index]))

  const judgeAt = (stack, pixel) => {
    const start = visibleFrom(stack, pixel, canvasRgb)
    if (start < 0) return
    const shown = new Set()
    modelWeights(
      stack.slice(start),
      page.canvas,
      (hex, weight, layer) => layer && weight >= MIN_SHOWN_WEIGHT && shown.add(layer.index),
      liveAlpha
    )
    modelWeights(stack, page.canvas, (hex, weight, layer) => {
      if (!layer || weight <= 0) return
      if (shown.has(layer.index)) seen[layer.index]++
      else missed[layer.index]++
    })
  }

  const isChanging = ({ index, live }) =>
    Math.abs(live.alpha - alphas[index]) > SETTLED_ALPHA_TOLERANCE

  for (const screen of screens) {
    if (!screen.after) continue
    const placedBoxes = (observed, extraOf = () => ({})) =>
      observed
        .filter(([index]) => !isPaintless(layers[index]))
        .map(([index, left, top, right, bottom, ...rest]) => ({
          index,
          ...extraOf(index, rest),
          ...clipLive(layers[index], {
            left,
            top: top + screen.scrollY,
            right,
            bottom: bottom + screen.scrollY
          })
        }))
    const afterAt = createIndex(placedBoxes(screen.after), rowSpan(grid, page.height))
    const unsettled = new Set([
      ...(screen.unsettled ?? []),
      ...maskedMovedBetween(layers, screen.rects, screen.after)
    ])
    const stackAt = createIndex(
      placedBoxes(screen.rects, (index, [hex, alpha]) => ({
        layer: layers[index],
        live: toLive(layers[index], hex, alpha)
      })),
      rowSpan(grid, page.height)
    )
    for (let row = 0; row < grid.rows; row++) {
      const y = grid.y(row)
      if (y < screen.scrollY || y >= screen.scrollY + screen.height) continue
      for (let column = 0; column < SAMPLE_COLUMNS; column++) {
        const x = grid.x(column)
        if (x >= screen.width) break
        const stack = stackAt(row, x, y)
        if (
          stack.some(entry => unsettled.has(entry.index) || isChanging(entry)) ||
          !isSameStack(stack, afterAt(row, x, y))
        ) {
          continue
        }
        judgeAt(
          stack,
          dominantRgbAt(screen.image, x * screen.scale, (y - screen.scrollY) * screen.scale)
        )
      }
    }
  }

  const isRevealed = layer => reveals.revealed.has(layer.index) || isRevealedLikeItsKind(layer)
  const isShown = layer =>
    !layer.dormant || isRevealed(layer) || (layer.masked === true && Boolean(layer.peek))
  const judged = layers.map(layer => {
    const { index } = layer
    if (!isShown(layer)) return { share: 0, alpha: alphas[index] }
    const total = seen[index] + missed[index]
    return { share: total < MIN_JUDGED_POINTS ? 1 : seen[index] / total, alpha: alphas[index] }
  })
  const revealedRoots = layers
    .filter(layer => layer.root && isShown(layer))
    .map(({ index }) => index)
  const unmaskedRoots = revealedRoots.filter(
    index => layers[index].masked && isRevealed(layers[index])
  )
  const seenAt = layer => {
    if (!layer.masked) return null
    if (isRevealed(layer)) return reveals.seenBoxes.get(layer.index) ?? null
    return layer.peek ?? null
  }
  return { judged, revealedRoots, unmaskedRoots, seenAt }
}

const samplePaint = ({
  layers: rawLayers = [],
  document: page,
  screens = [],
  late = [],
  lateScrollY = 0
}) => {
  const grid = createGrid(page)
  const declared = toLayers(rawLayers)
  const { judged, revealedRoots, unmaskedRoots, seenAt } = judgeScreens(
    declared,
    page,
    screens,
    late,
    lateScrollY
  )
  const layers = declared.map(layer => ({ ...layer, ...seenAt(layer) }))
  const painted = new Map()
  const add = (hex, weight) => {
    if (weight > 0) painted.set(hex, (painted.get(hex) ?? 0) + weight)
  }
  const stackAt = createIndex(
    layers.filter(layer => !layer.veil && !isPaintless(layer)).map(layer => ({ ...layer, layer })),
    rowSpan(grid, page.height)
  )
  const sharedAlpha = ({ layer }) => judged[layer.index].alpha * judged[layer.index].share
  for (let row = 0; row < grid.rows; row++) {
    for (let column = 0; column < SAMPLE_COLUMNS; column++) {
      modelWeights(stackAt(row, grid.x(column), grid.y(row)), page.canvas, add, sharedAlpha)
    }
  }
  return { paint: entriesOf(painted, grid.samples), revealedRoots, unmaskedRoots }
}

const MIN_REVEAL_BLOCK_HEIGHT = 40

const viewportTopsOf = (screens, index) =>
  screens.flatMap(({ rects }) =>
    rects
      .filter(([seen, left, top, right, bottom]) => seen === index && right > left && bottom > top)
      .map(([, , top]) => Math.round(top))
  )

const isPinned = (screens, index) => {
  const tops = viewportTopsOf(screens, index)
  return tops.length > 1 && tops.every(top => top === tops[0])
}

const awaitsReveal = ({ layers = [], screens = [] }) => {
  if (!screens.length) return false
  const [first] = screens
  const firstScreenBottom = first.scrollY + first.height
  const { revealed } = observeReveals(toLayers(layers), screens, [])
  const reached = new Set(screens.flatMap(({ rects }) => rects.map(([index]) => index)))
  const isScrolledTo = (layer, index) =>
    layer.dormant &&
    (!layer.masked || layer.soleInClip === true || layer.wiped === true || layer.parked === true) &&
    reached.has(index) &&
    layer.bottom > firstScreenBottom &&
    !isPinned(screens, index)
  const revealedKinds = new Set(
    [...revealed]
      .filter(index => isScrolledTo(layers[index], index))
      .map(index => layers[index].kind)
  )
  const isBlock = layer => !layer.floating && layer.bottom - layer.top >= MIN_REVEAL_BLOCK_HEIGHT
  const mayReveal = layer => isBlock(layer) || layer.tiled || revealedKinds.has(layer.kind)
  return layers.some(
    (layer, index) => isScrolledTo(layer, index) && !revealed.has(index) && mayReveal(layer)
  )
}

const MIN_SHARE_GAIN = 0.01

const maskedSharesIn = (tracked, frameAt) =>
  new Map(
    tracked
      .filter(entry => entry.length > MASKED_TRACKED_LENGTH)
      .map(([index, , , , , , share, group, travel, x, y]) => [
        index,
        { share, group, travel, x, y, frameAt }
      ])
  )

const screenSharesIn = ({ rects = [], motions = [], frameAt }, groups) => {
  const motionOf = new Map(motions.map(([index, ...motion]) => [index, motion]))
  return new Map(
    rects
      .filter(([index]) => groups.has(index))
      .map(([index, , , , , , , , share]) => {
        const [travel, x, y] = motionOf.get(index) ?? []
        return [index, { share, group: groups.get(index), travel, x, y, frameAt }]
      })
  )
}

const LOOPING_GROUP = -1
const MIN_TRAVEL = 1
const MIN_MOTION_SPEED = 0.02
const SAME_VELOCITY_TOLERANCE = 0.1
const SETTLING_SLOWDOWN = 0.9

const loopingGroups = observations => {
  const lastShares = new Map()
  const looping = new Set([LOOPING_GROUP])
  for (const shares of observations) {
    for (const [index, { share, group }] of shares) {
      if (lastShares.has(index) && share < lastShares.get(index) - MIN_SHARE_GAIN) {
        looping.add(group)
      }
      lastShares.set(index, share)
    }
  }
  return looping
}

const lastSeenIn = (observations, index) =>
  observations.findLast(shares => shares.has(index))?.get(index)

const speedBetween = (before, now) => {
  const elapsed = now.frameAt - before.frameAt
  return elapsed > 0 ? Math.hypot(now.x - before.x, now.y - before.y) / elapsed : NaN
}

const samplesOf = observations => {
  const samples = new Map()
  for (const shares of observations) {
    for (const [index, record] of shares) {
      if (!Number.isFinite(record.x) || !Number.isFinite(record.frameAt)) continue
      if (!samples.has(index)) samples.set(index, [])
      const records = samples.get(index)
      if (records.at(-1)?.frameAt !== record.frameAt) records.push(record)
    }
  }
  return samples
}

const speedsOf = records =>
  records.slice(1).map((record, position) => speedBetween(records[position], record))

const velocityOf = (before, now) => {
  const elapsed = now.frameAt - before.frameAt
  return elapsed > 0 ? [(now.x - before.x) / elapsed, (now.y - before.y) / elapsed] : null
}

const peerMotions = polls => {
  const motions = []
  polls.forEach(({ peers = [], trackedAt }, position) => {
    if (position === 0) return
    const before = new Map((polls[position - 1].peers ?? []).map(([id, ...peer]) => [id, peer]))
    const beforeAt = polls[position - 1].trackedAt
    for (const [id, share, group, x, y] of peers) {
      const [beforeShare, , beforeX, beforeY] = before.get(id) ?? []
      const velocity = velocityOf(
        { x: beforeX, y: beforeY, frameAt: beforeAt },
        { x, y, frameAt: trackedAt }
      )
      if (!velocity || !(Math.hypot(...velocity) > MIN_MOTION_SPEED)) continue
      const leaving = share < beforeShare - MIN_SHARE_GAIN
      const shown = share >= 1 - SHARE_NOISE && beforeShare >= 1 - SHARE_NOISE
      if (leaving || shown) motions.push({ id, group, velocity, leaving })
    }
  })
  return motions
}

const movesWith = (velocity, other) =>
  Math.hypot(velocity[0] - other[0], velocity[1] - other[1]) <=
  Math.hypot(...other) * SAME_VELOCITY_TOLERANCE

const movesWithALoop = (motions, group, velocity) => {
  const inStep = motions.filter(peer => peer.group === group && movesWith(velocity, peer.velocity))
  const idsWhere = isLeaving =>
    new Set(inStep.filter(({ leaving }) => leaving === isLeaving).map(({ id }) => id))
  const shown = idsWhere(false)
  return [...idsWhere(true)].some(id => [...shown].some(other => other !== id))
}

const awaitsMotion = ({ layers = [], screens = [], polls = [], deadline = Infinity }) => {
  if (!screens.length || !polls.length) return false
  const reads = polls.map(({ tracked, trackedAt }) => maskedSharesIn(tracked, trackedAt))
  const groups = new Map(
    reads.flatMap(shares => [...shares].map(([index, { group }]) => [index, group]))
  )
  const lastScreen = screens.length - 1
  const screenReads = screens.flatMap((screen, position) => [
    screenSharesIn(screen, groups),
    ...(position === lastScreen ? [] : [maskedSharesIn(screen.after ?? [], screen.afterAt)])
  ])
  const samples = samplesOf([
    ...screens.flatMap(screen => [
      screenSharesIn(screen, groups),
      maskedSharesIn(screen.after ?? [], screen.afterAt)
    ]),
    ...reads
  ])
  const looping = loopingGroups([...screenReads, ...reads])
  const motions = peerMotions(polls)
  const isInLoop = (index, group) => {
    const records = samples.get(index) ?? []
    const velocity = records.length > 1 ? velocityOf(records.at(-2), records.at(-1)) : null
    return velocity !== null && movesWithALoop(motions, group, velocity)
  }
  const landed = new Set(
    screens.flatMap(({ rects = [] }) =>
      rects.filter(entry => entry[END_SHARE] >= MIN_UNMASKED_SHARE).map(([index]) => index)
    )
  )
  const isFollowed = layer => layer?.movesAlone === true || layer?.wiped === true
  const remaining = deadline - polls.at(-1).at
  const last = reads.length - 1
  const isSpeedingUp = index => {
    const [previous, latest] = speedsOf((samples.get(index) ?? []).slice(-3))
    return !(latest <= previous)
  }
  const isComing = (index, now, before) => {
    const pace = now.frameAt - before.frameAt
    const arrivesInTime = (left, progress) =>
      !(pace > 0) || isSpeedingUp(index) || (left * pace) / progress <= remaining
    const travelled = before.travel - now.travel
    if (travelled > MIN_TRAVEL) return arrivesInTime(now.travel, travelled)
    const shown = now.share - before.share
    return shown > MIN_SHARE_GAIN && arrivesInTime(1 - now.share, shown)
  }
  const isSettling = index => {
    const [previous, latest] = speedsOf((samples.get(index) ?? []).slice(-3))
    return latest > MIN_MOTION_SPEED && !(latest >= previous * SETTLING_SLOWDOWN)
  }
  const previousOf = index =>
    last > 0 ? reads[last - 1].get(index) : lastSeenIn(screenReads, index)
  return [...reads[last]].some(([index, now]) => {
    const before = previousOf(index)
    return (
      Boolean(before) &&
      isFollowed(layers[index]) &&
      !landed.has(index) &&
      !looping.has(now.group) &&
      !isInLoop(index, now.group) &&
      (isComing(index, now, before) || (now.share >= 1 - SHARE_NOISE && isSettling(index)))
    )
  })
}

module.exports = { samplePaint, awaitsReveal, awaitsMotion }
