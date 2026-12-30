/** Step 3: see your own result first. Then cut what you didn't read, or say which sections or files you didn't open. */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { ServerTrouble } from '../api.ts'
import { patchOf } from '../change.ts'
import {
  cutNamesOf, keptOf, neverOpened, secondsOf, secondsUnconfirmed, send, shortNames, type Draft, type SentItem,
} from '../draft.ts'
import { findLeftIn } from '../left-in.ts'
import { codeSlipFor, cutFor, sayFileNote, sayNote, sayThings, slipFor } from '../message.ts'
import { AsideList } from './Code.tsx'
import { LeftInHere } from './LeftIn.tsx'
import { calm, CutNames, rowsFor, Sections, sizesOf, Slip, Top, useArrive, useLeaving } from './parts.tsx'

interface ResultProps {
  draft: Draft
  /** Our server hasn't answered yet, so there is no link to make. */
  serverSilent: boolean
  onChange(change: Partial<Draft>): void
  onRetry(): void
  /** Back to reading, where they were or in this section. */
  onBack(section?: number): void
  onSent(item: SentItem): void
}

/** Longer than this and we would rather leave the time out than keep the sender waiting. */
const LONGEST_HOLD = 15
const NOTE_LENGTH = 140

const TROUBLE: Record<ServerTrouble['kind'], string> = {
  unreachable: 'We couldn’t reach our server, so nothing was sent. Your read is saved in this browser.',
  clock: 'Our server’s clock doesn’t agree with this time, so nothing was sent. Try again in a minute, or leave the time out.',
  gone: 'This one was already sent or deleted, so it can’t be sent again. Start again with a new read.',
}

