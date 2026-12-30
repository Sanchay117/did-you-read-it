import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { CODE_SECONDS, EXAMPLE_SECTIONS, EXAMPLE_SLIP, EXAMPLE_TITLE, MISSED } from '../src/example.ts'
import { linesIn, patchOf, readChange, type Aside, type Change, type Why } from '../src/change.ts'
import { findLeftIn } from '../src/left-in.ts'
import {
  between, codeSideFor, codeSlipFor, cutFor, fileNoteFor, inksOf, noteFor, pasteFor, sayAll, sayAside, sayFileNote, sayNote, sayTrouble, sideFor, skipFor, slipFor, stopAfter, sum,
} from '../src/message.ts'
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
    for (const { section, parts } of MISSED) {
      expect(sample.sections[section]!.text.replaceAll('**', '')).toContain(parts.join(''))
      expect(EXAMPLE_SECTIONS[section]!.seconds).toBe(0)
    }
  })

  test('what is red there is what our list finds, and it doesn’t find the last one', () => {
    const found = findLeftIn(sample)
    const inSection = (section: number) => found.filter((line) => line.section === section).flatMap((line) => line.found)
    const [first, second, last] = MISSED as [(typeof MISSED)[0], (typeof MISSED)[0], (typeof MISSED)[0]]
    expect(inSection(first.section)[0]).toMatch(first.parts[1]!)
    expect(inSection(second.section)).toEqual([second.parts[1]])
    expect(last.parts).toHaveLength(1)
    expect(inSection(last.section)).toEqual([])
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

describe('"Read only what they read"', () => {
  const skip = (words: number[], seconds: number[]) => {
    const it = skipFor(words, seconds)
    return it && [plain(it.leaves), plain(it.takes), plain(it.shows)]
  }

  test('in the example, 22 minutes become 2', () => {
    expect(skipFor(words, seconds)!.kept).toEqual([0, 7, 13])
    expect(skip(words, seconds)).toEqual([
      '3 sections, about 2 minutes instead of 22.',
      'It will take you about 2 minutes.',
      'These 3 were open long enough to read. The other 11 are hidden.',
    ])
  })

  test('with one of them', () => {
    expect(skip([100, 1000], [99, 0])).toEqual([
      '1 section, less than a minute instead of 5.',
      'It will take you less than a minute.',
      'This one was open long enough to read. The other one is hidden.',
    ])
  })

  test('is only there when it saves something', () => {
    expect(skip([400, 400], [99, 99])).toBeNull() // nothing to hide
    expect(skip([400, 400], [0, 1])).toBeNull() // nothing would be left
    expect(skip([1000, 30], [99, 0])).toBeNull() // not even a minute
  })
})

describe('"Tell them what I didn’t open"', () => {
  const say = (names: string[], all = 14) => plain(sayNote(names, all))
  test('names up to three, and counts more', () => {
    expect(say(['Budget'])).toBe('I never opened “Budget”. Please check it for me.')
    expect(say(['Budget', 'Risks'])).toBe('I never opened “Budget” and “Risks”. Please check these for me.')
    expect(say(['Budget', 'Risks', 'Next steps'])).toBe('I never opened “Budget”, “Risks” and “Next steps”. Please check these for me.')
    expect(say(Array.from({ length: 11 }, () => 'Budget'))).toBe('I never opened 11 of these 14 sections. Please check them for me.')
    expect(say(Array.from({ length: 5 }, () => 'Budget'), 5)).toBe('I never opened any of these 5 sections. Please check them for me.')
  })
  test('the reader gets the same words', () => {
    expect(noteFor(11, 14)).toMatchObject({ named: false, after: '' })
    expect(noteFor(2, 14)).toMatchObject({ named: true, after: '. Please check these for me.' })
  })
})

describe('the example for code is a real change to this app, and only its time is made up', () => {
  const text = readFileSync('src/example-code.diff', 'utf8')
  const { title, sections, aside } = readChange(text) as Change
  const [, commit = ''] = /^commit ([0-9a-f]{40})\n/.exec(text) ?? []
  const git = (...args: string[]) =>
    execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null' } })
  const hasHistory = (() => {
    try { return git('cat-file', '-t', commit).trim() === 'commit' } catch { return false }
  })()

  test.skipIf(!hasHistory)('it is exactly what git prints, and the counts are git’s own', () => {
    expect(git('show', '--format=commit %H%n%n    %s%n', commit)).toBe(text)
    const counts = git('diff', '--numstat', `${commit}^`, commit).trim().split('\n').map((line) => line.split('\t'))
    expect(counts).toHaveLength(sections.length + aside.length)
    expect(plain(sayAll([...sections.map(patchOf), ...aside]))).toBe(
      `The whole change is ${counts.length} files: ${sum(counts.map(([added]) => Number(added))).toLocaleString('en')} lines added and ${sum(counts.map(([, removed]) => Number(removed)))} removed.`,
    )
  })

  test('the page shows those counts, and so does the link to it', () => {
    const times = sections.map(({ heading }) => CODE_SECONDS[heading] ?? 0)
    const slip = codeSlipFor({ lines: sections.map(linesIn), seconds: times, aside: aside.length, cut: 0 }, 'They')
    expect(plain(Object.values(slip).flat().join(' '))).toBe(
      'They spent 38 seconds on this. 1,707 lines changed in 17 files. 13 of 17 files were never opened. 2 more files aren’t counted.',
    )
    expect(plain(sayAside(aside))).toBe('1 lock file and 1 image')
    expect(title).toBe('Add the screens: paste, read, your own result, send, and the 38-second example')
    expect(sections.map(({ heading }) => heading)).toEqual(expect.arrayContaining(Object.keys(CODE_SECONDS)))
    expect(readFileSync('example-code.html', 'utf8')).toContain(`<meta property="og:title" content="${plain(`${slip.spent} ${slip.takes}`)}">`)
  })

  test('nobody’s name or address is in it', () => {
    expect(text).not.toMatch(/^Author|[\w.+-]+@[\w-]+\.\w{2,}|\/Users\//m)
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

test('a title that ends a sentence by itself gets no second full stop', () => {
  expect(['Team plan', 'Next steps, etc', 'What is NASA'].map(stopAfter)).toEqual(['.', '.', '.'])
  expect(['Did you read it?', 'We move in May.', 'We don’t have any details about your…', 'The “big one.”'].map(stopAfter)).toEqual(['', '', '', ''])
})

test('what stands at the end of a line', () => {
  expect(plain(sideFor(0, 400))).toBe('Never opened')
  expect(plain(sideFor(0, 400, true))).toBe('Not opened yet')
  expect(plain(sideFor(3, 402))).toBe('3 seconds for 402 words')
  expect(plain(sideFor(130, 402))).toBe('2 min 10 sec')
})

describe('a code change', () => {
  const slip = (lines: number[], seconds: number[] | null, aside = 0, cut = 0, by: 'You' | 'They' = 'They') =>
    plain(Object.values(codeSlipFor({ lines, seconds, aside, cut }, by)).flat().join(' '))

  test('says the time, the size and the files that were never opened', () => {
    const lines = [500, 402, 398, 300, ...Array<number>(19).fill(0)]
    expect(slip(lines, [20, 2, 10, 6, ...Array<number>(19).fill(0)])).toBe(
      'They spent 38 seconds on this. 1,600 lines changed in 23 files. 19 of 23 files were never opened.',
    )
    expect(slip([1], [4], 1, 0, 'You')).toBe('You spent 4 seconds on this. 1 line changed in 1 file. It was opened. 1 more file isn’t counted.')
    expect(slip([5, 5], null, 3)).toBe('No time is shown here. 10 lines changed in 2 files. 3 more files aren’t counted.')
    expect(slip([5, 5], [1, 1], 0, 2)).toBe('They spent 2 seconds on this. 10 lines changed in 2 files. Both files were opened. They left 2 files out.')
  })

  test.each([
    [[0], 'It was never opened.'],
    [[9], 'It was opened.'],
    [[0, 0], 'Neither file was opened.'],
    [[9, 0], '1 of 2 files was never opened.'],
    [[9, 9], 'Both files were opened.'],
    [[0, 0, 0], 'None of the 3 files were opened.'],
    [[9, 0, 0], '2 of 3 files were never opened.'],
    [[1, 1, 1], 'All 3 files were opened.'],
  ])('%j', (seconds, sentence) => {
    expect(plain(codeSlipFor({ lines: seconds.map(() => 9), seconds, aside: 0, cut: 0 }, 'They').small.join(' '))).toBe(sentence)
  })

  test('a file’s line has the two facts, and no opinion about them', () => {
    expect(plain(codeSideFor(2, 402))).toBe('2 seconds for 402 lines')
    expect(plain(codeSideFor(130, 1))).toBe('2 min 10 sec for 1 line')
    expect(plain(codeSideFor(0, 402))).toBe('Never opened')
    expect(plain(codeSideFor(0, 402, true))).toBe('Not opened yet')
    expect(plain(codeSideFor(2, 402, true))).toBe('2 seconds')
  })

  test('no minutes needed, no "long enough", and nothing about reading, anywhere', () => {
    for (const seconds of [[0, 0, 0], [1, 0, 900], [900, 900, 900], null]) {
      for (const by of ['You', 'They'] as const) {
        const all = slip([400, 1, 9000], seconds, 2, 0, by) + (seconds ?? []).map((s) => codeSideFor(s, 400)).join(' ')
        expect(all).not.toMatch(/enough|briefly|will take|about|\bread\b|understood|skimmed/i)
      }
    }
  })

  test('the sender’s note names the files', () => {
    const note = (names: string[]) => {
      const { before, after, below } = fileNoteFor(names.length)
      return plain(before + (below ? '...' : names.map((name, i) => between(i, names.length) + name).join('')) + after)
    }
    expect(note(['pay.ts'])).toBe('I never opened pay.ts. Please look closely at it.')
    expect(note(['payments.ts', 'auth.ts'])).toBe('I never opened payments.ts and auth.ts. Please look closely at these.')
    expect(note(['a.ts', 'b.ts', 'c.ts'])).toBe('I never opened a.ts, b.ts and c.ts. Please look closely at these.')
    expect(note(['a', 'b', 'c', 'd'])).toBe('I never opened these 4 files. Please look closely at them:...')
  })

  test('the sender sees the note in one line', () => {
    expect(plain(sayFileNote(['pay.ts']))).toBe('I never opened pay.ts. Please look closely at it.')
    expect(plain(sayFileNote(['payments.ts', 'auth.ts']))).toBe('I never opened payments.ts and auth.ts. Please look closely at these.')
    expect(plain(sayFileNote(['a', 'b', 'c', 'd']))).toBe('I never opened these 4 files. Please look closely at them.')
  })

  test('to paste in a pull request: the note, the sender’s own line, and then the link', () => {
    expect(pasteFor(['payments.ts', 'auth.ts'], 'I read this in my editor.', true)).toBe(
      'I never opened `payments.ts` and `auth.ts`. Please look closely at these.\n\nI read this in my editor.\n\nHow long I had each file open: ',
    )
    expect(pasteFor(['a.ts', 'b.ts', 'c`.ts', 'd.ts'], '', true)).toBe(
      'I never opened these 4 files. Please look closely at them:\n\n- `a.ts`\n- `b.ts`\n- `` c`.ts ``\n- `d.ts`\n\nHow long I had each file open: ',
    )
    expect(pasteFor([], 'Read on paper.', false)).toBe('Read on paper.\n\nThe change: ')
  })

  test('the files that aren’t counted', () => {
    const file = (why: Why): Aside => ({ path: 'x', why, added: 1, removed: 1 })
    expect(plain(sayAside([file('image'), file('lock'), file('image')]))).toBe('1 lock file and 2 images')
    expect(plain(sayAside([file('deleted'), file('built'), file('renamed'), file('renamed')]))).toBe('1 built file, 1 deleted file and 2 files that were only renamed')
  })

  test('what is wrong comes with the limit and a way out', () => {
    expect(plain(sayTrouble({ trouble: 'files', count: 81 }))).toMatch(/^That is 81 files\. We take up to 80,/)
    expect(plain(sayTrouble({ trouble: 'size', bytes: 1_234_567 }))).toMatch(/^That is 1,235 KB of code\. We take up to 500 KB,/)
    expect(plain(sayTrouble({ trouble: 'broken', path: 'src/pay.ts' }))).toBe('Part of this change is missing or damaged, in src/pay.ts. Copy all of it again.')
    expect(plain(sayTrouble({ trouble: 'broken', path: '' }))).toBe('Part of this change is missing or damaged. Copy all of it again.')
    expect(plain(sayTrouble({ trouble: 'nothing', aside: [{ path: 'yarn.lock', why: 'lock', added: 9, removed: 0 }] }))).toBe('There is nothing here to go through, only 1 lock file.')
  })
})
