/**
 * Turns pasted text into a title and sections.
 *
 * People paste from everywhere: chat answers with ## headings, documents with
 * numbered headings, and emails with no headings at all. We look for the kind of
 * heading the text uses, and if there is none we cut it at paragraphs.
 */
import { countWords } from './reading.ts'

export interface Section {
  heading: string
  text: string
}

export interface SplitDocument {
  title: string
  sections: Section[]
}

/** About 40 pages. */
export const MOST_CHARACTERS = 100_000
/** The database takes 80. We stay under it. */
const MOST_SECTIONS = 60
/** Longer than this and "opened" stops meaning much, so we cut it into parts. */
const LONGEST_SECTION = 1200
/** The size we aim for when we have to cut by ourselves. */
const PART = 220

export const wordsIn = (section: Section) => countWords(section.heading) + countWords(section.text)

/** Plain text only: no hidden characters, no tricks with writing direction, no pile of empty lines. */
export function clean(raw: string): string {
  return raw
    .normalize('NFC')
    .replace(/\r\n?|[\u2028\u2029]/g, '\n')
    .replace(/[\u00a0\u2000-\u200a\u202f\u205f\u3000]/g, ' ')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u200b\u200e\u200f\u2060\ufeff\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

// Finding headings ------------------------------------------------------------

type Kind = 'marked' | 'numbered' | 'named' | 'bold' | 'capitals' | 'short'
interface Heading {
  line: number
  /** Lines the heading takes up. Two when it is underlined with === or ---. */
  size: number
  kind: Kind
  level: number
  text: string
}

const BULLET = /^\s*(?:[-*+•·▪◦‣]|\d{1,3}[.)]|[a-z][.)])\s+/
const SENTENCE_END = /[.!?,;:…。！？]["'”’)]*$/
const plainHeading = (text: string) =>
  text.replace(/^#+\s*|\s*#+$/g, '').replace(/\*\*|__|`/g, '').replace(/^\*(.+)\*$/, '$1').trim()

function findHeadings(lines: string[]): Heading[] {
  const found: Heading[] = []
  const looseText = lines.some((line, i) => !line && i > 0)
  let inCode = false

  const nextWithText = (from: number) => lines.findIndex((line, i) => i > from && line.trim() !== '')

  lines.forEach((raw, i) => {
    const line = raw.trim()
    if (/^(```|~~~)/.test(line)) inCode = !inCode
    if (inCode || !line) return
    const add = (kind: Kind, level: number, text: string, size = 1) =>
      found.push({ line: i, size, kind, level, text: plainHeading(text) })

    const marked = /^(#{1,6})\s+(\S.*)$/.exec(line)
    if (marked) return void add('marked', marked[1]!.length, marked[2]!)
    if (line.length > 90) return

    const before = lines[i - 1]?.trim() ?? ''
    const after = lines[i + 1]?.trim() ?? ''
    if (!before && !BULLET.test(raw) && !SENTENCE_END.test(line) && /^(={3,}|-{3,})$/.test(after))
      return void add('marked', after[0] === '=' ? 1 : 2, line, 2)

    const underTheTitle = i === 1 && before.length <= 90 && !SENTENCE_END.test(before)
    const startsFresh =
      !before || underTheTitle || BULLET.test(before) || (!looseText && (before.length > 80 || SENTENCE_END.test(before)))
    const nextIndex = nextWithText(i)
    const next = nextIndex < 0 ? '' : lines[nextIndex]!.trim()
    if (!startsFresh || !next) return

    if (/^(\*\*|__)[^*_].*\1:?$/.test(line) && !SENTENCE_END.test(plainHeading(line).replace(/:$/, '')))
      return void add('bold', 1, line.replace(/:$/, ''))

    const numbered = /^(\d{1,2}(?:\.\d{1,2}){0,3})[.):]?\s+(\p{Lu}.*|\p{Lo}.*)$/u.exec(line)
    if (numbered && !SENTENCE_END.test(line)) {
      const depth = numbered[1]!.split('.').length
      const nextNumber = /^(\d{1,2}(?:\.\d{1,2}){0,3})[.):]?\s/.exec(next)
      const listGoesOn = nextNumber !== null && nextNumber[1]!.split('.').length === depth
      if (!listGoesOn) return void add('numbered', depth, line)
      return
    }
    if (/^(section|chapter|part|appendix|phase|step|annex)\s+(\d+|[ivxlc]+|[a-z])\b/i.test(line) && !/[.!?,;]$/.test(line))
      return void add('named', 1, line)

    if (BULLET.test(raw) || SENTENCE_END.test(line)) return
    const letters = line.replace(/[^\p{L}]/gu, '')
    if (letters.length >= 4 && letters === letters.toUpperCase() && letters !== letters.toLowerCase())
      return void add('capitals', 1, line)

    const isShort = line.length <= 70 && line.split(/\s+/).length <= 10 && /^[\p{Lu}\p{Lo}\p{N}]/u.test(line)
    if (isShort && (next.length > 70 || BULLET.test(next) || SENTENCE_END.test(next))) add('short', 1, line)
  })
  return found
}

/** "TL;DR" is in capitals in any document, so it doesn't tell us how this one writes its headings. */
const isAbbreviation = ({ kind, text }: Heading) => kind === 'capitals' && text.replace(/\P{L}/gu, '').length < 5

/**
 * A chatbot likes to put its own title above the document's, so there are two of them. Cut at those,
 * and one section has nearly everything in it. Then the real sections are the headings one level down.
 */
function areTitles(top: Heading[], below: Heading[], lines: string[]): boolean {
  const wordsFrom = (start?: number, end?: number) => countWords(lines.slice(start, end).join('\n'))
  return top.some(({ line }, i) => {
    const end = top[i + 1]?.line ?? lines.length
    return below.filter((heading) => heading.line > line && heading.line < end).length >= 3 && wordsFrom(line, end) > wordsFrom() / 2
  })
}

/** One document uses one kind of heading for its sections. Pick the clearest kind it uses at least twice. */
function sectionHeadings(lines: string[], all = findHeadings(lines)): Heading[] {
  for (const kind of ['marked', 'numbered', 'named', 'bold', 'capitals', 'short'] as const) {
    if (kind === 'capitals' && all.filter((heading) => heading.kind === kind && !isAbbreviation(heading)).length < 2) continue
    // A line in capitals is a short line too.
    const ofKind = all.filter((heading) => heading.kind === kind || (kind === 'short' && heading.kind === 'capitals'))
    if (ofKind.length < 2) continue
    const levels = [...new Set(ofKind.map((heading) => heading.level))].sort((a, b) => a - b)
    const at = (level?: number) => ofKind.filter((heading) => heading.level === level)
    const level = levels.findIndex((l) => at(l).length >= 2)
    if (level < 0) return ofKind
    const titles = kind === 'marked' && levels[level] === 1 && areTitles(at(1), at(levels[level + 1]), lines)
    return ofKind.filter((heading) => heading.level <= levels[titles ? level + 1 : level]!)
  }
  return []
}

// Cutting ----------------------------------------------------------------------

/** The first few words, for a piece that has no heading of its own. */
function firstWords(text: string): string {
  const words = plainHeading(text.trim().split('\n')[0]!.replace(BULLET, '')).split(/\s+/)
  const some = words.slice(0, 7).join(' ')
  const short = some.length > 60 ? `${some.slice(0, 57).trimEnd()}…` : some
  return words.length > 7 && !short.endsWith('…') ? `${short.replace(/[,;:.]$/, '')}…` : short.replace(/[,;:]$/, '')
}

/**
 * A piece with no heading of its own is named by its first words. When those are a line by
 * themselves, like "Summary:" or "Hi team,", the line moves up, so nobody reads it twice.
 */
function named(piece: string): Section {
  const text = piece.trim()
  const heading = firstWords(text)
  const line = text.slice(0, Math.max(0, text.indexOf('\n\n')))
  const movesUp = /^(?:\*\*|__)?[\p{L}\p{N}]/u.test(line) && !BULLET.test(line) && plainHeading(line).replace(/[,;:]$/, '') === heading
  return { heading, text: movesUp ? text.slice(line.length).trim() : text }
}

/** Cuts text at paragraphs into pieces of roughly PART words. A giant paragraph is cut at sentences. */
function pieces(text: string): string[] {
  const paragraphs = text
    .split(/\n{2,}/)
    .flatMap((paragraph) => (countWords(paragraph) > PART * 2 && paragraph.includes('\n') ? paragraph.split('\n') : [paragraph]))
    .flatMap((paragraph) => {
      if (countWords(paragraph) <= PART * 2) return [paragraph]
      const chunks: string[] = []
      for (const sentence of paragraph.split(/(?<=[.!?。！？]["'”’)]*)\s+/)) {
        const last = chunks.at(-1)
        if (last !== undefined && countWords(last) < PART) chunks[chunks.length - 1] = `${last} ${sentence}`
        else chunks.push(sentence)
      }
      return chunks
    })
  const out: string[] = []
  for (const paragraph of paragraphs) {
    const last = out.at(-1)
    if (last !== undefined && countWords(last) + countWords(paragraph) / 2 < PART) out[out.length - 1] = `${last}\n\n${paragraph}`
    else out.push(paragraph)
  }
  const tail = out.at(-1)
  if (out.length > 1 && tail !== undefined && countWords(tail) < PART / 4) {
    out.pop()
    out[out.length - 1] += `\n\n${tail}`
  }
  return out
}

function cutLongSection(section: Section): Section[] {
  if (countWords(section.text) <= LONGEST_SECTION) return [section]
  // At its own smaller headings, if it has them.
  const lines = section.text.split('\n')
  const inside = sectionHeadings(lines, findHeadings(lines).filter(({ kind }) => kind === 'marked' || kind === 'numbered'))
  if (inside.length >= 2) {
    const before = lines.slice(0, inside[0]!.line).join('\n').trim()
    const smaller = inside.map((heading, i) => ({
      heading: `${section.heading}: ${heading.text}`,
      text: lines.slice(heading.line + heading.size, inside[i + 1]?.line).join('\n').trim(),
    }))
    return [{ heading: section.heading, text: before }, ...smaller].filter(({ text }) => text).flatMap(cutLongSection)
  }
  const parts = pieces(section.text)
  const perPart = Math.ceil(parts.length / Math.ceil(countWords(section.text) / (PART * 3)))
  const joined: string[] = []
  for (let i = 0; i < parts.length; i += perPart) joined.push(parts.slice(i, i + perPart).join('\n\n'))
  return joined.map((text, i) => ({ heading: `${section.heading} (part ${i + 1} of ${joined.length})`, text }))
}

function joinWhileTooMany(sections: Section[]): Section[] {
  let list = sections
  while (list.length > MOST_SECTIONS) {
    const next: Section[] = []
    for (let i = 0; i < list.length; i += 2) {
      const [a, b] = [list[i]!, list[i + 1]]
      next.push(b ? { heading: a.heading, text: `${a.text}\n\n## ${b.heading}\n\n${b.text}`.trim() } : a)
    }
    list = next
  }
  return list
}

/**
 * A chatbot sometimes puts the whole document in one block of code. It is still a document, with its own headings.
 * The block ends at its first closing line, or at the last one when the document has blocks of its own.
 */
function outOfItsBlock(text: string): string {
  for (const pattern of [/^(```|~~~).*\n([\s\S]+?)\n\1[ \t]*$/m, /^(```|~~~)(?:markdown|md)\b.*\n([\s\S]+)\n\1[ \t]*$/m]) {
    const block = pattern.exec(text)
    const inside = block?.[2] ?? ''
    if (!block || inside.length < text.length / 2 || (inside.match(/^#{1,6} \S/gm)?.length ?? 0) < 3 || !/^## \S/m.test(inside)) continue
    return `${text.slice(0, block.index)}${inside}${text.slice(block.index + block[0].length)}`.trim()
  }
  return text
}

/** What a chatbot says before it begins: "Sure! Here's a plan you can share:". That is never the title. */
const OPENER = /^(?:(?:certainly|sure|of course|absolutely)[!,.] |(?:here|below)(?:['’]s| is| are) .*\byou\b|I(?:['’]ll|['’]ve| will| have) .*\bfor you\b).*[:.!]$/i
/** It never says more than this. With more text above it, a heading is not the title of everything. */
const MOST_ABOVE_THE_TITLE = 80

export function splitDocument(raw: string): SplitDocument {
  const text = outOfItsBlock(clean(raw))
  if (!text) return { title: '', sections: [] }
  const lines = text.split('\n')
  let headings = sectionHeadings(lines)

  // The title is the first line, if it stands above everything else.
  let title = ''
  let start = 0
  let above = ''
  const [first, second] = headings
  if (first && second && first.line === 0 && first.kind === 'marked' && first.level < second.level) {
    title = first.text
    start = first.size
    headings = headings.slice(1)
  } else {
    const opening = lines[0]!.trim()
    const restIsFar = lines.length > 1 && (!lines[1] || headings.some((heading) => heading.line === 1))
    const isHeading = first?.line === 0
    if (!isHeading && restIsFar && opening.length <= 90 && !BULLET.test(opening) && !/[.!?,;:]$/.test(opening)) {
      title = plainHeading(opening)
      start = 1
    }
  }
  // Or it is the first heading: higher than all the others, or the only one with nothing under it.
  if (!title && first && second) {
    const before = lines.slice(0, first.line).join('\n').trim()
    const under = headings.map(({ line, size }, i) => lines.slice(line + size, headings[i + 1]?.line).join('').trim())
    const isHigher = first.kind === 'marked' && headings.slice(1).every(({ level }) => level > first.level)
    const isAlone = headings.length > 2 && first.kind !== 'numbered' && first.kind !== 'named' && !under[0] && under.slice(1, -1).every(Boolean)
    if ((isHigher || isAlone) && countWords(before) <= MOST_ABOVE_THE_TITLE) {
      title = first.text
      above = before
      start = first.line + first.size
      headings = headings.slice(1)
    }
  }

  let sections: Section[]
  if (headings.length < 2) {
    sections = pieces(`${above}\n\n${lines.slice(start).join('\n')}`.trim()).filter((piece) => piece.trim()).map(named)
  } else {
    sections = headings.map((heading, i) => ({
      heading: heading.text,
      text: lines.slice(heading.line + heading.size, headings[i + 1]?.line).join('\n').trim(),
    }))
    const beforeFirst = `${above}\n\n${lines.slice(start, headings[0]!.line).join('\n').trim()}`.trim()
    if (countWords(beforeFirst) >= 25) sections.unshift(named(beforeFirst))
    else if (beforeFirst) sections[0]!.text = `${beforeFirst}\n\n${sections[0]!.text}`.trim()

    // A heading with nothing under it belongs to the one after it.
    for (let i = sections.length - 2; i >= 0; i--) {
      if (sections[i]!.text) continue
      sections[i + 1]!.heading = `${sections[i]!.heading}: ${sections[i + 1]!.heading}`
      sections.splice(i, 1)
    }
  }

  sections = joinWhileTooMany(sections.flatMap(cutLongSection))
  const opener = lines.length > 1 && first?.line !== 0 && OPENER.test(lines[0]!.trim()) ? 1 : 0
  return { title: title || firstWords(lines.slice(opener).join('\n')), sections }
}

// Showing ------------------------------------------------------------------------

export type Block =
  | { kind: 'heading' | 'paragraph' | 'quote' | 'code'; text: string }
  | { kind: 'list'; from: number | null; items: string[] }
  | { kind: 'table'; rows: string[][] }

/** Links are shown as their words and address, never as something to press. */
const withoutLinks = (text: string) => text.replace(/!?\[([^\]]*)\]\((\S+?)(?:\s+"[^"]*")?\)/g, (_, words, address) => (words && words !== address ? `${words} (${address})` : address))

/** The number a list starts at, or null when it uses bullets. */
function listNumber(line: string): number | null {
  const mark = /^\s*(\d{1,3}|[a-z])[.)]\s/.exec(line)?.[1]
  return mark ? Number(mark) || 1 : null
}
const indent = (line: string) => line.length - line.trimStart().length

/** Reads a section's text into simple blocks. Everything stays plain text. */
export function toBlocks(text: string): Block[] {
  const blocks: Block[] = []
  const lines = text.split('\n')
  let i = 0
  while (i < lines.length) {
    const line = lines[i]!
    const trimmed = line.trim()
    if (!trimmed || /^([-*_])(\s*\1){2,}$/.test(trimmed)) {
      i++
    } else if (/^(```|~~~)/.test(trimmed)) {
      const code: string[] = []
      for (i++; i < lines.length && !/^(```|~~~)/.test(lines[i]!.trim()); i++) code.push(lines[i]!)
      i++
      blocks.push({ kind: 'code', text: code.join('\n') })
    } else if (/^#{1,6}\s+\S/.test(trimmed)) {
      blocks.push({ kind: 'heading', text: plainHeading(trimmed) })
      i++
    } else if (/^\|.*\|$/.test(trimmed) && /^\|[\s:|-]+\|$/.test(lines[i + 1]?.trim() ?? '')) {
      const rows: string[][] = []
      for (; i < lines.length && /^\|.*\|$/.test(lines[i]!.trim()); i++) {
        if (/^\|[\s:|-]+\|$/.test(lines[i]!.trim())) continue
        rows.push(lines[i]!.trim().slice(1, -1).split('|').map((cell) => withoutLinks(cell.trim())))
      }
      blocks.push({ kind: 'table', rows })
    } else if (BULLET.test(line)) {
      const from = listNumber(line)
      const items: string[] = []
      while (i < lines.length) {
        const here = lines[i]!
        const isItem = BULLET.test(here)
        if (isItem && indent(here) <= indent(line) && (listNumber(here) === null) !== (from === null)) break
        if (isItem) items.push(withoutLinks(here.replace(BULLET, '').trim()))
        else if (here.trim() && /^\s/.test(here)) items[items.length - 1] += ` ${here.trim()}`
        else if (!here.trim() && BULLET.test(lines[i + 1] ?? '')) { /* a gap inside the list */ }
        else break
        i++
      }
      blocks.push({ kind: 'list', from, items })
    } else if (trimmed.startsWith('>')) {
      const quote: string[] = []
      for (; i < lines.length && lines[i]!.trim().startsWith('>'); i++) quote.push(lines[i]!.trim().replace(/^>\s?/, ''))
      blocks.push({ kind: 'quote', text: withoutLinks(quote.join('\n')) })
    } else {
      const paragraph: string[] = []
      while (i < lines.length && lines[i]!.trim() && !BULLET.test(lines[i]!) && !/^\s*(#{1,6}\s+\S|```|~~~|>)/.test(lines[i]!)) paragraph.push(lines[i++]!.trim())
      blocks.push({ kind: 'paragraph', text: withoutLinks(paragraph.join('\n')) })
    }
  }
  return blocks
}
