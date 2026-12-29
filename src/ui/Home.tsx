/** Step 1: paste. Also the first thing a visitor sees. */
import type { ComponentChildren } from 'preact'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { sayAsked } from '../ask.ts'
import { hasChangeInside, linesIn, readChange, type CodeExtra } from '../change.ts'
import type { Draft, SentItem } from '../draft.ts'
import { EXAMPLE_SECTIONS, EXAMPLE_SLIP, EXAMPLE_TITLE } from '../example.ts'
import { readFormatted } from '../paste.ts'
import { sayEstimate } from '../reading.ts'
import { MOST_CHARACTERS, splitDocument, wordsIn, type SplitDocument } from '../split.ts'
import { sayAside, sayCode, sayNotCounted, sayTrouble, sum } from '../message.ts'
import { SentList } from './Sent.tsx'
import { Sections, Slip, Top, Words } from './parts.tsx'

const SAMPLES = {
  document: () => import('../sample.md?raw'),
  code: () => import('../example-code.diff?raw'),
}
export type Sample = keyof typeof SAMPLES

interface HomeProps {
  draft: Draft | null
  sent: SentItem[]
  /** Who sent them here to read it first, if someone did. */
  askedBy: string | null
  /** Set when the visitor asked for one of our samples. */
  withSample: Sample | null
  onStart(document: SplitDocument, sample: boolean, code?: CodeExtra): void
  onAsk(): void
  onContinue(): void
  onThrowAway(): void
  onDeleted(item: SentItem): void
}

const inWords = (n: number) => n.toLocaleString('en')

/** In a terminal, git shows one screen at a time, and copying that loses the rest. On a Mac this copies all of it. */
const COPY_CHANGE = /^Mac/.test(navigator.platform)
  ? 'run `git diff main | pbcopy` and paste here'
  : 'paste everything that `git diff main` shows'

export function Home({ draft, sent, askedBy, withSample, onStart, onAsk, onContinue, onThrowAway, onDeleted }: HomeProps) {
  const [text, setText] = useState('')
  const [sample, setSample] = useState('')
  /** What was on the clipboard. The box changes how lines end, and code must stay what it was. */
  const [pasted, setPasted] = useState('')
  const [asDocument, setAsDocument] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  const start = useRef<HTMLButtonElement>(null)

  const change = useMemo(() => readChange(pasted.replace(/\r\n?/g, '\n') === text ? pasted : text), [text, pasted])
  const code = asDocument ? null : change
  const document_ = useMemo(() => (code ? null : splitDocument(text.slice(0, MOST_CHARACTERS))), [text, !code])
  const tooLong = !code && text.length > MOST_CHARACTERS
  const isSample = sample !== '' && text === sample
  /** How to get a code change: as long as there is nothing in the box, or something is wrong with it. */
  const showWays = !text || (code !== null && 'trouble' in code)

  const loadSample = async (kind: Sample) => {
    const { default: words } = await SAMPLES[kind]()
    setSample(words)
    setText(words)
    setAsDocument(false)
    box.current?.closest('section')?.scrollIntoView({ block: 'start' })
    start.current?.focus({ preventScroll: true })
  }

  useEffect(() => {
    document.title = 'Did you read it?'
    if (withSample) void loadSample(withSample)
  }, [withSample])

  // A long text fills the box, and what comes next can be below the screen. Then a paste looks like nothing happened.
  const justPasted = useRef(false)
  const actions = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (justPasted.current) actions.current?.scrollIntoView({ block: 'nearest' })
    justPasted.current = false
  }, [text])

  const paste = (event: ClipboardEvent) => {
    justPasted.current = true
    const area = box.current
    const plain = event.clipboardData?.getData('text/plain') ?? ''
    if (!area) return
    if (area.selectionStart === 0 && area.selectionEnd === area.value.length) {
      setPasted(plain)
      setAsDocument(false)
    }
    const formatted = readChange(plain) ? null : readFormatted(event.clipboardData?.getData('text/html') ?? '', plain)
    if (formatted === null) return
    event.preventDefault()
    area.setRangeText(formatted, area.selectionStart, area.selectionEnd, 'end')
    setText(area.value)
  }
  const clear = () => {
    setText('')
    setAsDocument(false)
    box.current?.focus()
  }

  /** What we make of the text so far, and how to start with it when that is possible. */
  const [summary, begin] = ((): [ComponentChildren, (() => void)?] => {
    if (code && 'trouble' in code) return [<strong><Words text={sayTrouble(code)} /></strong>]
    if (code) {
      const { title, sections, aside } = code
      return [
        <>
          <strong>{isSample ? 'This is our sample, a real change to this app: ' : 'This is a code change: '}</strong>
          {sayCode(sections.map(linesIn))}.
          {aside.length > 0 && ` ${sayNotCounted(aside.length)}: ${sayAside(aside)}.`}
          {!isSample && <span class="help"><Words text="Is a new file missing? Git leaves it out until you run `git add`." /></span>}
        </>,
        () => onStart({ title, sections }, isSample, { aside, tell: false }),
      ]
    }
    if (tooLong) return [<strong>That is {inWords(text.length)} characters. We take up to {inWords(MOST_CHARACTERS)}, about 40 pages. Send it in parts.</strong>]
    if (!document_?.sections.length) return [null]
    return [
      <>
        {isSample && <strong>This is our sample document. </strong>}
        {document_.sections.length === 1 ? '1 section' : `${document_.sections.length} sections`}
        , {sayEstimate(sum(document_.sections.map(wordsIn)))} to read.
        {!change && hasChangeInside(text) && <span class="help">Most of this looks like a code change. To go through it file by file, paste only the change.</span>}
      </>,
      () => onStart(document_, isSample),
    ]
  })()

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
            <p class="second"><a href="/example-code">It works for code changes too</a></p>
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
            class={code ? 'is-code' : ''}
            aria-labelledby="paste-title"
            aria-describedby={showWays ? 'paste-help paste-code paste-summary' : 'paste-help paste-summary'}
            spellcheck={false}
            value={text}
            onInput={(event) => setText(event.currentTarget.value)}
            onPaste={paste}
          />
          {showWays && (
            <p class="help" id="paste-code">
              <Words text={`For a code change, ${COPY_CHANGE}. Or put \`.diff\` right after the number in a GitHub pull request’s link, and copy that whole page.`} />
            </p>
          )}
          <div class="actions" ref={actions}>
            <p id="paste-summary" role="status">{summary}</p>
            {!text && <button type="button" class="quiet" onClick={() => loadSample('document')}>Use our sample</button>}
            {change && (
              <button type="button" class="quiet" onClick={() => setAsDocument(!asDocument)}>
                {asDocument ? 'Treat it as a code change' : 'Treat it as a document'}
              </button>
            )}
            {text && <button type="button" class="quiet" onClick={clear}>Clear</button>}
            <button
              ref={start}
              type="button"
              class="button"
              aria-disabled={!begin}
              onClick={() => (begin ? begin() : box.current?.focus())}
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
