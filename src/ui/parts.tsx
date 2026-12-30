/** The pieces every screen is made of: the sheet's sections and the yellow slip. */
import { createContext, type ComponentChildren } from 'preact'
import { useContext, useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { linesIn, patchOf, type Patch } from '../change.ts'
import { between, codeSideFor, noteFor, sideFor, type SlipText } from '../message.ts'
import { inkFor, type Ink } from '../reading.ts'
import { toBlocks, wordsIn, type Block, type Section } from '../split.ts'
import { CodeText, FileName, Size } from './Code.tsx'

export function Top({ children }: { children?: ComponentChildren }) {
  return (
    <header class="top">
      <a class="name" href="/">Did you read it?</a>
      {children}
    </header>
  )
}

/** Moves the reader to the new screen's heading, so a keyboard or screen reader starts in the right place. */
export function useArrive(title: string) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    document.title = title
    heading.current?.focus({ preventScroll: true })
  }, [])
  return heading
}

export function Slip({ text, children }: { text: SlipText; children?: ComponentChildren }) {
  return (
    <div class="slip">
      <p class="big">{text.spent}</p>
      <p class="big">{text.takes}</p>
      {text.small.map((line) => <p class="small">{line}</p>)}
      {children}
    </div>
  )
}

/** What looks left in by mistake gets a red line in the text, the way a spelling mistake does. Null when nobody should see that. */
export const Marks = createContext<RegExp | null>(null)

function Marked({ text }: { text: string }) {
  const marks = useContext(Marks)
  return <>{marks ? text.split(marks).map((part, i) => (i % 2 ? <mark class="wavy">{part}</mark> : part)) : text}</>
}

/** Bold and code inside a line. Everything else in a pasted text stays exactly what it is: text. */
export function Words({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/).map((part) =>
        /^\*\*.+\*\*$/.test(part) ? <strong><Marked text={part.slice(2, -2)} /></strong>
        : /^`.+`$/.test(part) ? <code>{part.slice(1, -1)}</code>
        : <Marked text={part} />)}
    </>
  )
}

function BlockView({ block }: { block: Block }) {
  switch (block.kind) {
    case 'heading': return <h3><Words text={block.text} /></h3>
    case 'paragraph': return <p><Words text={block.text} /></p>
    case 'quote': return <blockquote><Words text={block.text} /></blockquote>
    case 'code': return <pre tabIndex={0}><code>{block.text}</code></pre>
    case 'list': {
      const items = block.items.map((item) => <li><Words text={item} /></li>)
      return block.from === null ? <ul>{items}</ul> : <ol start={block.from}>{items}</ol>
    }
    case 'table': {
      const [head = [], ...rows] = block.rows
      return (
        <div class="wide" tabIndex={0} role="region" aria-label="Table">
          <table>
            <thead><tr>{head.map((cell) => <th scope="col"><Words text={cell} /></th>)}</tr></thead>
            <tbody>{rows.map((row) => <tr>{row.map((cell) => <td><Words text={cell} /></td>)}</tr>)}</tbody>
          </table>
        </div>
      )
    }
  }
}

function SectionText({ text }: { text: string }) {
  const blocks = useMemo(() => toBlocks(text), [text])
  return <div class="text">{blocks.map((block) => <BlockView block={block} />)}</div>
}

export interface Row {
  /** Its number in the document, when not all sections are in the list. */
  at?: number
  heading: string
  text: string
  /** Only there for a file of code. */
  patch?: Patch
  /** For code we only know if a file was opened. What is long enough for a document comes from a study of ordinary text. */
  ink: Ink | 'opened' | 'plain'
  /** What stands at the end of the line: a time, or "Never opened". */
  side: string
  /** The time is ticking, so a screen reader shouldn't read every change. */
  ticking?: boolean
  /** Being cut or hidden right now. */
  leaving?: boolean
  /** What stands below its name, open or not. */
  below?: ComponentChildren
}

/** How big each section is: words in a document, changed lines in a file of code. */
export const sizesOf = (sections: Section[], isCode: boolean) => sections.map(isCode ? linesIn : wordsIn)

