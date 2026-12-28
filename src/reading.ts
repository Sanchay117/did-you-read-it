/**
 * How long reading takes, and how we say it.
 *
 * Both speeds come from one study: Marc Brysbaert, "How many words do we read
 * per minute?", Journal of Memory and Language, 2019.
 */
export const STUDY = 'https://doi.org/10.1016/j.jml.2019.104047'

/** The average for non-fiction in English. Most adults are between 175 and 300. */
export const AVERAGE_SPEED = 238

/**
 * The study's speed for scanning: looking for one word without taking in the rest.
 * Any slower than this counts as enough time, so even very fast readers are never marked down.
 */
export const SCANNING_SPEED = 650

const WORD = /[\p{L}\p{N}\p{M}]+(?:[’'.,:/_@-][\p{L}\p{N}\p{M}]+)*/gu
const CHINESE_OR_JAPANESE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu
const NO_SPACES_BETWEEN_WORDS = /[\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/gu

/** Counts words. Chinese is counted the way the study does it: 1.5 characters a word. */
export function countWords(text: string): number {
  let characters = 0
  const rest = text
    .replace(CHINESE_OR_JAPANESE, () => ((characters += 1 / 1.5), ' '))
    .replace(NO_SPACES_BETWEEN_WORDS, () => ((characters += 1 / 4.5), ' '))
  return Math.round(characters) + (rest.match(WORD)?.length ?? 0)
}

/** Seconds that even a very fast reader needs. Never less than one. */
export function enoughSeconds(words: number): number {
  return Math.max(1, (words / SCANNING_SPEED) * 60)
}

export type Ink = 'never' | 'brief' | 'enough'

/** What we can truthfully say about one section: it was never open, open for a moment, or open long enough to read. */
export function inkFor(seconds: number, words: number): Ink {
  if (seconds <= 0) return 'never'
  return seconds >= Math.floor(enoughSeconds(words)) ? 'enough' : 'brief'
}

const count = (n: number, thing: string) => `${n} ${thing}${n === 1 ? '' : 's'}`

/** Time that was measured. Always rounded down, so we never claim more than happened. */
export function sayTime(seconds: number): string {
  const whole = Math.floor(seconds)
  if (whole < 60) return count(whole, 'second')
  const minutes = Math.floor(whole / 60)
  if (minutes < 10) {
    const rest = whole % 60
    return rest ? `${count(minutes, 'minute')} ${count(rest, 'second')}` : count(minutes, 'minute')
  }
  if (minutes < 60) return count(minutes, 'minute')
  const rest = minutes % 60
  return rest ? `${count(Math.floor(minutes / 60), 'hour')} ${count(rest, 'minute')}` : count(minutes / 60, 'hour')
}

/** Whole minutes an average reader needs. At least 1. */
export function readerMinutes(words: number): number {
  return Math.max(1, Math.round(words / AVERAGE_SPEED))
}

/** Time we expect, which is an estimate, so it says "about". */
export function sayEstimate(words: number): string {
  if (words / AVERAGE_SPEED < 0.75) return 'less than a minute'
  const minutes = readerMinutes(words)
  if (minutes < 60) return `about ${count(minutes, 'minute')}`
  const rest = Math.round((minutes % 60) / 5) * 5
  const hours = Math.floor(minutes / 60) + (rest === 60 ? 1 : 0)
  return rest && rest < 60 ? `about ${count(hours, 'hour')} ${count(rest, 'minute')}` : `about ${count(hours, 'hour')}`
}
