/** Step 2: read. One section or file is open at a time, and only the open one gets time. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { patchOf } from '../change.ts'
import { ReadingClock, stillLimit, stillLimitForCode, type ClockState } from '../clock.ts'
import { wordsOf, type Draft } from '../draft.ts'
import { cutAt, findLeftIn } from '../left-in.ts'
import { sayCode, sum, together } from '../message.ts'
import { sayEstimate, sayTime } from '../reading.ts'
import { AsideList, FileName } from './Code.tsx'
import { bringUp, Marks, rowsFor, Sections, sizesOf, Top, useArrive } from './parts.tsx'

interface ReadProps {
  draft: Draft
  /** They pressed something that looks left in by mistake, and want to see it in the text. */
  toRed: boolean
  /** Called every few seconds and when leaving, so a refresh loses nothing. */
  onKeep(progress: Pick<Draft, 'spent' | 'open'>): void
  onDone(): void
}

const SIGNS = ['scroll', 'pointermove', 'pointerdown', 'wheel', 'touchmove', 'keydown', 'focusin'] as const
const now = () => performance.now()

const STOPPED: Record<Exclude<ClockState, 'running'>, string> = {
  closed: 'The clock is stopped. Open a section to go on.',
  still: 'The clock stopped, because nothing moved for a while. Scroll or tap to go on.',
  away: 'The clock is stopped while you are away.',
}

export function Read({ draft, toRed, onKeep, onDone }: ReadProps) {
  const heading = useArrive(`Reading: ${draft.title}`)
  const { sections, code } = draft
  const isCode = code !== undefined
  const words = useMemo(() => wordsOf(draft), [sections])
  const sizes = useMemo(() => sizesOf(sections, isCode), [sections])
  const marks = useMemo(() => (isCode ? null : cutAt(findLeftIn(draft))), [sections])
  const clockRef = useRef<ReadingClock | null>(null)
  const clock = (clockRef.current ??= new ReadingClock(words, draft.spent, isCode ? stillLimitForCode : stillLimit))
  const [open, setOpen] = useState(draft.open)
  const [seconds, setSeconds] = useState(() => clock.seconds())
  const [state, setState] = useState<ClockState>(draft.open === null ? 'closed' : 'running')
  const move = useRef<{ to: number; focus: boolean } | null>(null)

  const show = () => {
    clock.tick(now())
    const next = clock.seconds()
    setSeconds((before) => (before.every((s, i) => s === next[i]) ? before : next))
    setState(clock.state(now()))
  }

  const finished = useRef(false)
  const keep = () => {
    if (finished.current) return
    clock.tick(now())
    onKeep({ spent: [...clock.spent], open: clock.open })
  }
  // The clock stops at this press. This screen lives on for a moment, and must not add or save anything.
  const finish = () => {
    keep()
    finished.current = true
    onDone()
  }

  useEffect(() => {
    const sign = () => clock.sign(now())
    const seen = () => {
      clock.setOnScreen(!document.hidden, now())
      keep()
    }
    clock.setOnScreen(!document.hidden, now())
    if (draft.open !== null) clock.openSection(draft.open, now())
    // They come back to a section further down.
    if (draft.open || toRed) bringUp(draft.open ?? 0, true, toRed)
    for (const name of SIGNS) window.addEventListener(name, sign, { passive: true })
    document.addEventListener('visibilitychange', seen)
    window.addEventListener('pagehide', keep)
    const ticking = setInterval(show, 250)
    const saving = setInterval(keep, 3000)
    return () => {
      keep()
      clearInterval(ticking)
      clearInterval(saving)
      for (const name of SIGNS) window.removeEventListener(name, sign)
      document.removeEventListener('visibilitychange', seen)
      window.removeEventListener('pagehide', keep)
    }
  }, [])

  useLayoutEffect(() => {
    if (move.current) bringUp(move.current.to, move.current.focus)
    move.current = null
  }, [open])

  const openSection = (index: number, focus: boolean) => {
    clock.openSection(index, now())
    move.current = { to: index, focus }
    setOpen(index)
    show()
  }
  const toggle = (index: number) => {
    if (index !== open) return openSection(index, false)
    clock.closeSection(now())
    setOpen(null)
    show()
  }

  const total = sum(seconds)
  const last = sections.length - 1
  const nameOf = (i: number) => (isCode ? <FileName path={sections[i]!.heading} /> : sections[i]!.heading)

  return (
    <>
      <Top />
      <main class={`page reading${isCode ? ' files' : ''}`}>
        <article class="sheet">
          <h1 class="title" ref={heading} tabIndex={-1}>{draft.title}</h1>
          <div class="rail">
            <div class="slip live">
              <div>
                <p class="big" role="timer"><span class="if-room">You’ve spent </span>{together(sayTime(total))}<span class="if-room"> on&nbsp;this.</span></p>
                <p class="small">
                  {isCode
                    ? <>{sayCode(sizes)}<span class="if-room">.</span></>
                    : <><span class="if-room">It will take them </span><span class="if-tight">of </span>{together(sayEstimate(sum(words)))}</>}
                </p>
              </div>
              <button type="button" class="button" onClick={finish}>See my result</button>
              <p class="stopped" role="status">{state === 'running' ? '' : isCode ? STOPPED[state].replace('section', 'file') : STOPPED[state]}</p>
            </div>
          </div>
          <Marks.Provider value={marks}>
            <Sections
              rows={rowsFor({ sections, sizes, seconds, isCode, yet: true }).map((row, i) => (i === open ? { ...row, ink: 'plain', ticking: true } : row))}
              isOpen={(i) => i === open}
              onToggle={toggle}
              after={(i) => i < last
                ? <button type="button" class="next" onClick={() => openSection(i + 1, true)}>Next: {nameOf(i + 1)}</button>
                : <button type="button" class="next" onClick={finish}>That was the last one. See my result</button>}
            />
          </Marks.Provider>
          {code && <AsideList aside={code.aside} counted={sections.map(patchOf)} />}
        </article>
      </main>
    </>
  )
}
