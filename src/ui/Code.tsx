/** What a code change needs that a document doesn't: file names, lines with + and −, and the two lists of files. */
import { useMemo } from 'preact/hooks'
import { shortName, type Aside, type Patch, type Run } from '../change.ts'
import { showHidden } from '../hidden.ts'
import { between, fileNoteFor, REASONS, sayAll, sayAside, sayNotCounted } from '../message.ts'

/** Text with its hidden characters in sight. */
function Shown({ text }: { text: string }) {
  return <>{showHidden(text).map((part) => (typeof part === 'string' ? part : <mark>{part.code}</mark>))}</>
}

/** The folders, and then the name. A long one can go on below, after a slash or before a dot. */
export function FileName({ path }: { path: string }) {
  const folders = path.split('/')
  const name = folders.pop()!
  return (
    <>
      {folders.length > 0 && <span class="folder">{folders.map((folder) => <><Shown text={folder} />/<wbr /></>)}</span>}
      {name.split(/(?=\.)/).map((part) => <><wbr /><Shown text={part} /></>)}
    </>
  )
}

const inWords = (n: number) => n.toLocaleString('en')

export function Size({ added, removed }: Pick<Patch, 'added' | 'removed'>) {
  return (
    <span class="size">
      <span aria-hidden="true">+{inWords(added)} −{inWords(removed)}</span>
      <span class="unseen">{inWords(added)} added, {inWords(removed)} removed</span>
    </span>
  )
}

// The code itself ------------------------------------------------------------------

/** True when every line ends the way Windows does it. Then we say it once, not at the end of each line. */
function hasWindowsEnds(patch: Patch): boolean {
  const lines = patch.pieces.flatMap(({ runs }) =>
    runs.flatMap(({ kind, lines }, i) => {
      if (kind === 'remark') return []
      return runs[i + 1]?.kind === 'remark' ? lines.slice(0, -1) : lines // "No newline at end of file"
    }),
  )
  return lines.length > 0 && lines.every((line) => line.endsWith('\r'))
}

/** What stands above the code: the things you can't see in the lines themselves. */
function remarksOn({ how, from, mode, pieces }: Patch, windows: boolean): string[] {
  const lines = pieces.flatMap(({ runs }) => runs.flatMap((run) => run.lines))
  const hidden = lines.flatMap((line) => showHidden(line.replace(/\r$/, ''))).filter((part) => typeof part !== 'string')
  return [
    how === 'new' ? 'New file.' : how === 'renamed' ? `Renamed from ${from}.` : how === 'copied' ? `Copied from ${from}.` : '',
    mode && `Its permissions changed from ${mode}.`,
    windows ? 'Its lines end the way Windows does it.' : lines.some((line) => line.endsWith('\r')) ? 'Some lines end the way Windows does it. We show that as U+000D.' : '',
    hidden.length === 1 ? `There is 1 hidden character in here. We show its number, ${hidden[0]!.code}.`
      : hidden.length ? `There are ${inWords(hidden.length)} hidden characters in here. We show their numbers, like ${hidden[0]!.code}.` : '',
  ].filter(Boolean)
}

const SPOKEN: Record<Exclude<Run['kind'], 'remark'>, string> = { added: 'Added:', removed: 'Removed:', same: 'Not changed:' }

function Line({ text, changed }: { text: string; changed: boolean }) {
  if (!text) return <div><br /></div>
  // Spaces at the end of a line are easy to miss, and sometimes they are the whole change.
  const spaces = changed ? /[ \t]+$/.exec(text)?.[0] ?? '' : ''
  return <div><Shown text={text.slice(0, text.length - spaces.length)} />{spaces && <span class="spaces">{spaces}</span>}</div>
}

/** One file. Every line is there, exactly as it was pasted, and long lines go on below. */
export function CodeText({ patch }: { patch: Patch }) {
  // The clock redraws the screen every second, and a file can have thousands of lines.
  return useMemo(() => {
    const windows = hasWindowsEnds(patch)
    return (
      <div class="code">
        {remarksOn(patch, windows).map((remark) => <p><Shown text={remark} /></p>)}
        {patch.pieces.map(({ line, within, runs }) => (
          <>
            {line > 0 && patch.how !== 'new' && <p>Line {inWords(line)}{within && <code><Shown text={within} /></code>}</p>}
            {runs.map(({ kind, lines }) => kind === 'remark'
              ? lines.map((text) => <p>{/no newline/i.test(text) ? 'No line break at the end of the file.' : text}</p>)
              : (
                <div class={kind}>
                  <span class="unseen">{SPOKEN[kind]}</span>
                  {lines.map((text) => <Line text={windows ? text.replace(/\r$/, '') : text} changed={kind !== 'same'} />)}
                </div>
              ))}
          </>
        ))}
      </div>
    )
  }, [patch])
}

// The two lists --------------------------------------------------------------------

/** More names than this and the note would push everything else off the screen. They are all in the list below it. */
const MOST_NAMES = 15

interface FilesNoteProps {
  /** All files in the change, so that two with the same name can be told apart. */
  all: string[]
  /** The ones that were never opened. */
  never: string[]
  /** Opens the one at this place in that list. */
  onOpen(place: number): void
}

/** The sender's note at the top of the reader's page. Every name goes to its file. */
export function FilesNote({ all, never, onOpen }: FilesNoteProps) {
  const { before, after, below } = fileNoteFor(never.length)
  const names = never.slice(0, never.length > MOST_NAMES ? MOST_NAMES - 3 : MOST_NAMES).map((path, i) => (
    <button type="button" class="file" onClick={() => onOpen(i)}><Shown text={shortName(path, all)} /></button>
  ))
  return (
    <figure class="files-note">
      <blockquote>
        <p>{before}{!below && names.map((name, i) => <>{between(i, names.length)}{name}</>)}{after}</p>
        {below && (
          <ul>
            {names.map((name) => <li>{name}</li>)}
            {never.length > names.length && <li>and {never.length - names.length} more</li>}
          </ul>
        )}
      </blockquote>
      <figcaption>From the sender. It matches what we measured.</figcaption>
    </figure>
  )
}

/** Files that nobody reads line by line. They are not part of the result, and here is why. */
export function AsideList({ aside, counted }: { aside: Aside[]; counted: Patch[] }) {
  if (!aside.length) return null
  return (
    <details class="not-counted">
      <summary>{sayNotCounted(aside.length)}: {sayAside(aside)}</summary>
      <p>Nobody goes through these line by line, so they aren’t part of the result. Only their names are here.</p>
      <ul>
        {aside.map(({ path, why, added, removed, from }) => (
          <li>
            <span class="path"><FileName path={path} /></span>
            <span class="help">
              {REASONS[why][0]}{from && <> from <Shown text={from} /></>}
              {added + removed > 0 && <>, <Size added={added} removed={removed} /></>}
            </span>
          </li>
        ))}
      </ul>
      <p>{sayAll([...counted, ...aside])}</p>
    </details>
  )
}