interface RowsFor {
  sections: Section[]
  sizes: number[]
  /** Null when the sender left the time out. */
  seconds: number[] | null
  isCode: boolean
  /** Still reading, so nothing is final. */
  yet?: boolean
}

export function rowsFor({ sections, sizes, seconds, isCode, yet }: RowsFor): Row[] {
  return sections.map((section, i) => {
    const [time, size] = [seconds?.[i] ?? 0, sizes[i]!]
    return {
      ...section,
      ...(isCode && { patch: patchOf(section) }),
      ink: !seconds ? 'plain' : !isCode ? inkFor(time, size) : time > 0 ? 'opened' : 'never',
      side: !seconds ? '' : isCode ? codeSideFor(time, size, yet) : sideFor(time, size, yet),
    }
  })
}

interface SectionsProps {
  rows: Row[]
  isOpen?: (index: number) => boolean
  onToggle?: (index: number) => void
  after?: (index: number) => ComponentChildren
}

export function Sections({ rows, isOpen, onToggle, after }: SectionsProps) {
  return (
    <ol class="sections" role="list">
      {rows.map((row, place) => {
        const i = row.at ?? place
        const open = isOpen?.(i) ?? false
        const line = (
          <>
            <span class="heading">{row.patch ? <FileName path={row.heading} /> : row.heading}</span>
            {row.patch && <Size {...row.patch} />}
            {row.side && <span class="side" aria-hidden={row.ticking ? 'true' : undefined}>{row.side}</span>}
          </>
        )
        return (
          <li key={i} class={`${row.ink}${open ? ' open' : ''}${row.leaving ? ' leaving' : ''}`}>
            <div>
              <h2>
                {onToggle
                  ? <button type="button" id={`section-${i}`} class="line" aria-expanded={open} onClick={() => onToggle(i)}>{line}</button>
                  : <span class="line">{line}</span>}
              </h2>
              {row.below}
              {open && <div class="inside">{row.patch ? <CodeText patch={row.patch} /> : <SectionText text={row.text} />}{after?.(i)}</div>}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

interface SenderNoteProps {
  /** What the sections are called that were never opened, and how many sections there are. */
  names: string[]
  all: number
  /** Opens the one at this place in `names`, or all of them. */
  onOpen(place?: number): void
}

/** What the sender asks for, right above the reader's list of sections. */
export function SenderNote({ names, all, onOpen }: SenderNoteProps) {
  const { before, after, named } = noteFor(names.length, all)
  return (
    <figure class="sender-note">
      <blockquote>
        {before}
        {named && names.map((name, i) => <>{between(i, names.length)}<button type="button" class="jump" onClick={() => onOpen(i)}>{name}</button></>)}
        {after}
      </blockquote>
      {!named && <button type="button" class="quiet" onClick={() => onOpen()}>Open these {names.length}</button>}
      <figcaption>From the sender. It matches what we measured.</figcaption>
    </figure>
  )
}

/** What the sections that were cut are called, below the ones that are left. The sender and the reader see the same list. */
export function CutNames({ names }: { names: string[] }) {
  if (!names.length) return null
  return (
    <div class="cut-names">
      <p>Cut before sending:</p>
      <ul>{names.map((name) => <li>{name}</li>)}</ul>
    </div>
  )
}

/**
 * Puts a section's line at the top of the screen. Needed because closing a long section above moves everything.
 * Or puts its first red line in the middle, for someone who wants to see that one.
 */
export function bringUp(index: number, focus: boolean, toRed = false): void {
  const line = document.getElementById(`section-${index}`)
  if (focus) line?.focus({ preventScroll: true })
  const red = toRed && line?.closest('li')?.querySelector('.text .wavy')
  if (red) red.scrollIntoView({ block: 'center' })
  // The line itself can be stuck to the top of the screen already, so we go by the box around it.
  else line?.closest('li')?.scrollIntoView({ block: 'start' })
}

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** Sections that go away fold up first, so you see what happened. True while they do. */
export function useLeaving(): [leaving: boolean, leave: () => void] {
  const [leaving, setLeaving] = useState(false)
  return [leaving, () => {
    setLeaving(true)
    setTimeout(() => setLeaving(false), calm() ? 0 : 600)
  }]
}
