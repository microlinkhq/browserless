'use strict'

const { default: test } = require('ava')

const createPace = require('../src/frames/pace')

const FRAMES = 60
const CUT_DRAW = Symbol('cut draw')

const draw = ({ cost, time, timeBy = () => time, frames = FRAMES }) => {
  let elapsed = 0
  const timeLeft = frame => timeBy(frame) - elapsed
  const nextFrame = createPace({ frames, elapsed: () => elapsed, timeLeft })
  const drawn = []
  let end
  for (let frame = 0; frame < frames; frame = nextFrame(frame)) {
    const drawCost = cost({ frame, draw: drawn.length })
    if (drawn.length > 0 && drawCost > timeLeft(frame)) {
      end = CUT_DRAW
      break
    }
    elapsed += drawCost
    drawn.push(frame)
  }
  const gaps = drawn.slice(1).map((frame, i) => frame - drawn[i])
  const medianGap = gaps.toSorted((a, b) => a - b)[gaps.length >> 1]
  const holds = [...gaps, frames - drawn.at(-1)]
  const longestHold = Math.max(...holds)
  return {
    drawn,
    end,
    holds,
    longestHold,
    used: elapsed / time,
    isEven: longestHold <= Math.max(3, 2 * medianGap)
  }
}

const everyFrame = Array.from({ length: FRAMES }, (_, frame) => frame)

for (const [name, cost, time] of [
  ['steady draws', () => 290, 17400],
  ['a slow first draw', ({ draw }) => (draw === 0 ? 2000 : 50), 6000],
  ['one slow draw', ({ draw }) => (draw === 20 ? 1050 : 45), 4000],
  ['a long stall at the start', ({ draw }) => (draw === 3 ? 4000 : 100), 10000],
  ['a long stall in the middle', ({ draw }) => (draw === 30 ? 3000 : 120), 10200]
]) {
  test(`${name} that fit drop no frame`, t => {
    t.deepEqual(draw({ cost, time }).drawn, everyFrame)
  })
}

for (const cost of [310, 600, 900, 1500, 3000]) {
  test(`draws that cost ${cost}ms are even and use the time`, t => {
    const { holds, used, isEven, end } = draw({ cost: () => cost, time: 18000 })
    t.true(isEven, holds.join())
    t.true(used <= 1 && used > 1 - cost / 18000 - 1e-9, String(used))
    t.not(end, CUT_DRAW)
  })
}

test('the last draw that fits is drawn', t => {
  t.deepEqual(draw({ cost: () => 3500, time: 7200 }).drawn, [0, 30])
})

test('the first gap after the sample is the one the rest of the clip keeps', t => {
  const { holds } = draw({ cost: () => 900, time: 18000 })
  t.true(
    holds.slice(1).every(hold => hold === 3 || hold === 4),
    holds.join()
  )
})

for (const [name, noise, shortest] of [
  ['noisy draws', [0, 300, -200, 100, -100], 4000],
  ['cheap and heavy draws that alternate', [-450, 450], 10000],
  ['one slow draw in three', [750, -375, -375], 8000]
]) {
  test(`${name} are even to the end of the clip`, t => {
    for (let time = shortest; time <= 18000; time += 250) {
      const { holds, used, isEven } = draw({
        cost: ({ draw }) => 900 + noise[draw % noise.length],
        time
      })
      t.true(isEven, `${time}: ${holds}`)
      t.true(used <= 1 && used >= 0.75, `${time}: ${used}`)
    }
  })
}

test('two slow draws in a row change the plan', t => {
  const { drawn } = draw({ cost: ({ draw }) => (draw < 20 ? 45 : 900), time: 18000 })
  t.deepEqual(drawn.slice(0, 22), everyFrame.slice(0, 22))
  t.true(drawn[22] - drawn[21] > 1, drawn.join())
})

test('a page that turns heavy still ends in time and evenly', t => {
  const { holds, used, isEven } = draw({
    cost: ({ frame }) => (frame < 30 ? 60 : 900),
    time: 18000
  })
  t.true(isEven, holds.join())
  t.true(used <= 1 && used >= 0.8, String(used))
})

test('a page that turns heavy near its end does not freeze', t => {
  const { holds, longestHold } = draw({
    cost: ({ frame }) => (frame < 52 ? 100 : 1200),
    time: 9000
  })
  t.true(longestHold <= 4, holds.join())
})

