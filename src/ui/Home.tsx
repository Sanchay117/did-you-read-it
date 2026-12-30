/** Step 1: paste. Also the first thing a visitor sees, and the page where someone checks a document they got. */
import type { ComponentChildren } from 'preact'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { sayAsked } from '../ask.ts'
import { hasChangeInside, linesIn, readChange } from '../change.ts'
import type { Draft, SentItem } from '../draft.ts'
import { EXAMPLE_SECTIONS, EXAMPLE_SLIP, EXAMPLE_TITLE } from '../example.ts'
import { isPdf, KINDS, loadReader, readFile } from '../file.ts'
import { findLeftIn, placeIn, type LeftIn } from '../left-in.ts'
import { isLink, loadChange, readLink, type ChangeLink, type Problem } from '../link.ts'
import { readFormatted } from '../paste.ts'
import { sayEstimate } from '../reading.ts'
import { MOST_CHARACTERS, splitDocument, wordsIn, type SplitDocument } from '../split.ts'
import { isShort, sayAside, sayCode, sayNotCounted, sayThings, sayTrouble, stopAfter, sum, together } from '../message.ts'
import { LeftInList } from './LeftIn.tsx'
import { SendBack } from './SendBack.tsx'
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
  /** True when this is about a document that someone sent them. Then nothing goes to our server. */
  checking: boolean
  /** Set when the visitor asked for one of our samples. */
  withSample: Sample | null
  onStart(document: SplitDocument, sample: boolean, more?: Pick<Draft, 'pdf' | 'code'>): void
  /** Set when they just sent one and want to send another. They know what this is, so they go straight to the box. */
  toBox: boolean
  onAsk(): void
  onCheck(): void
  onContinue(): void
  onThrowAway(): void
  onDeleted(item: SentItem): void
}

/** Where the text in the box came from, when nobody typed it. */
interface Origin {
  /** As it was. The box changes how lines end, and code must stay what it was. */
  text: string
  /** True when we put it there: our sample, the text of a file, or what was behind a link. False when they pasted it. */
  ours: boolean
  sample?: boolean
  pdf?: boolean
  note?: string
  /** What a pull request is called. Only there when we opened its link. */
  title?: string
}

/** The box ends every line the same way, so we do too. Otherwise a file from Windows looks like something they changed. */
const inBox = (words: string) => words.replace(/\r\n?/g, '\n')
const inWords = (n: number) => n.toLocaleString('en')

/** In a terminal, git shows one screen at a time, and copying that loses the rest. On a Mac this copies all of it. */
const COPY_CHANGE = /^Mac/.test(navigator.platform)
  ? 'Run `git diff main | pbcopy` and paste here'
  : 'Paste everything that `git diff main` shows'

