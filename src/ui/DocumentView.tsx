/** What the person who opens the link sees. The example shows exactly the same screen. */
import type { ComponentChildren } from 'preact'
import { useState } from 'preact/hooks'
import { inksOf, sideFor, slipFor } from '../message.ts'
import { AVERAGE_SPEED, SCANNING_SPEED, STUDY } from '../reading.ts'
import { wordsIn, type Section } from '../split.ts'
import { CutNames, Sections, Slip, Top } from './parts.tsx'

interface DocumentViewProps {
  title: string
  sections: Section[]
  seconds: number[] | null
  cut: number
  /** What the cut sections are called. Our oldest links don't have the names, only how many there were. */
  cutNames?: string[]
  note?: string
  /** When our server noted the start and the sending. The example has neither. */
  times?: { opened: string; sent: string }
  /** A line above the sheet, for example that this is a sample. */
  label?: string
  children?: ComponentChildren
}

const clock = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export function DocumentView({ title, sections, seconds, cut, cutNames = [], note, times, label, children }: DocumentViewProps) {
  const [open, setOpen] = useState<boolean[]>(() => sections.map(() => false))
  const words = sections.map(wordsIn)
  const inks = seconds && inksOf(words, seconds)
  const allOpen = open.every(Boolean)

  return (
    <>
      <Top>{label && <p>{label}</p>}</Top>
      <main class="page">
        <article class="sheet">
          <h1 class="title">{title}</h1>
          <div class="rail">
            <div class="pinned">
              <Slip text={slipFor({ words, seconds, cut }, 'They')} />
              {note && (
                <figure class="note">
                  <blockquote>{note}</blockquote>
                  <figcaption>Added by the sender. We didn’t measure this.</figcaption>
                </figure>
              )}
              {children}
            </div>
          </div>
          <Sections
            rows={sections.map((section, i) => ({
              ...section, ink: inks ? inks[i]! : 'plain', side: seconds ? sideFor(seconds[i]!, words[i]!) : '',
            }))}
            isOpen={(i) => open[i]!}
            onToggle={(i) => setOpen(open.map((value, at) => (at === i ? !value : value)))}
          />
          <button type="button" class="quiet" onClick={() => setOpen(open.map(() => !allOpen))}>
            {allOpen ? 'Close all sections' : 'Open all sections'}
          </button>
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
          {times && <p class="ask-too">Do you get documents like this one? <a href="/#ask">Ask someone to read it first</a></p>}
        </section>
      </main>
    </>
  )
}
