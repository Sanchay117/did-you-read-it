/**
 * What this browser remembers: the document you are reading now, and the links you
 * sent. Your text stays here until you press send, so a refresh loses nothing and
 * we never see an unsent document.
 */
import { openLink, sendDocument, ServerTrouble, startReading } from './api.ts'
import { shortName, type CodeExtra } from './change.ts'
import { cutFor, pasteFor, sum } from './message.ts'
import { fingerprints, linkPart, lock, newKey, newSecret, unlock } from './seal.ts'
import { wordsIn, type Section, type SplitDocument } from './split.ts'

export interface Draft {
  title: string
  sections: Section[]
  sample: boolean
  key: string
  secret: string
  /** Our server gives this when it notes the start. Until then there is nothing to send. */
  id: string | null
  /** When its answer arrived, by this computer's clock. */
  notedAt: number
  /** Milliseconds on each section. */
  spent: number[]
  open: number | null
  cut: boolean
  /** They ask the reader to check the sections, or the files, that they never opened. */
  tell?: boolean
  timed: boolean
  note: string
  /** Only there when it is a code change. */
  code?: CodeExtra
  /** Only there when the text came out of a PDF. */
  pdf?: true
  /** Who asked them to read it here first, if someone did. It stays in this browser. */
  askedBy?: string
}

export interface SentItem {
  id: string
  key: string
  secret: string
  title: string
  sentAt: string
  /** Only there when it was a code change. */
  code?: {
    /** What goes in front of the link in a pull request. Empty when there is nothing to add to it. */
    paste: string
  }
  askedBy?: string
}

function load<T>(name: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(name) ?? 'null') as T | null
  } catch {
    return null
  }
}

/** If the browser won't let us save, everything still works until the page is closed. */
function save(name: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(name)
    else localStorage.setItem(name, JSON.stringify(value))
  } catch { /* nothing to do */ }
}

export const loadDraft = () => load<Draft>('dyri.draft')
export const saveDraft = (draft: Draft | null) => save('dyri.draft', draft)
export const loadSent = () => load<SentItem[]>('dyri.sent') ?? []
export const saveSent = (list: SentItem[]) => save('dyri.sent', list)

export function newDraft({ title, sections }: SplitDocument, sample: boolean, more: Pick<Draft, 'pdf' | 'code'> = {}): Draft {
  return {
    title, sections, sample,
    key: newKey(), secret: newSecret(), id: null, notedAt: 0,
    spent: sections.map(() => 0), open: 0, cut: false, timed: true, note: '',
    ...more,
  }
}

export const wordsOf = (draft: Draft) => draft.sections.map(wordsIn)

/** Whole seconds on each section. A section that was open at all has at least 1. */
export const secondsOf = (draft: Draft) =>
  draft.spent.map((ms) => (ms > 0 ? Math.max(1, Math.floor(ms / 1000)) : 0))

/** The sections that go in the link. */
export const keptOf = (draft: Draft) =>
  draft.cut ? cutFor(wordsOf(draft), secondsOf(draft)).kept : draft.sections.map((_, i) => i)

/** What the sections that don't go in the link are called. The reader sees these names, so the sender sees them first. */
export function cutNamesOf(draft: Draft): string[] {
  const kept = keptOf(draft)
  return draft.sections.flatMap(({ heading }, i) => (kept.includes(i) ? [] : [heading]))
}

/**
 * The names of the sections or files that were never opened, for the sender's note. None when the
 * time is left out: the reader's page works them out from the time, so nobody can make them up.
 */
export function neverOpened(draft: Draft): string[] {
  if (!draft.timed) return []
  const seconds = secondsOf(draft)
  return draft.sections.flatMap(({ heading }, i) => (seconds[i] ? [] : [heading]))
}

/** The names, as short as they can be. */
export function shortNames(names: string[], { sections, code }: Pick<Draft, 'sections' | 'code'>): string[] {
  const all = [...sections.map(({ heading }) => heading), ...(code?.aside ?? []).map(({ path }) => path)]
  return names.map((name) => shortName(name, all))
}

/** Tells our server that reading has started. Safe to call again if it failed. */
export async function noteStart(draft: Draft): Promise<Pick<Draft, 'id' | 'notedAt'>> {
  const id = await startReading(draft.secret, await fingerprints(draft.key, draft.sections, draft.code?.aside))
  return { id, notedAt: Date.now() }
}

/** Our database allows this much more than has passed on its own clock. We stay a little under it. */
const SLACK = 9

/** Seconds we would still have to wait before our server can confirm the time we want to show. */
export function secondsUnconfirmed(draft: Draft, now = Date.now()): number {
  if (!draft.id) return Infinity
  const seconds = secondsOf(draft)
  const claimed = sum(keptOf(draft).map((i) => seconds[i]!))
  return Math.max(0, claimed - SLACK - (now - draft.notedAt) / 1000)
}

const wait = (seconds: number) => new Promise((done) => setTimeout(done, seconds * 1000))

export async function send(draft: Draft): Promise<SentItem> {
  const { id, key, secret, title, pdf, code, askedBy } = draft
  if (!id) throw new ServerTrouble('unreachable', 'the start was never noted')
  const kept = keptOf(draft)
  const seconds = secondsOf(draft)
  const note = draft.note.trim()
  // Without the time there is no note about what they never opened, and then we don't even say that there was going to be one.
  const never = draft.tell && !draft.cut ? neverOpened(draft) : []
  const cutNames = cutNamesOf(draft)
  const body = await lock(key, id, {
    title, note, sample: draft.sample, sections: kept.map((i) => draft.sections[i]!),
    ...(cutNames.length && { cutNames }),
    ...(never.length && { tell: true as const }),
    ...(code && { code: { aside: code.aside } }),
    ...(pdf && { pdf }),
  })
  if (draft.timed) await wait(secondsUnconfirmed(draft))
  try {
    await sendDocument({
      id, secret, body, kept, timed: draft.timed, seconds: draft.timed ? kept.map((i) => seconds[i]!) : null,
    })
  } catch (error) {
    // The answer to our first try may have got lost on the way. If the link opens, it was sent.
    if (!(error instanceof ServerTrouble && error.kind === 'gone')) throw error
    const there = await openLink(id)
    if (!there) throw error
    await unlock(key, id, there.body)
  }
  return {
    id, key, secret, title, sentAt: new Date().toISOString(),
    ...(askedBy && { askedBy }),
    ...(code && { code: { paste: never.length || note ? pasteFor(shortNames(never, draft), note, draft.timed) : '' } }),
  }
}

export const linkFor = ({ id, key }: Pick<SentItem, 'id' | 'key'>) => `${location.origin}/r#${linkPart(id, key)}`
