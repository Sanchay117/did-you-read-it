import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { EXAMPLE_SECTIONS, EXAMPLE_SLIP, EXAMPLE_TITLE, STILL_IN_THERE } from '../src/example.ts'
import { cutFor, inksOf, sideFor, slipFor, sum } from '../src/message.ts'
import { splitDocument, wordsIn } from '../src/split.ts'

const plain = (text: string) => text.replaceAll('\u00a0', ' ')
const sample = splitDocument(readFileSync('src/sample.md', 'utf8'))
const words = sample.sections.map(wordsIn)
const seconds = EXAMPLE_SECTIONS.map((section) => section.seconds)

describe('the 38-second example is true to our own rules', () => {
  test('the first screen shows the same thing as the example page', () => {
    expect(sample.title).toBe(EXAMPLE_TITLE)
    expect(sample.sections.map((section) => section.heading)).toEqual(EXAMPLE_SECTIONS.map((section) => section.heading))
    expect(slipFor({ words, seconds, cut: 0 }, 'They')).toEqual(EXAMPLE_SLIP)
    expect(sum(seconds)).toBe(38)
  })

  test('the three opened sections were open long enough, and the other eleven never', () => {
    const inks = inksOf(words, seconds)
    expect(inks.filter((ink) => ink === 'enough')).toHaveLength(3)
    expect(inks.filter((ink) => ink === 'never')).toHaveLength(11)
  })

  test('the lines nobody noticed are really in there, in sections that were never opened', () => {
    expect(STILL_IN_THERE.length).toBeGreaterThan(1)
    for (const line of STILL_IN_THERE) {
      const at = sample.sections.findIndex(({ text }) => text.replaceAll('**', '').includes(line))
      expect(EXAMPLE_SECTIONS[at], line).toMatchObject({ seconds: 0 })
    }
  })

  test('cutting leaves three sections and saves the reader 20 minutes', () => {
    const plan = cutFor(words, seconds)
    expect(plan.kept).toEqual([0, 7, 13])
    expect(plain(plan.saves)).toBe('Saves them about 20 minutes.')
    const kept = slipFor({ words: plan.kept.map((i) => words[i]!), seconds: plan.kept.map((i) => seconds[i]!), cut: plan.cut }, 'They')
    expect(plain(Object.values(kept).flat().join(' '))).toBe(
      'They spent 38 seconds on this. It will take you about 2 minutes. They cut 11 of 14 sections before sending. The other 3 were open long enough to read.',
    )
  })
})

describe('what cutting saves', () => {
  const saves = (kept: number, cut: number) => plain(cutFor([kept, cut], [999, 0]).saves)

  test('fits the two times people see', () => {
    expect(saves(476, 4760)).toBe('Saves them about 20 minutes.') // about 22 becomes about 2
    expect(saves(400, 60)).toBe('Saves them less than a minute.') // about 2 stays about 2
    expect(saves(100, 60)).toBe('Saves them less than a minute.') // less than one stays less than one
  })

  test('is never all of it, because something is still left to read', () => {
    expect(saves(117, 1109)).toBe('Saves them about 4 minutes.') // about 5 becomes less than one
    expect(saves(170, 230)).toBe('Saves them about 1 minute.') // about 2 becomes less than one
    expect(saves(170, 100)).toBe('Saves them less than a minute.') // about 1 becomes less than one
  })

  test('adds up at any size', () => {
    const minutes = (text: string) => Number(/about (\d+) minute/.exec(plain(text))?.[1] ?? 0)
    const takes = (words: number) => minutes(slipFor({ words: [words], seconds: [999], cut: 0 }, 'You').takes)
    for (let kept = 10; kept < 3000; kept += 70) {
      for (let cut = 10; cut < 6000; cut += 130) {
        const adds = minutes(saves(kept, cut)) + Math.max(1, takes(kept))
        expect(adds, `${kept} words stay, ${cut} go`).toBe(Math.max(1, takes(kept + cut)))
      }
    }
  })
})

describe('we only say what we know', () => {
  const opened = (list: number[]) => plain(slipFor({ words: list.map(() => 400), seconds: list, cut: 0 }, 'They').small.join(' '))
  test.each([
    [[60], 'It was open long enough to read.'],
    [[3], 'It was open only briefly.'],
    [[0], 'It was never opened.'],
    [[60, 60], 'Both sections were open long enough to read.'],
    [[0, 0], 'Neither section was opened.'],
    [[3, 3], 'Both sections were open only briefly.'],
    [[0, 3], '1 of 2 sections was never opened. The other one was open only briefly.'],
    [[60, 60, 60], 'All 3 sections were open long enough to read.'],
    [[0, 0, 0], 'None of the 3 sections were opened.'],
    [[60, 3, 60], 'All 3 sections were opened, 1 of them only briefly.'],
    [[0, 3, 60], '1 of 3 sections was never opened. 1 more was open only briefly.'],
    [[0, 0, 3, 3, 60], '2 of 5 sections were never opened. 2 more were open only briefly.'],
    [[0, 0, 3, 3], '2 of 4 sections were never opened. The other 2 were open only briefly.'],
  ])('%j', (list, sentence) => {
    expect(opened(list)).toBe(sentence)
  })

  test('never a word about reading or understanding in what we claim', () => {
    for (const by of ['You', 'They'] as const) {
      for (const list of [[0, 0, 0], [3, 0, 60], [60, 60, 60]]) {
        const all = Object.values(slipFor({ words: [400, 400, 400], seconds: list, cut: 1 }, by)).flat().join(' ')
        expect(all).not.toMatch(/didn.t|did not|understood|skimmed|only read/i)
      }
    }
  })

  test('what was cut comes first, so the rest can’t sound like praise for all of it', () => {
    const small = (by: 'You' | 'They', seconds: number[] | null, cut: number) =>
      slipFor({ words: (seconds ?? [60, 60]).map(() => 400), seconds, cut }, by).small.map(plain)
    expect(small('They', [60, 60, 60], 3)).toEqual(['They cut 3 of 6 sections before sending.', 'The other 3 were open long enough to read.'])
    expect(small('They', [60], 1)).toEqual(['They cut 1 of 2 sections before sending.', 'The other one was open long enough to read.'])
    expect(small('They', null, 1)).toEqual(['They cut 1 of 3 sections before sending.'])
    // Our own button never leaves a section that wasn't opened. Someone who edits the page can.
    expect(small('They', [60, 0], 1)).toEqual(['They cut 1 of 3 sections before sending.', '1 of 2 sections was never opened.'])
    expect(small('They', [60, 60], 0)).toEqual(['Both sections were open long enough to read.'])
  })

  test('the sender knows that the names of what they cut go along', () => {
    const cut = (count: number) => plain(slipFor({ words: [400], seconds: [60], cut: count }, 'You').small[0]!)
    expect(cut(1)).toBe('You cut 1 of 2 sections. They will see only its name.')
    expect(cut(5)).toBe('You cut 5 of 6 sections. They will see only the names.')
  })

  test('with the time left out there is no number and no hint', () => {
    const slip = slipFor({ words, seconds: null, cut: 0 }, 'They')
    expect(plain(slip.spent)).toBe('No time is shown here.')
    expect(slip.small).toEqual([])
  })
})

test('what stands at the end of a line', () => {
  expect(plain(sideFor(0, 400))).toBe('Never opened')
  expect(plain(sideFor(0, 400, true))).toBe('Not opened yet')
  expect(plain(sideFor(3, 402))).toBe('3 seconds for 402 words')
  expect(plain(sideFor(130, 402))).toBe('2 min 10 sec')
})
