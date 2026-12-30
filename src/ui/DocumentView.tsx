/** What the person who opens the link sees. The example shows exactly the same screen. */
import type { ComponentChildren } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { inksOf, sideFor, skipFor, slipFor } from '../message.ts'
import { AVERAGE_SPEED, SCANNING_SPEED, STUDY } from '../reading.ts'
import { wordsIn, type Section } from '../split.ts'
import { bringUp, calm, CutNames, Sections, SenderNote, Slip, Top, useLeaving } from './parts.tsx'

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
  /** When our server noted the start and the sending. The example has neither. */
  times?: { opened: string; sent: string }
  /** A line above the sheet, for example that this is a sample. */
  label?: string
  /** What only the example has below the slip. It can take someone to a section. */
  children?(goTo: (section: number) => void): ComponentChildren
}

const clock = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export function DocumentView({ title, sections, seconds, cut, cutNames = [], tell, note, times, label, children }: DocumentViewProps) {
  const [open, setOpen] = useState<boolean[]>(() => sections.map(() => false))
  const words = sections.map(wordsIn)
  const inks = seconds && inksOf(words, seconds)

  const skip = seconds && skipFor(words, seconds)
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
  const slip = slipFor({ words, seconds, cut }, 'They')

  return (
    <>
      <Top>{label && <p>{label}</p>}</Top>
      <main class="page">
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
          {never.length > 0 && (
            <SenderNote
              names={never.map((i) => sections[i]!.heading)}
              all={all.length}
              onOpen={(place) => goTo(...(place === undefined ? never : [never[place]!]))}
            />
          )}
          <Sections
            rows={shown.map((i) => ({
              ...sections[i]!, at: i,
              ink: inks ? inks[i]! : 'plain',
              side: seconds ? sideFor(seconds[i]!, words[i]!) : '',
              leaving: only && !skip!.kept.includes(i),
            }))}
            isOpen={(i) => open[i]!}
            onToggle={(i) => setOpen(open.map((value, at) => (at === i ? !value : value)))}
          />
          {only ? (
            <button type="button" class="quiet" onClick={() => setOnly(false)}>Show all {all.length} sections</button>
          ) : (
            <button type="button" class="quiet" onClick={() => setOpen(open.map(() => !allOpen))}>
              {allOpen ? 'Close all sections' : 'Open all sections'}
            </button>
          )}
          <CutNames names={cutNames} />
        </article>

        <section class="about" aria-labelledby="about-title">
          <h2 id="about-title">What this can and can’t tell you</h2>
          {seconds ? (
            <>
              <ul class="facts">
                <li>Time on a page doesn’t prove that anyone understood it. We only know which sections were open on their screen, and for how long.</li>
                <li>The clock ran only while a section was open in front of them. It stopped when they left the tab, or when nothing moved for a while.</li>
                <li>After sending, nobody can change the result, and that includes the sender. They can start over and send you a new link, and we can’t tell you if they did.</li>
                <li>Nobody is timing you.</li>
              </ul>
              <details class="more">
                <summary>How we measure, and what we can’t check</summary>
                <ul class="facts">
                  {times && (
                    <li>
                      Our server noted when they opened the document ({clock.format(new Date(times.opened))}) and when they sent
                      it ({clock.format(new Date(times.sent))}). The total can’t be longer than that, plus 10 seconds for a slow
                      connection. The time for each section{cutNames.length > 0 && ', and what the cut ones are called,'} comes
                      from their own browser, and our server can’t check it.
                    </li>
                  )}
                  <li>
                    Fast readers aren’t marked down. A section counts as open long enough at anything slower than {SCANNING_SPEED} words
                    a minute, the speed of scanning a page for one word. Your own time uses the average, {AVERAGE_SPEED} words a minute.
                    Both come from <a href={STUDY} target="_blank" rel="noreferrer">a 2019 study of reading speed</a>.
                  </li>
                </ul>
              </details>
            </>
          ) : (
            <ul class="facts">
              <li>Any sender can leave the time out. Some people can’t be timed fairly, for example when they read on paper or listen to the text. No time doesn’t mean no reading.</li>
              <li>Your own time is for an average reader, {AVERAGE_SPEED} words a minute, from <a href={STUDY} target="_blank" rel="noreferrer">a 2019 study of reading speed</a>.</li>
              <li>Nobody is timing you.</li>
            </ul>
          )}
          {times && (
            <p class="ask-too">
              Do you get documents like this one? <a href="/#check">Check one that you got</a>, or <a href="/#ask">ask someone to read it first</a>.
            </p>
          )}
        </section>
      </main>
    </>
  )
}
