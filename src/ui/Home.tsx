/** Step 1: paste. Also the first thing a visitor sees, and the page where someone checks a document they got. */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { sayAsked } from '../ask.ts'
import type { Draft, SentItem } from '../draft.ts'
import { EXAMPLE_SECTIONS, EXAMPLE_SLIP, EXAMPLE_TITLE } from '../example.ts'
import { isPdf, KINDS, loadReader, readFile } from '../file.ts'
import { findLeftIn, placeIn, type LeftIn } from '../left-in.ts'
import { readFormatted } from '../paste.ts'
import { sayEstimate } from '../reading.ts'
import { MOST_CHARACTERS, splitDocument, wordsIn, type SplitDocument } from '../split.ts'
import { isShort, sayThings, stopAfter, sum, together } from '../message.ts'
import { LeftInList } from './LeftIn.tsx'
import { SendBack } from './SendBack.tsx'
import { SentList } from './Sent.tsx'
import { Sections, Slip, Top } from './parts.tsx'

interface HomeProps {
  draft: Draft | null
  sent: SentItem[]
  /** Who sent them here to read it first, if someone did. */
  askedBy: string | null
  /** True when this is about a document that someone sent them. Then nothing goes to our server. */
  checking: boolean
  /** True when the visitor asked for our sample document. */
  withSample: boolean
  onStart(document: SplitDocument, sample: boolean, pdf: boolean): void
  /** Set when they just sent one and want to send another. They know what this is, so they go straight to the box. */
  toBox: boolean
  onAsk(): void
  onCheck(): void
  onContinue(): void
  onThrowAway(): void
  onDeleted(item: SentItem): void
}

/** What we put in the box ourselves: our sample, or the text of a file. */
interface Origin {
  text: string
  sample?: boolean
  pdf?: boolean
  note?: string
}

/** The box ends every line the same way, so we do too. Otherwise a file from Windows looks like something they changed. */
const inBox = (words: string) => words.replace(/\r\n?/g, '\n')
/** A link and nothing else. Nobody spends time reading that, and a page like ours isn't allowed to open what is behind it. */
const isLink = (words: string) => /^\s*https?:\/\/\S+\s*$/i.test(words)
const inWords = (n: number) => n.toLocaleString('en')

