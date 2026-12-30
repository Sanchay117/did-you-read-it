/**
 * Every sentence we say about a read, in one place.
 *
 * The rule for all of them: only say what we know. We know which sections were
 * open and for how long. We don't know if anyone read or understood them.
 */
import type { LeftIn } from './left-in.ts'
import { inkFor, readerMinutes, sayEstimate, sayMinutes, sayTime, sayTimeShort, type Ink } from './reading.ts'
import type { Section } from './split.ts'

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
 * "Less than a minute" counts as one. Something is still left to read, so we never say that all 5 of 5 are saved.
 */
function minutesSaved(before: number, after: number): number {
  return Math.max(0, readerMinutes(before) - Math.max(1, readerMinutes(after)))
}

/** What is left without the sections nobody spent enough time on, before anyone presses "Cut what I didn't read". */
export function cutFor(words: number[], seconds: number[]) {
  const inks = inksOf(words, seconds)
  const kept = inks.flatMap((ink, i) => (ink === 'enough' ? [i] : []))
  const saved = minutesSaved(sum(words), sum(kept.map((i) => words[i]!)))
  return {
    kept,
    cut: words.length - kept.length,
    never: inks.filter((ink) => ink === 'never').length,
    brief: inks.filter((ink) => ink === 'brief').length,
    saved,
    saves: together(`Saves them ${sayMinutes(saved)}.`),
  }
}

/** The same for the reader, who can hide those sections. Null when that wouldn't save them a minute. */
export function skipFor(words: number[], seconds: number[]) {
  const { kept, cut, saved } = cutFor(words, seconds)
  if (!kept.length || !cut || !saved) return null
  const left = sayEstimate(sum(kept.map((i) => words[i]!)))
  return {
    kept,
    takes: together(`It will take you ${left}.`),
    leaves: together(`${count(kept.length, 'section')}, ${left} instead of ${readerMinutes(sum(words))}.`),
    // The button says "what they read". This says what we know.
    shows: together(`${kept.length === 1 ? 'This one was' : `These ${kept.length} were`} open long enough to read. ${
      cut === 1 ? 'The other one is' : `The other ${cut} are`} hidden.`),
  }
}

const count = (n: number, thing: string) => `${n.toLocaleString('en')} ${thing}${n === 1 ? '' : 's'}`

/** What stands before a part of a list, to get "a, b and c". */
export const between = (i: number, all: number) => (i === 0 ? '' : i === all - 1 ? ' and ' : ', ')
const listed = (parts: string[]) => parts.map((part, i) => between(i, parts.length) + part).join('')

/**
 * The sender's note about the sections they never opened. Up to three names go inside the sentence.
 * More are only a number, because the list right below the note says which ones.
 */
export function noteFor(never: number, all: number): { before: string; after: string; named: boolean } {
  if (never <= 3) return { before: 'I never opened ', after: `. Please check ${never === 1 ? 'it' : 'these'} for me.`, named: true }
  return { before: together(`I never opened ${never === all ? 'any' : never} of these ${all} sections. Please check them for me.`), after: '', named: false }
}

/** The same note for the sender, before it goes out. */
export function sayNote(names: string[], all: number): string {
  const { before, after, named } = noteFor(names.length, all)
  return named ? before + listed(names.map((name) => `“${name}”`)) + after : before
}

/** The full stop after a title, unless it already ends in one: "Did you read it?" */
export const stopAfter = (title: string) => (/[.!?…]["'”’)]*$/.test(title) ? '' : '.')

// Left in by mistake? ----------------------------------------------------------------

export const sayThings = (things: number) => together(count(things, 'thing'))

/** Where something is: "Goals for the quarter, and in 1 more place". */
export const sayPlace = ({ section, more }: LeftIn, sections: Section[]) =>
  (section === null ? 'The title' : sections[section]!.heading) + (more ? together(`, and in ${count(more, 'more place')}`) : '')

/** So short that asking someone else to read it first would take longer than reading it. */
export const isShort = (words: number) => readerMinutes(words) <= 2
/** From this many minutes on we ask for something shorter. For less, that would be rude. */
const LONG = 10

/** As many as someone wants to read in a chat, and as long. */
const IN_A_REPLY = 3
const LONGEST_QUOTE = 60

/** A polite reply to whoever sent it, to paste in a chat or an email. Empty when it is short and nothing looks wrong: then just read it. */
export function replyFor(words: number, left: LeftIn[], sections: Section[], link: string): string {
  const takes = `It would take me ${sayEstimate(words)} to read.`
  const isLong = readerMinutes(words) >= LONG
  if (!left.length) {
    if (isShort(words)) return ''
    return `Thanks for sending this. ${takes} Could you read it here first, ${isLong ? 'and cut what I don’t need' : 'so I know which parts to focus on'}? ${link}`
  }
  const more = left.length - IN_A_REPLY
  // Only what we found, without the words around it. They know their own document, or they can search for it.
  const quotes = left.slice(0, IN_A_REPLY).map((line) => {
    const quote = line.found.join(' … ')
    return `- ${sayPlace({ ...line, more: 0 }, sections)}: “${quote.length > LONGEST_QUOTE ? `${quote.slice(0, LONGEST_QUOTE).replace(/\W+\w*$/, '')}…` : quote}”`
  })
  return [
    `Thanks for sending this. Before I read it, could you go through it once more? ${
      left.length === 1 ? 'This looks like it was left in by mistake:' : 'These look like they were left in by mistake:'}`,
    [...quotes, ...(more > 0 ? [`- and ${more} more`] : [])].join('\n'),
    ...(isShort(words) ? [] : [`${takes} If you read it here first, ${isLong ? 'you can also cut what I don’t need' : 'I’ll also know which parts to focus on'}: ${link}`]),
  ].join('\n\n')
}
