/**
 * Counts the time spent on each section.
 *
 * Only the open section gets time, and only while the page is on screen and the
 * reader shows some sign of being there. Everything here is plain numbers, so the
 * tests can run a 20 minute read in a millisecond.
 */

/** A slow reader: about half the average speed. */
const SLOW_SPEED = 120

/**
 * How long someone can sit still before the clock stops, in milliseconds.
 *
 * A person can read a whole section without touching anything, and a screen reader
 * gives us no sign at all. So the limit is the time a slow reader needs for that
 * section, plus a little, and never under half a minute.
 */
export function stillLimit(words: number): number {
  return Math.max(30, (words / SLOW_SPEED) * 60 + 10) * 1000
}

const MINUTE = 60_000

/**
 * The same for a file of code: 5 minutes, and up to 10 for a long file.
 *
 * People stare at code. A laptop shows about 35 lines of it here, and reviewers start
 * to miss things when they go faster than 500 lines an hour, so one careful screen
 * takes more than 4 minutes without touching anything. (SmartBear's study at Cisco:
 * https://smartbear.com/learn/code-review/best-practices-for-peer-code-review/)
 *
 * A long file gets the time of a slow reader, because someone who has it read out loud
 * gives no sign either. It stops at 10 minutes, so a forgotten tab can't add more than
 * that. We found no study on sitting still over code, so these numbers are our choice.
 */
export function stillLimitForCode(words: number): number {
  return Math.min(Math.max(stillLimit(words), 5 * MINUTE), 10 * MINUTE)
}

/** If the computer sleeps, the next tick comes late. A late tick never counts for more than this. */
const LONGEST_TICK = 2000

export type ClockState = 'running' | 'closed' | 'away' | 'still'

export class ReadingClock {
  readonly spent: number[]
  open: number | null = null

  private onScreen = true
  private lastSign = 0
  private lastTick = 0

  constructor(private readonly words: number[], spent?: number[], private readonly limitFor = stillLimit) {
    this.spent = words.map((_, i) => spent?.[i] ?? 0)
  }

  /** Opens a section and closes the one before it. */
  openSection(index: number, now: number): void {
    this.tick(now)
    this.open = index
    this.lastSign = now
    // Opening it is a fact on its own, even if they leave at once.
    this.spent[index] = Math.max(this.spent[index] ?? 0, 1)
  }

  closeSection(now: number): void {
    this.tick(now)
    this.open = null
  }

  /** A scroll, a tap, a key, a mouse move. */
  sign(now: number): void {
    this.tick(now)
    this.lastSign = now
  }

  /** The page was hidden or shown again. */
  setOnScreen(onScreen: boolean, now: number): void {
    this.tick(now)
    this.onScreen = onScreen
    if (onScreen) this.lastSign = now
  }

  state(now: number): ClockState {
    if (this.open === null) return 'closed'
    if (!this.onScreen) return 'away'
    return now - this.lastSign < this.limitFor(this.words[this.open] ?? 0) ? 'running' : 'still'
  }

  /** Call this often. Adds the time since the last call, if any of it counts. */
  tick(now: number): void {
    const since = now - this.lastTick
    const countsUntil = this.open === null ? 0 : this.lastSign + this.limitFor(this.words[this.open] ?? 0)
    if (this.open !== null && this.onScreen && since > 0 && this.lastTick < countsUntil) {
      const counted = Math.min(since, LONGEST_TICK, countsUntil - this.lastTick)
      this.spent[this.open] = (this.spent[this.open] ?? 0) + counted
    }
    this.lastTick = now
  }

  /** Whole seconds per section. A section that was open at all has at least 1. */
  seconds(): number[] {
    return this.spent.map((ms) => (ms > 0 ? Math.max(1, Math.floor(ms / 1000)) : 0))
  }
}