export function Home({ draft, sent, askedBy, checking, withSample, toBox, onStart, onAsk, onCheck, onContinue, onThrowAway, onDeleted }: HomeProps) {
  const [text, setText] = useState('')
  const [origin, setOrigin] = useState<Origin | null>(null)
  /** What is going on with a file: we are reading it, or something is wrong with it. */
  const [file, setFile] = useState<{ reading: boolean; trouble?: string }>({ reading: false })
  const [over, setOver] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  const start = useRef<HTMLButtonElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const below = useRef<HTMLDivElement>(null)
  const filled = useRef(false)

  const document_ = useMemo(() => splitDocument(text.slice(0, MOST_CHARACTERS)), [text])
  const tooLong = text.length > MOST_CHARACTERS
  const onlyLink = isLink(text)
  const ready = document_.sections.length > 0 && !tooLong && !onlyLink && !file.reading
  const isSample = Boolean(origin?.sample) && text === origin?.text
  const words = sum(document_.sections.map(wordsIn))
  const left = useMemo(() => (ready ? findLeftIn(document_) : []), [document_, ready])
  const justRead = left.length === 0 && isShort(words)

  const change = (words: string) => {
    setText(words)
    setFile({ reading: false })
    // Once the box has been empty, what comes next is their own.
    if (!words) setOrigin(null)
  }

  const fill = (from: Origin) => {
    filled.current = true
    setOrigin(from)
    setText(from.text)
    setFile({ reading: false })
    box.current?.closest('section')?.scrollIntoView({ block: 'start' })
    const next = start.current ?? below.current
    next?.focus({ preventScroll: true })
  }

  const loadSample = async () => {
    const { default: words } = await import('../sample.md?raw')
    fill({ text: words, sample: true })
  }

  const takeFile = async (chosen: File) => {
    if (file.reading) return
    const words = box.current?.value
    if (words && words !== origin?.text) return setFile({ reading: false, trouble: 'There is already text in the box. Clear it first, then add your file.' })
    setFile({ reading: true })
    const read = await readFile(chosen)
    if ('trouble' in read) setFile({ reading: false, trouble: read.trouble })
    else fill({ ...read, text: inBox(read.text) })
  }

  useEffect(() => {
    document.title = checking ? 'Check a document you got' : 'Did you read it?'
    if (checking) heading.current?.focus({ preventScroll: true })
    if (withSample) void loadSample()
  }, [withSample])

  useEffect(() => {
    if (!toBox) return
    box.current?.closest('section')?.scrollIntoView({ block: 'start' })
    box.current?.focus({ preventScroll: true })
  }, [toBox])

  // A file can be dropped anywhere on the page. Otherwise the browser would leave us and open it.
  const takeDropped = useRef(takeFile)
  takeDropped.current = takeFile
  useEffect(() => {
    const drag = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes('Files')) return
      event.preventDefault()
      setOver(event.type === 'dragover')
      const dropped = event.dataTransfer.files[0]
      if (event.type === 'drop' && dropped) void takeDropped.current(dropped)
    }
    const leave = (event: DragEvent) => { if (!event.relatedTarget) setOver(false) }
    addEventListener('dragover', drag)
    addEventListener('drop', drag)
    addEventListener('dragleave', leave)
    return () => {
      removeEventListener('dragover', drag)
      removeEventListener('drop', drag)
      removeEventListener('dragleave', leave)
    }
  }, [])

  // A long text fills the box, and what comes next can be below the screen. Then a paste looks like nothing happened.
  useEffect(() => {
    if (filled.current) below.current?.scrollIntoView({ block: 'nearest' })
    filled.current = false
  }, [text])

  /** Selects it in the box, so they can type over it. */
  const select = (line: LeftIn) => {
    const area = box.current!
    const place = placeIn(text, line)
    area.focus()
    if (!place) return
    area.setSelectionRange(...place)
    // A box doesn't go to what is selected by itself. A copy of it with only the text before that tells us how far down it is.
    const copy = area.cloneNode() as HTMLTextAreaElement
    copy.value = text.slice(0, place[0])
    copy.style.cssText = `position: absolute; visibility: hidden; height: 0; width: ${area.offsetWidth}px`
    area.after(copy)
    area.scrollTop = copy.scrollHeight - area.clientHeight / 2
    copy.remove()
  }

  const paste = (event: ClipboardEvent) => {
    const area = box.current
    if (!area || file.reading) return
    const copied = [...event.clipboardData?.files ?? []].find(isPdf)
    if (copied) {
      event.preventDefault()
      return void takeFile(copied)
    }
    filled.current = true
    const plain = event.clipboardData?.getData('text/plain') ?? ''
    // They opened a link that we couldn't, and this is what was behind it. So it takes the link's place.
    const instead = plain !== '' && isLink(area.value)
    if (instead) area.select()
    if (area.selectionStart === 0 && area.selectionEnd === area.value.length) setOrigin(null)
    const formatted = readFormatted(event.clipboardData?.getData('text/html') ?? '', plain)
    if (formatted === null && !instead) return
    event.preventDefault()
    area.setRangeText(formatted ?? plain, area.selectionStart, area.selectionEnd, 'end')
    change(area.value)
  }

  return (
    <>
      <Top />
      <main class={`home${askedBy || checking ? ' asked' : ''}`}>
        {checking ? (
          <section class="offer">
            <h1 ref={heading} tabIndex={-1}>Check a document you&nbsp;got.</h1>
            <p>
              You see how long it will take you, and what looks left in by mistake. Then you get a polite reply
              to send back.
            </p>
          </section>
        ) : askedBy ? (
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
              <button type="button" class="button outlined" onClick={onCheck}>Check a document you got</button>
            </div>
            <p class="second">
              Is someone about to send you one? <button type="button" class="quiet" onClick={onAsk}>Ask them to read it first</button>
            </p>
          </section>
        )}

        {!askedBy && !checking && <a class="peek" href="/example" tabIndex={-1} aria-hidden="true">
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
          {draft && !checking && (
            <div class="waiting">
              <p>You were reading <strong>{draft.title}</strong>{stopAfter(draft.title)} It is saved in this browser only.</p>
              <button type="button" class="quiet" onClick={onContinue}>Continue reading</button>
              <button type="button" class="quiet" onClick={onThrowAway}>Throw it away</button>
            </div>
          )}
          <h2 id="paste-title">{checking ? 'Paste the document you got' : 'Paste your document'}</h2>
          <p id="paste-help">
            {checking
              ? 'It stays in this browser. We never see it, and nobody is told.'
              : 'Then read it here before you send it. It stays in this browser until you do.'}
          </p>
          <textarea
            ref={box}
            class={over ? 'over' : ''}
            aria-labelledby="paste-title"
            aria-describedby={`paste-help ${checking ? '' : 'paste-lock '}paste-summary`}
            spellcheck={false}
            readOnly={file.reading}
            value={text}
            onInput={(event) => change(event.currentTarget.value)}
            onPaste={paste}
          />
          {!checking && (
            <p class="help" id="paste-lock">
              Your text is locked in this browser before it’s sent. The key is only in your link, so we can’t read it.
            </p>
          )}
          <div class="below" ref={below} tabIndex={-1}>
          <div class="actions">
            <p id="paste-summary" role="status">
              {file.reading ? 'Reading your file…'
                : file.trouble ? <strong>{file.trouble}</strong>
                : tooLong ? <strong>That is {inWords(text.length)} characters. We take up to {inWords(MOST_CHARACTERS)}, about 40 pages. Send it in parts.</strong>
                : onlyLink ? <strong>We can’t open this link. Open it, copy everything, and paste it here.</strong>
                : ready ? (
                  <>
                    {isSample && <strong>This is our sample document. </strong>}
                    {document_.sections.length === 1 ? '1 section' : `${document_.sections.length} sections`}
                    {/* Someone who checks a document sees the time on the yellow slip below. */}
                    <span class={checking ? 'unseen' : ''}>, {sayEstimate(words)} to read</span>.
                    {origin?.note && <span class="help">{origin.note}</span>}
                    {left.length > 0 && <span class="unseen"> {sayThings(left.length)} may be left in by mistake.</span>}
                  </>
                ) : null}
            </p>
            {!text && !file.reading && (
              <>
                <button type="button" class="quiet" onClick={() => { void loadReader().catch(() => {}); picker.current?.click() }}>Choose a PDF</button>
                <button type="button" class="quiet" onClick={() => void loadSample()}>Use our sample</button>
              </>
            )}
            <input
              ref={picker}
              type="file"
              accept={KINDS}
              hidden
              onChange={(event) => {
                const chosen = event.currentTarget.files?.[0]
                // So the same file can be chosen again.
                event.currentTarget.value = ''
                if (chosen) void takeFile(chosen)
              }}
            />
            {text && <button key="clear" type="button" class="quiet" onClick={() => { change(''); box.current?.focus() }}>Clear</button>}
            {!checking && (
              <button
                key="start"
                ref={start}
                type="button"
                class="button"
                aria-disabled={!ready}
                onClick={() => (ready ? onStart(document_, isSample, Boolean(origin?.pdf)) : box.current?.focus())}
              >
                Start reading
              </button>
            )}
          </div>
          {ready && (left.length > 0 || checking) && (
            <div class={`findings${checking ? ' two' : ''}`}>
              {checking && (
                <div class="slip">
                  <p class="big">{together(`It will take you ${sayEstimate(words)}.`)}</p>
                  <p class="small">{left.length ? `${sayThings(left.length)} may be left in by mistake.` : justRead ? 'That’s short, so just read it.' : 'We found nothing left in by mistake.'}</p>
                </div>
              )}
              <section class="list" aria-labelledby="left-title">
                <h3 id="left-title">Left in by mistake?</h3>
                {left.length > 0 ? <LeftInList lines={left} sections={document_.sections} onGo={select} /> : <p>We found nothing.</p>}
                <p class="help">
                  {left.length > 0 && `Press one to find it in the box${checking ? '' : ', and fix it there'}. `}
                  We only look for blanks and for what a chatbot said. A wrong number you only find by reading.
                </p>
              </section>
              {checking && !justRead && (
                <section aria-labelledby="back-title">
                  <h3 id="back-title">Send it back</h3>
                  <SendBack words={words} left={left} sections={document_.sections} />
                </section>
              )}
            </div>
          )}
          </div>
          {checking && (
            <p class="ask-too">Is someone about to send you one? <button type="button" class="quiet" onClick={onAsk}>Ask them to read it first</button></p>
          )}
        </section>

        {!checking && sent.length > 0 && <SentList items={sent} onDeleted={onDeleted} />}
      </main>
    </>
  )
}
