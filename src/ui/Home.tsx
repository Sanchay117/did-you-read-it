/** Step 1: paste. Also the first thing a visitor sees. */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { sayAsked } from '../ask.ts'
import type { Draft, SentItem } from '../draft.ts'
import { EXAMPLE_SECTIONS, EXAMPLE_SLIP, EXAMPLE_TITLE } from '../example.ts'
import { readFormatted } from '../paste.ts'
import { sayEstimate } from '../reading.ts'
import { MOST_CHARACTERS, splitDocument, wordsIn, type SplitDocument } from '../split.ts'
import { sum } from '../message.ts'
import { SentList } from './Sent.tsx'
import { Sections, Slip, Top } from './parts.tsx'

interface HomeProps {
  draft: Draft | null
  sent: SentItem[]
  /** Who sent them here to read it first, if someone did. */
  askedBy: string | null
  /** True when the visitor asked for our sample document. */
  withSample: boolean
  onStart(document: SplitDocument, sample: boolean): void
  onAsk(): void
  onContinue(): void
  onThrowAway(): void
  onDeleted(item: SentItem): void
}

const inWords = (n: number) => n.toLocaleString('en')

export function Home({ draft, sent, askedBy, withSample, onStart, onAsk, onContinue, onThrowAway, onDeleted }: HomeProps) {
  const [text, setText] = useState('')
  const [sample, setSample] = useState('')
  const box = useRef<HTMLTextAreaElement>(null)
  const start = useRef<HTMLButtonElement>(null)

  const document_ = useMemo(() => splitDocument(text.slice(0, MOST_CHARACTERS)), [text])
  const tooLong = text.length > MOST_CHARACTERS
  const ready = document_.sections.length > 0 && !tooLong
  const isSample = sample !== '' && text === sample

  const loadSample = async () => {
    const { default: words } = await import('../sample.md?raw')
    setSample(words)
    setText(words)
    box.current?.closest('section')?.scrollIntoView({ block: 'start' })
    start.current?.focus({ preventScroll: true })
  }

  useEffect(() => {
    document.title = 'Did you read it?'
    if (withSample) void loadSample()
  }, [withSample])

  // A long text fills the box, and what comes next can be below the screen. Then a paste looks like nothing happened.
  const pasted = useRef(false)
  const actions = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (pasted.current) actions.current?.scrollIntoView({ block: 'nearest' })
    pasted.current = false
  }, [text])

  const paste = (event: ClipboardEvent) => {
    pasted.current = true
    const area = box.current
    const formatted = readFormatted(
      event.clipboardData?.getData('text/html') ?? '', event.clipboardData?.getData('text/plain') ?? '',
    )
    if (!area || formatted === null) return
    event.preventDefault()
    area.setRangeText(formatted, area.selectionStart, area.selectionEnd, 'end')
    setText(area.value)
  }

  return (
    <>
      <Top />
      <main class={`home${askedBy ? ' asked' : ''}`}>
        {askedBy ? (
          <section class="offer">
            <h1>{sayAsked(askedBy)}</h1>
            <p>
              Paste it below and read it. Then you get a link to send to {askedBy}, which shows how long you
              spent, and which sections you never opened. You see all of that first, and you can leave the time out.
            </p>
            <p class="second"><a href="/example">See what {askedBy} will get</a></p>
          </section>
        ) : (
          <section class="offer">
            <h1>Send a document with the time you spent reading&nbsp;it.</h1>
            <p>
              For team leads who keep getting long documents that the sender never read. Here, each one shows how long
              they really spent, and which sections they never opened.
            </p>
            <div class="choices">
              <a class="button" href="/example">See the 38-second example</a>
              <button type="button" class="button outlined" onClick={onAsk}>Ask someone to read it first</button>
            </div>
          </section>
        )}

        {!askedBy && <a class="peek" href="/example" tabIndex={-1} aria-hidden="true">
          <div class="sheet">
            <p class="title">{EXAMPLE_TITLE}</p>
            <Slip text={EXAMPLE_SLIP} />
            <Sections
              rows={EXAMPLE_SECTIONS.slice(0, 8).map(({ heading, seconds }) => ({
                heading, text: '', ink: seconds ? 'enough' : 'never', side: seconds ? `${seconds}\u00a0seconds` : 'Never opened',
              }))}
            />
          </div>
        </a>}

        <section class="sheet paste" aria-labelledby="paste-title">
          {draft && (
            <div class="waiting">
              <p>You were reading <strong>{draft.title}</strong>. It is saved in this browser only.</p>
              <button type="button" class="quiet" onClick={onContinue}>Continue reading</button>
              <button type="button" class="quiet" onClick={onThrowAway}>Throw it away</button>
            </div>
          )}
          <h2 id="paste-title">Paste your document</h2>
          <p id="paste-help">
            Then read it here before you send it. It stays in this browser until you do.
          </p>
          <textarea
            ref={box}
            aria-labelledby="paste-title"
            aria-describedby="paste-help paste-summary"
            spellcheck={false}
            value={text}
            onInput={(event) => setText(event.currentTarget.value)}
            onPaste={paste}
          />
          <div class="actions" ref={actions}>
            <p id="paste-summary" role="status">
              {tooLong
                ? <strong>That is {inWords(text.length)} characters. We take up to {inWords(MOST_CHARACTERS)}, about 40 pages. Send it in parts.</strong>
                : ready
                  ? <>
                      {isSample && <strong>This is our sample document. </strong>}
                      {document_.sections.length === 1 ? '1 section' : `${document_.sections.length} sections`}
                      , {sayEstimate(sum(document_.sections.map(wordsIn)))} to read.
                    </>
                  : null}
            </p>
            {!text && <button type="button" class="quiet" onClick={loadSample}>Use our sample</button>}
            {text && <button type="button" class="quiet" onClick={() => { setText(''); box.current?.focus() }}>Clear</button>}
            <button
              ref={start}
              type="button"
              class="button"
              aria-disabled={!ready}
              onClick={() => (ready ? onStart(document_, isSample) : box.current?.focus())}
            >
              Start reading
            </button>
          </div>
        </section>

        {sent.length > 0 && <SentList items={sent} onDeleted={onDeleted} />}
      </main>
    </>
  )
}
