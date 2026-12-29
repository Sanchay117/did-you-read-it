/** The pieces every screen is made of: the sheet's sections and the yellow slip. */
import type { ComponentChildren } from 'preact'
import { useEffect, useMemo, useRef } from 'preact/hooks'
import { linesIn, patchOf, type Patch } from '../change.ts'
import { codeSideFor, sideFor, type SlipText } from '../message.ts'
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
      {text.opened && <p class="small">{text.opened}</p>}
      {text.cut && <p class="small">{text.cut}</p>}
      {children}
    </div>
  )
}

/** Bold and code inside a line. Everything else in a pasted text stays exactly what it is: text. */
export function Words({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/).map((part) =>
        /^\*\*.+\*\*$/.test(part) ? <strong>{part.slice(2, -2)}</strong>
        : /^`.+`$/.test(part) ? <code>{part.slice(1, -1)}</code>
        : part)}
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
  /** Being cut right now. */
  leaving?: boolean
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
      {rows.map((row, i) => {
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
            <h2>
              {onToggle
                ? <button type="button" id={`section-${i}`} class="line" aria-expanded={open} onClick={() => onToggle(i)}>{line}</button>
                : <span class="line">{line}</span>}
            </h2>
            {open && <div class="inside">{row.patch ? <CodeText patch={row.patch} /> : <SectionText text={row.text} />}{after?.(i)}</div>}
          </li>
        )
      })}
    </ol>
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

/** Puts a section's line at the top of the screen. Needed because closing a long section above moves everything. */
export function bringUp(index: number, focus: boolean): void {
  const line = document.getElementById(`section-${index}`)
  if (focus) line?.focus({ preventScroll: true })
  // The line itself can be stuck to the top of the screen already, so we go by the box around it.
  line?.closest('li')?.scrollIntoView({ block: 'start' })
}
