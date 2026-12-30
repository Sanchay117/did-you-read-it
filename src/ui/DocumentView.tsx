/** What the person who opens the link sees. The examples show exactly the same screen. */
import type { ComponentChildren } from 'preact'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { patchOf, type CodeExtra } from '../change.ts'
import { codeSlipFor, skipFor, slipFor } from '../message.ts'
import { AVERAGE_SPEED, SCANNING_SPEED, STUDY } from '../reading.ts'
import type { Section } from '../split.ts'
import { AsideList, FilesNote } from './Code.tsx'
import { bringUp, calm, CutNames, rowsFor, Sections, SenderNote, sizesOf, Slip, Top, useLeaving } from './parts.tsx'

interface DocumentViewProps {
  title: string
  sections: Section[]
  seconds: number[] | null
  cut: number
  /** What the cut sections are called. Our oldest links don't have the names, only how many there were. */
  cutNames?: string[]
  /** The sender asks the reader to check the sections they never opened. */
  tell?: boolean
  note?: string
  /** Only there when it is a code change. */
  code?: CodeExtra
  /** When our server noted the start and the sending. The examples have neither. */
  times?: { opened: string; sent: string }
  /** A line above the sheet, for example that this is a sample. */
  label?: string
  /** What only the example has below the slip. It can take someone to a section. */
  children?(goTo: (section: number) => void): ComponentChildren
}

const clock = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
/** What our server knows about the time, and what it can't check. */
const sayWhen = ({ opened, sent }: { opened: string; sent: string }, what: string, each: string) =>
  `Our server noted when they opened the ${what} (${clock.format(new Date(opened))}) and when they sent it (${clock.format(new Date(sent))}). The total can’t be longer than that, plus 10 seconds for a slow connection. The time for each ${each} comes from their own browser, and our server can’t check it.`

const Study = () => <a href={STUDY} target="_blank" rel="noreferrer">a 2019 study of reading speed</a>
const AFTER_SENDING = 'After sending, nobody can change the result, and that includes the sender. They can start over and send you a new link, and we can’t tell you if they did.'

/** One press away, so the page stays short on a phone. */
const HowWeMeasure = ({ children }: { children: ComponentChildren }) => (
  <details class="more">
    <summary>How we measure, and what we can’t check</summary>
    <ul class="facts">{children}</ul>
  </details>
)