for (const [name, cost, time, atLeast, longest] of [
  ['two stalls in a row', ({ draw }) => (draw === 10 || draw === 11 ? 1500 : 120), 10400, 42, 12],
  ['a heavy start', ({ frame }) => (frame < 10 ? 1500 : 40), 10800, 38, 12],
  ['three slow first draws', ({ draw }) => (draw < 3 ? 2000 : 50), 10800, 16, 15],
  ['a page that turns cheap', ({ frame }) => (frame < 30 ? 600 : 30), 10800, 29, 4]
]) {
  test(`after ${name}, every frame is drawn again`, t => {
    const { drawn, holds, longestHold } = draw({ cost, time })
    t.true(drawn.length >= atLeast, String(drawn.length))
    t.true(longestHold <= longest, holds.join())
    t.deepEqual(drawn.slice(-5), everyFrame.slice(-5))
  })
}

test('a long clip forgets how heavy it was', t => {
  const frames = 300
  const { holds } = draw({
    frames,
    cost: ({ frame }) => (frame < 150 ? 900 : 30),
    time: 36000
  })
  t.true(
    holds.slice(-100).every(hold => hold === 1),
    holds.join()
  )
})

test('the time of the frame each draw lands on is the one that counts', t => {
  const time = 10000
  const perFrameLeft = 50
  const timeBy = frame => time - perFrameLeft * (FRAMES - frame)
  const { drawn, end } = draw({ cost: () => 900, time, timeBy })
  t.deepEqual(drawn.length, 10)
  t.not(end, CUT_DRAW)
})

test('a draw is never planned past its own time', t => {
  const timeBy = frame => 100 * frame
  const { drawn, end } = draw({ cost: () => 60, time: 6000, timeBy: f => timeBy(f) - 2000 })
  t.not(end, CUT_DRAW)
  t.true(drawn.length > 1)
})

test('no time left draws only the first frame', t => {
  t.deepEqual(draw({ cost: () => 900, time: 500 }).drawn, [0])
})

test('a clip of one frame draws it', t => {
  t.deepEqual(draw({ cost: () => 900, time: 18000, frames: 1 }).drawn, [0])
})

test('a limit that stays flat and then rises does not freeze the middle of the clip', t => {
  const frames = 150
  const timeBy = frame => Math.max(5500, Math.min(10300, 8600 - 98 * (frames - frame)))
  const { drawn, holds, longestHold, end } = draw({ cost: () => 700, time: 10300, timeBy, frames })
  t.not(end, CUT_DRAW)
  t.true(drawn.length >= 11, drawn.join())
  t.true(longestHold <= 25, holds.join())
})

test('a draw is checked at the frame it lands on, with the longer gaps first', t => {
  const timeBy = frame => (frame < 7 ? 300 : 500)
  const { drawn, end } = draw({ cost: () => 100, time: 500, timeBy, frames: 11 })
  t.not(end, CUT_DRAW)
  t.deepEqual(drawn, [0, 1, 4, 7, 9])
})

test('planning a long clip checks few frames, even when most do not fit', t => {
  const frames = 18000
  const time = 10 * (frames / 2)
  let checks = 0
  const timeBy = () => {
    checks++
    return time
  }
  const { drawn } = draw({ cost: () => 10, time, timeBy, frames })
  t.is(drawn.length, frames / 2)
  t.true(checks < 50 * frames, String(checks))
})

test('the sample is skipped when it would take the time of every later draw', t => {
  const timeBy = frame => (frame < 40 ? 250 : 300)
  const { drawn, end } = draw({ cost: () => 100, time: 300, timeBy })
  t.not(end, CUT_DRAW)
  t.deepEqual(drawn, [0, 20, 40])
})

test('the sample is skipped when its own frame does not have the time', t => {
  const timeBy = frame => (frame < 10 ? 500 : 2000)
  const { drawn, end } = draw({ cost: () => 300, time: 2000, timeBy })
  t.not(end, CUT_DRAW)
  t.deepEqual(drawn, [0, 10, 20, 30, 40, 50])
  const fitsExactly = frame => (frame < 10 ? 600 : 2000)
  t.is(draw({ cost: () => 300, time: 2000, timeBy: fitsExactly }).drawn[1], 1)
})

test('the sample counts the time of the frame that follows it', t => {
  const timeBy = frame => (frame < 31 ? 250 : 300)
  t.deepEqual(draw({ cost: () => 100, time: 300, timeBy }).drawn, [0, 1, 31])
})
