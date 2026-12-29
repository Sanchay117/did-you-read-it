/**
 * Every sentence we say about a read, in one place.
 *
 * The rule for all of them: only say what we know. We know which sections were
 * open and for how long. We don't know if anyone read or understood them.
 */
import { inkFor, readerMinutes, sayEstimate, sayMinutes, sayTime, sayTimeShort, type Ink } from './reading.ts'

export interface Facts {
  /** Words in each section that is shown. */
  words: number[]
  /** Seconds on each of them, or null when the sender left the time out. */
  seconds: number[] | null
  /** How many sections were cut before sending. */
  cut: number
}

export interface SlipText {
  spent: string
  takes: string
  /** The smaller lines below those two, in this order. */
  small: string[]
}

export const sum = (list: number[]) => list.reduce((a, b) => a + b, 0)

/** Keeps a number and its unit on one line. */
export const together = (text: string) => text.replace(/(\d) (?=\p{L})/gu, '$1\u00a0')

export const inksOf = (words: number[], seconds: number[]): Ink[] =>
  words.map((count, i) => inkFor(seconds[i] ?? 0, count))

function sayOpened(inks: Ink[]): string {
  const all = inks.length
  const never = inks.filter((ink) => ink === 'never').length
  const brief = inks.filter((ink) => ink === 'brief').length
  if (all === 1) {
    return never ? 'It was never opened.' : brief ? 'It was open only briefly.' : 'It was open long enough to read.'
  }
  const every = all === 2 ? 'Both sections' : `All ${all} sections`
  if (never === all) return all === 2 ? 'Neither section was opened.' : `None of the ${all} sections were opened.`
  if (never) {
    const rest = never + brief < all ? `${brief} more` : brief === 1 ? 'The other one' : `The other ${brief}`
    const more = brief ? ` ${rest} ${brief === 1 ? 'was' : 'were'} open only briefly.` : ''
    return `${never} of ${all} sections ${never === 1 ? 'was' : 'were'} never opened.${more}`
  }
  if (brief === all) return `${every} were open only briefly.`
  if (brief) return `${every} were opened, ${brief} of them only briefly.`
  return `${every} were open long enough to read.`
}

/** After a cut. "All 3 sections were open long enough" would sound like praise for a document with half of it gone. */
function sayRest(inks: Ink[]): string {
  if (inks.some((ink) => ink !== 'enough')) return sayOpened(inks)
  return inks.length === 1 ? 'The other one was open long enough to read.' : `The other ${inks.length} were open long enough to read.`
}

/** The words on the yellow slip. The sender reads "You", the reader reads "They", and the facts are the same. */
export function slipFor({ words, seconds, cut }: Facts, by: 'You' | 'They'): SlipText {
  const inks = seconds && inksOf(words, seconds)
  const cutText = `${by} cut ${cut} of ${words.length + cut} sections`
  return {
    spent: seconds
      ? together(`${by} spent ${sayTime(sum(seconds))} on\u00a0this.`)
      : by === 'You' ? 'No time will be shown.' : 'No time is shown here.',
    takes: together(`It will take ${by === 'You' ? 'them' : 'you'} ${sayEstimate(sum(words))}.`),
    small: [
      // The sender should know that a name goes along before they press send. It can say a lot, like "Layoffs".
      cut ? (by === 'You' ? `${cutText}. They will see only ${cut === 1 ? 'its name' : 'the names'}.` : `${cutText} before sending.`) : '',
      inks ? (cut ? sayRest(inks) : sayOpened(inks)) : '',
    ].filter(Boolean).map(together),
  }
}

/** What stands at the end of a section's line. */
export function sideFor(seconds: number, words: number, yet = false): string {
  const ink = inkFor(seconds, words)
  if (ink === 'never') return yet ? 'Not opened yet' : 'Never opened'
  const time = sayTimeShort(seconds)
  return together(ink === 'brief' && !yet ? `${time} for ${words} words` : time)
}

/**
 * The minutes that cutting saves. People see the time before and after, so 22 and 2 have to make 20.
 * But "less than a minute" is not a number to subtract, and then we count the words that are gone.
 */
function minutesSaved(before: number, after: number): number {
  const gone = readerMinutes(before - after)
  return gone && readerMinutes(after) ? readerMinutes(before) - readerMinutes(after) : gone
}

/** What "Cut what I didn't read" would do, before anyone presses it. */
export function cutFor(words: number[], seconds: number[]) {
  const inks = inksOf(words, seconds)
  const kept = inks.flatMap((ink, i) => (ink === 'enough' ? [i] : []))
  return {
    kept,
    cut: words.length - kept.length,
    never: inks.filter((ink) => ink === 'never').length,
    brief: inks.filter((ink) => ink === 'brief').length,
    saves: together(`Saves them ${sayMinutes(minutesSaved(sum(words), sum(kept.map((i) => words[i]!))))}.`),
  }
}
