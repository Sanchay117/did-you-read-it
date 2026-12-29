/** Step 3: see your own result first. Then cut what you didn't read, or say which files you didn't open. */
import { useEffect, useRef, useState } from 'preact/hooks'
import { ServerTrouble } from '../api.ts'
import { patchOf } from '../change.ts'
import {
  cutNamesOf, keptOf, neverOpened, secondsOf, secondsUnconfirmed, send, shortNames, type Draft, type SentItem,
} from '../draft.ts'
import { codeSlipFor, cutFor, sayNote, slipFor } from '../message.ts'
import { AsideList } from './Code.tsx'
import { CutNames, rowsFor, Sections, sizesOf, Slip, Top, useArrive } from './parts.tsx'

interface ResultProps {
  draft: Draft
  /** Our server hasn't answered yet, so there is no link to make. */
  serverSilent: boolean
  onChange(change: Partial<Draft>): void
  onRetry(): void
  onBack(): void
  onSent(item: SentItem): void
}

/** Longer than this and we would rather leave the time out than keep the sender waiting. */
const LONGEST_HOLD = 15
const NOTE_LENGTH = 140

const TROUBLE: Record<ServerTrouble['kind'], string> = {
  unreachable: 'We couldn’t reach our server, so nothing was sent. Your read is saved in this browser.',
  clock: 'Our server’s clock doesn’t agree with this time, so nothing was sent. You can leave the time out.',
  gone: 'This one was already sent or deleted, so it can’t be sent again. Start again with a new read.',
}

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export function Result({ draft, serverSilent, onChange, onRetry, onBack, onSent }: ResultProps) {
  const heading = useArrive(`Your result: ${draft.title}`)
  const { sections, code } = draft
  const isCode = code !== undefined
  const sizes = sizesOf(sections, isCode)
  const seconds = secondsOf(draft)
  const plan = cutFor(sizes, seconds)
  const never = isCode ? shortNames(neverOpened(draft), draft) : []

  const [deciding, setDeciding] = useState(isCode ? never.length > 0 && !code.tell : plan.cut > 0 && !draft.cut)
  const [leaving, setLeaving] = useState(false)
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

  const cut = () => {
    onChange({ cut: true })
    setDeciding(false)
    setLeaving(true)
    setTimeout(() => setLeaving(false), calm() ? 0 : 600)
  }
  const putBack = () => {
    onChange({ cut: false })
    setDeciding(true)
  }
  /** Code can't be cut just because nobody read it. So the sender can say it instead. */
  const tell = (yes: boolean) => {
    if (code) onChange({ code: { ...code, tell: yes } })
    setDeciding(!yes)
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
            {deciding && isCode ? (
              <div class="next-step">
                <button type="button" class="button wide-button" onClick={() => tell(true)}>Tell them what I didn’t open</button>
                <p>Puts a note at the top of their page.</p>
                <button type="button" class="quiet" onClick={onBack}>Keep reading</button>
                <button type="button" class="quiet" onClick={() => setDeciding(false)}>Next, without a note</button>
              </div>
            ) : deciding ? (
              <div class="next-step">
                {plan.kept.length > 0 ? (
                  <>
                    <button type="button" class="button wide-button" onClick={cut}>Cut what I didn’t read</button>
                    <p>Leaves {plan.kept.length} of {sizes.length} sections. {plan.saves}</p>
                    <button type="button" class="quiet" onClick={onBack}>Keep reading</button>
                    <button type="button" class="quiet" onClick={() => setDeciding(false)}>Next, without cutting</button>
                  </>
                ) : (
                  <>
                    <button type="button" class="button wide-button" onClick={onBack}>Keep reading</button>
                    <p>No section was open long enough to keep, so there is nothing to cut down to.</p>
                    <button type="button" class="quiet" onClick={() => setDeciding(false)}>Next: get the link</button>
                  </>
                )}
              </div>
            ) : (
              <div class="next-step">
                {draft.cut && (
                  <p class="done" role="status">
                    <strong>{plan.saves}</strong> <button type="button" class="quiet" onClick={putBack}>Undo</button>
                  </p>
                )}
                {code?.tell && never.length > 0 && (
                  <div class="told" role="status">
                    <blockquote>{sayNote(never)}</blockquote>
                    <p class="help">This will be at the top of their page{never.length > 3 && ', with the names of the files'}.</p>
                    <button type="button" class="quiet" onClick={() => tell(false)}>Take it out</button>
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
                <button type="button" class="quiet" onClick={onBack}>Keep reading</button>
              </div>
            )}
          </div></div>
          <Sections rows={shown.map((i) => ({ ...rows[i]!, leaving: leaving && !kept.includes(i) }))} />
          {code && <AsideList aside={code.aside} counted={sections.map(patchOf)} />}
          {!leaving && <CutNames names={cutNamesOf(draft)} />}
        </article>
      </main>
    </>
  )
}