export function DocumentView({ title, sections, seconds, cut, cutNames = [], tell, note, code, times, label, children }: DocumentViewProps) {
  const isCode = code !== undefined
  const [open, setOpen] = useState<boolean[]>(() => sections.map(() => false))
  const sizes = useMemo(() => sizesOf(sections, isCode), [sections])
  const rows = rowsFor({ sections, sizes, seconds, isCode })

  // Not for code: we can't know what is long enough there, and a file that nobody opened needs a second look most of all.
  const skip = isCode || !seconds ? null : skipFor(sizes, seconds)
  const [only, setOnly] = useState(false)
  const [leaving, leave] = useLeaving()
  const all = sections.map((_, i) => i)
  const shown = skip && only && !leaving ? skip.kept : all
  const allOpen = shown.every((i) => open[i])

  const readOnly = () => {
    setOnly(true)
    setOpen(open.map((value, i) => value || skip!.kept.includes(i)))
    leave()
  }
  useEffect(() => {
    // On a phone the list can be below the screen, and then nobody sees that anything happened.
    if (only && !leaving) document.getElementById(`section-${shown[0]}`)?.scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' })
  }, [only, leaving])

  // We work out the names from the time ourselves, so the note can't say anything that isn't so.
  const never = tell && seconds ? all.filter((i) => !seconds[i]) : []
  const names = never.map((i) => sections[i]!.heading)
  const jump = useRef<number | null>(null)
  const goTo = (...which: number[]) => {
    jump.current = which[0]!
    setOnly(false)
    setOpen(open.map((value, i) => value || which.includes(i)))
  }
  useLayoutEffect(() => {
    if (jump.current !== null) bringUp(jump.current, true, true)
    jump.current = null
  }, [open])

  const slip = isCode
    ? codeSlipFor({ lines: sizes, seconds, aside: code.aside.length, cut }, 'They')
    : slipFor({ words: sizes, seconds, cut }, 'They')

  return (
    <>
      <Top>{label && <p>{label}</p>}</Top>
      <main class={`page${isCode ? ' files' : ''}`}>
        <article class="sheet">
          <h1 class="title">{title}</h1>
          <div class="rail">
            <div class="pinned">
              <Slip text={only ? { ...slip, takes: skip!.takes } : slip} />
              {note && (
                <figure class="note">
                  <blockquote>{note}</blockquote>
                  <figcaption>Added by the sender. We didn’t measure this.</figcaption>
                </figure>
              )}
              {skip && (
                <div class="next-step">
                  <button type="button" class="button outlined wide-button" onClick={only ? () => setOnly(false) : readOnly}>
                    {only ? `Show all ${all.length} sections` : 'Read only what they read'}
                  </button>
                  <p role="status">{only ? skip.shows : skip.leaves}</p>
                </div>
              )}
              {children?.(goTo)}
            </div>
          </div>
          {never.length > 0 && (code ? (
            <FilesNote
              all={[...sections.map(({ heading }) => heading), ...code.aside.map(({ path }) => path)]}
              never={names}
              onOpen={(place) => goTo(never[place]!)}
            />
          ) : (
            <SenderNote names={names} all={all.length} onOpen={(place) => goTo(...(place === undefined ? never : [never[place]!]))} />
          ))}
          <Sections
            rows={shown.map((i) => ({ ...rows[i]!, at: i, leaving: only && !skip!.kept.includes(i) }))}
            isOpen={(i) => open[i]!}
            onToggle={(i) => setOpen(open.map((value, at) => (at === i ? !value : value)))}
          />
          {only ? (
            <button type="button" class="quiet" onClick={() => setOnly(false)}>Show all {all.length} sections</button>
          ) : (
            <button type="button" class="quiet" onClick={() => setOpen(open.map(() => !allOpen))}>
              {allOpen ? 'Close' : 'Open'} all {isCode ? 'files' : 'sections'}
            </button>
          )}
          {code ? <AsideList aside={code.aside} counted={sections.map(patchOf)} /> : <CutNames names={cutNames} />}
        </article>

        <section class="about" aria-labelledby="about-title">
          <h2 id="about-title">What this can and can’t tell you</h2>
          {isCode ? <AboutCode timed={seconds !== null} times={times} /> : seconds ? (
            <>
              <ul class="facts">
                <li>Time on a page doesn’t prove that anyone understood it. We only know which sections were open on their screen, and for how long.</li>
                <li>The clock ran only while a section was open in front of them. It stopped when they left the tab, or when nothing moved for a while.</li>
                <li>{AFTER_SENDING}</li>
                <li>Nobody is timing you.</li>
              </ul>
              <HowWeMeasure>
                {times && <li>{sayWhen(times, 'document', cutNames.length ? 'section, and what the cut ones are called,' : 'section')}</li>}
                <li>
                  Fast readers aren’t marked down. A section counts as open long enough at anything slower than {SCANNING_SPEED} words
                  a minute, the speed of scanning a page for one word. Your own time uses the average, {AVERAGE_SPEED} words a minute.
                  Both come from <Study />.
                </li>
              </HowWeMeasure>
            </>
          ) : (
            <ul class="facts">
              <li>Any sender can leave the time out. Some people can’t be timed fairly, for example when they read on paper or listen to the text. No time doesn’t mean no reading.</li>
              <li>Your own time is for an average reader, {AVERAGE_SPEED} words a minute, from <Study />.</li>
              <li>Nobody is timing you.</li>
            </ul>
          )}
          {times && !isCode && (
            <p class="ask-too">
              Do you get documents like this one? <a href="/#check">Check one that you got</a>, or <a href="/#ask">ask someone to read it first</a>.
            </p>
          )}
        </section>
      </main>
    </>
  )
}

function AboutCode({ timed, times }: { timed: boolean; times: DocumentViewProps['times'] }) {
  return (
    <>
      <ul class="facts">
        {timed ? (
          <>
            <li>Most people read code in their own editor, and we can’t see that. We only know which files were open here, and for how long.</li>
            <li>Time on a file doesn’t prove that anyone understood it.</li>
          </>
        ) : (
          <li>Any sender can leave the time out, for example when they read the code in their own editor. No time doesn’t mean no reading.</li>
        )}
        <li>We only know the files they gave us, so compare the number of files with the pull request.</li>
        <li>{AFTER_SENDING}</li>
        <li>Nobody is timing you.</li>
      </ul>
      <HowWeMeasure>
        <li>Lines changed are the lines added plus the lines removed.</li>
        {timed && (
          <>
            <li>The clock ran only while a file was open in front of them. It stopped when they left the tab, or when nothing moved for at least 5 minutes. That is longer than for a document, because people stare at code.</li>
            <li>We don’t say how long it should take. Reading speeds come from studies of ordinary text, not of code.</li>
            {times && <li>{sayWhen(times, 'code', 'file')}</li>}
          </>
        )}
      </HowWeMeasure>
    </>
  )
}