export function Home({ draft, sent, askedBy, checking, withSample, toBox, onStart, onAsk, onCheck, onContinue, onThrowAway, onDeleted }: HomeProps) {
  const [text, setText] = useState('')
  const [origin, setOrigin] = useState<Origin | null>(null)
  const [asDocument, setAsDocument] = useState(false)
  /** What is going on with a file or a link: we are waiting for it, or something is wrong with it. */
  const [news, setNews] = useState<{ waiting?: string } | Problem>({})
  const waiting = 'waiting' in news ? news.waiting : undefined
  const [over, setOver] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  const start = useRef<HTMLButtonElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const below = useRef<HTMLDivElement>(null)
  const filled = useRef(false)
  /** Goes up with everything they do, so what we were waiting for doesn't come in after they cleared the box. */
  const turn = useRef(0)

  const untouched = origin !== null && text === inBox(origin.text)
  const raw = untouched ? origin.text : text
  const change = useMemo(() => readChange(raw), [raw])
  const code = asDocument ? null : change
  const tooLong = !code && text.length > MOST_CHARACTERS
  const link = useMemo(() => readLink(text), [text])
  const document_ = useMemo(() => {
    const read = code || tooLong || isLink(text) ? null : splitDocument(text)
    return read?.sections.length ? read : null
  }, [text, !code])
  const words = sum((document_?.sections ?? []).map(wordsIn))
  const left = useMemo(() => (document_ ? findLeftIn(document_) : []), [document_])
  const justRead = left.length === 0 && isShort(words)
  const isSample = untouched && Boolean(origin.sample)
  /** How to get a code change: as long as there is nothing in the box, or something is wrong with it. */
  const showWays = !checking && (!text || (code !== null && 'trouble' in code))

  const write = (words: string) => {
    turn.current++
    setText(words)
    setNews({})
    // Once the box has been empty, what comes next is their own.
    if (!words) setOrigin(null)
  }

  const fill = (from: Omit<Origin, 'ours'>) => {
    filled.current = true
    setOrigin({ ...from, ours: true })
    setAsDocument(false)
    setText(inBox(from.text))
    setNews({})
    box.current?.closest('section')?.scrollIntoView({ block: 'start' })
    const next = start.current ?? below.current
    next?.focus({ preventScroll: true })
  }

  const loadSample = async (kind: Sample) => {
    const { default: words } = await SAMPLES[kind]()
    fill({ text: words, sample: true })
  }

  const waitFor = async (what: string, work: Promise<Omit<Origin, 'ours'> | Problem>) => {
    const mine = ++turn.current
    setNews({ waiting: what })
    const got = await work
    if (mine !== turn.current) return
    if ('trouble' in got) setNews(got)
    else fill(got)
  }

  const takeFile = (chosen: File) => {
    if (waiting) return
    const words = box.current?.value ?? ''
    const ours = origin?.ours && words === inBox(origin.text)
    if (words && !ours && !isLink(words)) return setNews({ trouble: 'There is already text in the box. Clear it first, then add your file.' })
    void waitFor('Reading your file…', readFile(chosen))
  }

  const open = ({ from, plain }: ChangeLink) => {
    if (from) void waitFor(`Getting it from ${from.site}…`, loadChange(from, plain))
  }

  useEffect(() => {
    document.title = checking ? 'Check a document you got' : 'Did you read it?'
    if (checking) heading.current?.focus({ preventScroll: true })
    if (withSample) void loadSample(withSample)
  }, [withSample])

  const goToBox = () => {
    box.current?.closest('section')?.scrollIntoView({ block: 'start' })
    box.current?.focus({ preventScroll: true })
  }
  useEffect(() => { if (toBox) goToBox() }, [toBox])

  // A file can be dropped anywhere on the page. Otherwise the browser would leave us and open it.
  const takeDropped = useRef(takeFile)
  takeDropped.current = takeFile
  useEffect(() => {
    const drag = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes('Files')) return
      event.preventDefault()
      setOver(event.type === 'dragover')
      const dropped = event.dataTransfer.files[0]
      if (event.type === 'drop' && dropped) takeDropped.current(dropped)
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
    if (!area || waiting) return
    const copied = [...event.clipboardData?.files ?? []].find(isPdf)
    if (copied) {
      event.preventDefault()
      return takeFile(copied)
    }
    filled.current = true
    const plain = event.clipboardData?.getData('text/plain') ?? ''
    // They opened a link that we couldn't, and this is what was behind it. So it takes the link's place.
    const instead = plain !== '' && isLink(area.value)
    if (instead) area.select()
    if (area.selectionStart === 0 && area.selectionEnd === area.value.length) {
      setOrigin({ text: plain, ours: false })
      setAsDocument(false)
      const pasted = readLink(plain)
      if (pasted?.from && !checking) {
        event.preventDefault()
        write(plain.trim())
        return open(pasted)
      }
    }
    const formatted = readChange(plain) ? null : readFormatted(event.clipboardData?.getData('text/html') ?? '', plain)
    if (formatted === null && !instead) return
    event.preventDefault()
    area.setRangeText(formatted ?? plain, area.selectionStart, area.selectionEnd, 'end')
    write(area.value)
  }

  /** When we can't open a link but they can: how to get the text here. The box waits for it, so they can paste right away. */
  const sayProblem = ({ trouble, plain }: Problem) => (
    <strong>
      <Words text={trouble} />
      {plain && (
        <>
          {' '}<a href={plain} target="_blank" rel="noreferrer" onClick={() => box.current?.focus()}>Open it as plain text</a>,
          copy the whole page, and paste it here.
        </>
      )}
    </strong>
  )

  /** What we make of the text so far, and how to start with it when that is possible. */
  const [summary, begin] = ((): [ComponentChildren, (() => void)?] => {
    if (waiting) return [waiting]
    if ('trouble' in news) return [sayProblem(news)]
    if (checking && link?.from) return [<strong>This is a link to a {link.from.thing} on {link.from.site}. Here we only check documents.</strong>]
    if (checking && code) return [<strong>This looks like a code change. Here we only check documents.</strong>]
    if (link?.from) return [`This is a link to a ${link.from.thing} on ${link.from.site}.`, () => open(link)]
    if (link) return [sayProblem({ trouble: 'We can only open links to github.com and gitlab.com.', plain: link.plain })]
    if (code && 'trouble' in code) return [sayProblem({ trouble: sayTrouble(code) })]
    if (code) {
      const { title, sections, aside } = code
      return [
        <>
          <strong>{isSample ? 'This is our sample, a real change to this app' : origin?.title?.replace(/\.$/, '') || 'This is a code change'}: </strong>
          {sayCode(sections.map(linesIn))}.
          {aside.length > 0 && ` ${sayNotCounted(aside.length)}: ${sayAside(aside)}.`}
          {!isSample && origin?.title === undefined && <span class="help"><Words text="Is a new file missing? Git leaves it out until you run `git add`." /></span>}
        </>,
        () => onStart({ title: origin?.title || title, sections }, isSample, { code: { aside } }),
      ]
    }
    if (tooLong) return [<strong>That is {inWords(text.length)} characters. We take up to {inWords(MOST_CHARACTERS)}, about 40 pages. Send it in parts.</strong>]
    if (isLink(text)) return [<strong>We can’t open this link. Open it, copy everything, and paste it here.</strong>]
    if (!document_) return [null]
    return [
      <>
        {isSample && <strong>This is our sample document. </strong>}
        {document_.sections.length === 1 ? '1 section' : `${document_.sections.length} sections`}
        {/* Someone who checks a document sees the time on the yellow slip below. */}
        <span class={checking ? 'unseen' : ''}>, {sayEstimate(words)} to read</span>.
        {!change && hasChangeInside(text) && <span class="help">Most of this looks like a code change. To go through it file by file, paste only the change.</span>}
        {origin?.note && <span class="help">{origin.note}</span>}
        {left.length > 0 && <span class="unseen"> {sayThings(left.length)} may be left in by mistake.</span>}
      </>,
      () => onStart(document_, isSample, origin?.pdf ? { pdf: true } : {}),
    ]
  })()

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
              Got a pull request? <a href="#paste" onClick={goToBox}>Paste its link</a> or <a href="/example-code">see an example</a>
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
          <h2 id="paste-title">{checking ? 'Paste the document you got' : askedBy ? 'Paste your document' : 'Paste your document or pull request link'}</h2>
          <p id="paste-help">
            {checking
              ? 'It stays in this browser. We never see it, and nobody is told.'
              : 'Then read it here before you send it. It stays in this browser until you do.'}
          </p>
          <textarea
            ref={box}
            class={[code && 'is-code', over && 'over'].filter(Boolean).join(' ')}
            aria-labelledby="paste-title"
            aria-describedby={`paste-help ${checking ? '' : 'paste-lock '}${showWays ? 'paste-code ' : ''}paste-summary`}
            spellcheck={false}
            readOnly={Boolean(waiting)}
            value={text}
            onInput={(event) => write(event.currentTarget.value)}
            onPaste={paste}
          />
          {!checking && (
            <p class="help" id="paste-lock">
              Your text is locked in this browser before it’s sent. The key is only in your link, so we can’t read it.
            </p>
          )}
          {showWays && (
            <p class="help" id="paste-code">
              <Words text={`GitHub and GitLab links work. Private ones take one more step. No pull request yet? ${COPY_CHANGE}.`} />
            </p>
          )}
          <div class="below" ref={below} tabIndex={-1}>
          <div class="actions">
            <p id="paste-summary" role="status">{summary}</p>
            {!text && !waiting && (
              <>
                <button type="button" class="quiet" onClick={() => { void loadReader().catch(() => {}); picker.current?.click() }}>Choose a PDF</button>
                <button type="button" class="quiet" onClick={() => void loadSample('document')}>Use our sample</button>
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
                if (chosen) takeFile(chosen)
              }}
            />
            {change && (
              <button key="kind" type="button" class="quiet" onClick={() => setAsDocument(!asDocument)}>
                {asDocument ? 'Treat it as a code change' : 'Treat it as a document'}
              </button>
            )}
            {text && <button key="clear" type="button" class="quiet" onClick={() => { write(''); box.current?.focus() }}>Clear</button>}
            {!checking && (
              <button
                key="start"
                ref={start}
                type="button"
                class="button"
                aria-disabled={!begin}
                onClick={() => (begin ? begin() : box.current?.focus())}
              >
                {link && begin ? 'Open it' : 'Start reading'}
              </button>
            )}
          </div>
          {document_ && !waiting && (left.length > 0 || checking) && (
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