export function Result({ draft, serverSilent, onChange, onRetry, onBack, onSent }: ResultProps) {
  const heading = useArrive(`Your result: ${draft.title}`)
  const { sections, code } = draft
  const isCode = code !== undefined
  const sizes = sizesOf(sections, isCode)
  const seconds = secondsOf(draft)
  const plan = cutFor(sizes, seconds)
  const never = neverOpened(draft)

  const [deciding, setDeciding] = useState(!draft.cut && !draft.tell && (isCode ? never.length : plan.cut) > 0)
  const [leaving, leave] = useLeaving()
  const [sending, setSending] = useState(false)
  const [problem, setProblem] = useState('')
  const [unconfirmed] = useState(() => (draft.id ? secondsUnconfirmed(draft) > LONGEST_HOLD : false))

  useEffect(() => {
    if (unconfirmed && draft.timed) onChange({ timed: false })
  }, [])

  // The next step can be longer than the screen. This shows all of it, or else the note with as much as fits below it.
  const pinned = useRef<HTMLDivElement>(null)
  const arrived = useRef(false)
  useEffect(() => {
    if (arrived.current) pinned.current?.scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' })
    arrived.current = true
  }, [deciding])

  const kept = keptOf(draft)
  const shown = leaving || !draft.cut ? sections.map((_, i) => i) : kept
  const shownSeconds = draft.timed ? kept.map((i) => seconds[i]!) : null
  const slip = isCode
    ? codeSlipFor({ lines: sizes, seconds: shownSeconds, aside: code.aside.length, cut: 0 }, 'You')
    : slipFor({ words: kept.map((i) => sizes[i]!), seconds: shownSeconds, cut: draft.cut ? plan.cut : 0 }, 'You')
  const rows = rowsFor({ sections, sizes, seconds: draft.timed ? seconds : null, isCode })

  // Only in documents. A blank in code is code.
  const left = useMemo(() => (isCode ? [] : findLeftIn(draft)), [sections])
  const still = left.filter(({ section }) => section === null || kept.includes(section))
  const leftIn = (section: number | null) => (
    <LeftInHere lines={left.filter((line) => line.section === section)} onGo={() => onBack(section ?? undefined)} />
  )
  const toFirstLeft = () => {
    const first = document.querySelector<HTMLElement>('.left-here .place')
    first?.scrollIntoView({ block: 'center' })
    first?.focus({ preventScroll: true })
  }

  const cut = () => {
    onChange({ cut: true })
    setDeciding(false)
    leave()
  }
  /** Some things have to stay in, read or not, and code always does. Then the reader can at least know where to look. */
  const tell = () => {
    onChange({ tell: true })
    setDeciding(false)
  }
  const undo = () => {
    onChange({ cut: false, tell: false })
    setDeciding(true)
  }
  const getLink = async () => {
    setSending(true)
    setProblem('')
    try {
      onSent(await send(draft))
    } catch (error) {
      setProblem(TROUBLE[error instanceof ServerTrouble ? error.kind : 'unreachable'])
      setSending(false)
    }
  }

  return (
    <>
      <Top><p>Only you can see this until you send it.</p></Top>
      <main class={`page${isCode ? ' files' : ''}`}>
        <article class="sheet">
          <h1 class="title" ref={heading} tabIndex={-1}>{draft.title}</h1>
          <div class="rail"><div class="pinned" ref={pinned}>
            <Slip text={slip} />
            {still.length > 0 && (
              <p class="still-in"><button type="button" class="quiet" onClick={toFirstLeft}>Left in by mistake? See {sayThings(still.length)} in&nbsp;red</button></p>
            )}
            {deciding ? (
              <div class="next-step">
                {isCode ? null : plan.kept.length > 0 ? (
                  <>
                    <button type="button" class="button wide-button" onClick={cut}>Cut what I didn’t read</button>
                    <p>Leaves {plan.kept.length} of {sizes.length} sections. {plan.saves}</p>
                  </>
                ) : (
                  <>
                    <button type="button" class="button wide-button" onClick={() => onBack()}>Keep reading</button>
                    <p>You can cut what you didn’t read. Here, that would leave nothing.</p>
                  </>
                )}
                {never.length > 0 && (
                  <>
                    <button type="button" class={`button wide-button${isCode ? '' : ' outlined'}`} onClick={tell}>Tell them what I didn’t open</button>
                    <p>{isCode ? 'Puts' : 'Cuts nothing. Puts'} a note at the top of their page.</p>
                  </>
                )}
                {(isCode || plan.kept.length > 0) && <button type="button" class="quiet" onClick={() => onBack()}>Keep reading</button>}
                <button type="button" class="quiet" onClick={() => setDeciding(false)}>{isCode ? 'Next, without a note' : 'Next, as it is'}</button>
              </div>
            ) : (
              <div class="next-step">
                {draft.cut && (
                  <p class="done" role="status">
                    <strong>{plan.saves}</strong> <button type="button" class="quiet" onClick={undo}>Undo</button>
                  </p>
                )}
                {draft.tell && never.length > 0 && (
                  <div class="told" role="status">
                    <blockquote>{isCode ? sayFileNote(shortNames(never, draft)) : sayNote(never, sizes.length)}</blockquote>
                    <p class="help">This will be at the top of their page{isCode && never.length > 3 && ', with the names of the files'}.</p>
                    <button type="button" class="quiet" onClick={undo}>Take it out</button>
                  </div>
                )}
                <label class="field">
                  <span>Add one line in your own words</span>
                  <input
                    type="text"
                    maxLength={NOTE_LENGTH}
                    value={draft.note}
                    onInput={(event) => onChange({ note: event.currentTarget.value })}
                    aria-describedby="note-help"
                  />
                  <span class="help" id="note-help">You can skip this, or say “{isCode ? 'I read this in my editor.' : 'I wrote this by hand.'}”</span>
                </label>
                {unconfirmed ? (
                  <p class="help">
                    Our server only heard about this read later on, maybe because you were offline. So it can’t confirm your
                    time, and we leave it out. You can use the line above to say how you read it.
                  </p>
                ) : (
                  <label class="check">
                    <input type="checkbox" checked={!draft.timed} onChange={(event) => onChange({ timed: !event.currentTarget.checked })} />
                    <span>
                      Leave the time out
                      <span class="help">
                        {isCode
                          ? 'For when we can’t time you fairly: you read it in your own editor, or on paper. We leave out which files you opened, too.'
                          : 'For when we can’t time you fairly: you read it on paper, or had it read out loud.'}
                      </span>
                    </span>
                  </label>
                )}
                {problem && <p class="problem" role="alert">{problem}</p>}
                {draft.id ? (
                  <button type="button" class="button wide-button" aria-disabled={sending} onClick={() => !sending && getLink()}>
                    {sending ? `Locking your ${isCode ? 'code' : 'document'}…` : 'Get the link'}
                  </button>
                ) : (
                  <>
                    <p class="problem" role="status">
                      {serverSilent
                        ? 'We can’t reach our server, so there is no link yet. Your read is saved in this browser.'
                        : 'Waking up our server. This can take a few seconds.'}
                    </p>
                    {serverSilent && <button type="button" class="button wide-button" onClick={onRetry}>Try again</button>}
                  </>
                )}
                <button type="button" class="quiet" onClick={() => onBack()}>Keep reading</button>
              </div>
            )}
          </div></div>
          {leftIn(null)}
          <Sections rows={shown.map((i) => ({ ...rows[i]!, at: i, leaving: leaving && !kept.includes(i), below: leftIn(i) }))} />
          {code && <AsideList aside={code.aside} counted={sections.map(patchOf)} />}
          {!leaving && <CutNames names={cutNamesOf(draft)} />}
        </article>
      </main>
    </>
  )
}
