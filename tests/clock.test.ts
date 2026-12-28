import { describe, expect, test } from 'vitest'
import { ReadingClock, stillLimit, stillLimitForCode } from '../src/clock.ts'
import { AVERAGE_SPEED, countWords, inkFor, sayEstimate, sayTime } from '../src/reading.ts'

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0)

/** Lets time pass the way the app does it, a quarter of a second at a time. */
function pass(clock: ReadingClock, from: number, seconds: number, signEvery = 0): number {
  let now = from
  for (let ms = 250; ms <= seconds * 1000; ms += 250) {
    now = from + ms
    if (signEvery && ms % (signEvery * 1000) === 0) clock.sign(now)
    clock.tick(now)
  }
  return now
}

describe('three ways of reading the same 14 sections, 370 words each', () => {
  const words = Array<number>(14).fill(370)
  const read = (speed: number) => {
    const clock = new ReadingClock(words)
    let now = 1000
    words.forEach((count, i) => {
      clock.openSection(i, now)
      now = pass(clock, now, Math.round((count / speed) * 60), 5)
    })
    return clock.seconds()
  }

  test('reading normally: the whole time counts and every section is in full ink', () => {
    const seconds = read(AVERAGE_SPEED)
    expect(sayTime(sum(seconds))).toBe('21 minutes')
    expect(seconds.every((s, i) => inkFor(s, words[i]!) === 'enough')).toBe(true)
  })

  test('reading very fast, 500 words a minute: still full ink everywhere', () => {
    expect(read(500).every((s, i) => inkFor(s, words[i]!) === 'enough')).toBe(true)
  })

  test('scrolling to the bottom without opening anything: nothing counts', () => {
    const clock = new ReadingClock(words)
    pass(clock, 0, 20, 1)
    expect(clock.seconds()).toEqual(Array(14).fill(0))
  })

  test('pressing Next as fast as possible: a second each, and none of it counts as enough', () => {
    const clock = new ReadingClock(words)
    words.forEach((_, i) => clock.openSection(i, i * 400))
    clock.closeSection(14 * 400)
    expect(clock.seconds()).toEqual(Array(14).fill(1))
    expect(clock.seconds().every((s, i) => inkFor(s, words[i]!) === 'brief')).toBe(true)
  })
})

describe('when the clock stops', () => {
  test('in another tab', () => {
    const clock = new ReadingClock([400, 400])
    clock.openSection(0, 0)
    let now = pass(clock, 0, 10, 1)
    clock.setOnScreen(false, now)
    expect(clock.state(now)).toBe('away')
    now = pass(clock, now, 600)
    clock.setOnScreen(true, now)
    pass(clock, now, 5, 1)
    expect(clock.seconds()).toEqual([15, 0])
  })

  test('when nobody has touched anything for longer than a slow reader needs', () => {
    const clock = new ReadingClock([240])
    clock.openSection(0, 0)
    const now = pass(clock, 0, 3600)
    expect(clock.state(now)).toBe('still')
    expect(clock.seconds()).toEqual([130])
  })

  test('a slow reader or a screen reader who touches nothing is not cut off', () => {
    for (const words of [40, 240, 900]) {
      const clock = new ReadingClock([words])
      clock.openSection(0, 0)
      const needed = Math.round((words / 125) * 60)
      const now = pass(clock, 0, needed)
      expect(clock.state(now)).toBe('running')
      expect(clock.seconds()).toEqual([needed])
    }
  })

  test('it starts again at the next sign, without counting the gap', () => {
    const clock = new ReadingClock([60])
    clock.openSection(0, 0)
    let now = pass(clock, 0, 300)
    const before = clock.seconds()[0]!
    clock.sign(now)
    now = pass(clock, now, 10, 1)
    expect(clock.seconds()[0]).toBe(before + 10)
  })

  test('while the computer sleeps', () => {
    const clock = new ReadingClock([5000])
    clock.openSection(0, 0)
    clock.tick(250)
    clock.tick(3_600_000)
    expect(clock.seconds()[0]).toBeLessThanOrEqual(2)
  })

  test('closing a section stops it, and opening another gives the time to that one', () => {
    const clock = new ReadingClock([100, 100])
    clock.openSection(0, 0)
    let now = pass(clock, 0, 7, 1)
    clock.closeSection(now)
    now = pass(clock, now, 7, 1)
    clock.openSection(1, now)
    pass(clock, now, 3, 1)
    expect(clock.seconds()).toEqual([7, 3])
  })

  test('the limit is never under half a minute', () => {
    expect(stillLimit(0)).toBe(30_000)
    expect(stillLimit(400)).toBe(210_000)
  })
})

describe('a code change gets more time without movement', () => {
  const MINUTE = 60_000

  test('5 minutes for a short file, up to 10 for a long one, and never less than a document gets', () => {
    expect(stillLimitForCode(0)).toBe(5 * MINUTE)
    expect(stillLimitForCode(400)).toBe(5 * MINUTE)
    expect(stillLimitForCode(900)).toBe(stillLimit(900))
    expect(stillLimitForCode(50_000)).toBe(10 * MINUTE)
    for (let words = 0; words < 1100; words += 50) expect(stillLimitForCode(words)).toBeGreaterThanOrEqual(stillLimit(words))
  })

  test('staring at ten lines for 4 minutes counts, and a forgotten tab adds 5 minutes and no more', () => {
    const clock = new ReadingClock([60], undefined, stillLimitForCode)
    clock.openSection(0, 0)
    let now = pass(clock, 0, 240)
    expect(clock.state(now)).toBe('running')
    expect(clock.seconds()).toEqual([240])
    now = pass(clock, now, 3600)
    expect(clock.state(now)).toBe('still')
    expect(clock.seconds()).toEqual([300])
  })
})

test('a saved read carries on where it was', () => {
  const clock = new ReadingClock([100, 100], [5000, 0])
  clock.openSection(1, 90_000)
  pass(clock, 90_000, 2, 1)
  expect(clock.seconds()).toEqual([5, 2])
})

describe('words and how we say times', () => {
  test('counting words', () => {
    expect(countWords("It's a well-known plan: $48,000 by 3.5 weeks.")).toBe(8)
    expect(countWords('यह एक छोटा वाक्य है')).toBe(5)
    expect(countWords('我们需要一个新的计划')).toBe(7)
    expect(countWords('')).toBe(0)
  })

  test('measured time is never rounded up', () => {
    expect([1, 38, 59.9, 60, 72, 599, 659, 3599, 3600, 3900].map(sayTime)).toEqual([
      '1 second', '38 seconds', '59 seconds', '1 minute', '1 minute 12 seconds', '9 minutes 59 seconds',
      '10 minutes', '59 minutes', '1 hour', '1 hour 5 minutes',
    ])
  })

  test('the reader’s time is an estimate and says so', () => {
    expect([50, 238, 5236, 238 * 60, 238 * 89].map(sayEstimate)).toEqual([
      'less than a minute', 'about 1 minute', 'about 22 minutes', 'about 1 hour', 'about 1 hour 30 minutes',
    ])
  })
})
