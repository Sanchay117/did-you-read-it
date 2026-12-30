/** The reader's page: opens what is behind a link. */
import { render } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { openLink } from '../api.ts'
import { fingerprints, readLinkPart, unlock, type SealedDocument } from '../seal.ts'
import { DocumentView } from '../ui/DocumentView.tsx'
import { Top } from '../ui/parts.tsx'
import '../styles.css'

interface Opened extends SealedDocument {
  seconds: number[] | null
  cut: number
  times: { opened: string; sent: string }
  /** False when the text isn't the text that was there when the reading started. */
  sameText: boolean
}

type State = { is: 'opening' } | { is: 'open'; document: Opened } | { is: 'incomplete' | 'gone' | 'unreachable' }

async function open(): Promise<State> {
  const link = readLinkPart(location.hash)
  if (!link) return { is: 'incomplete' }
  let row
  try {
    row = await openLink(link.id)
  } catch {
    return { is: 'unreachable' }
  }
  if (!row) return { is: 'gone' }
  try {
    const sealed = await unlock(link.key, link.id, row.body)
    const prints = await fingerprints(link.key, sealed.sections, sealed.code?.aside)
    const sameText = prints.length === row.kept.length && prints.every((print, i) => print === row.prints[row.kept[i]!])
    const cut = row.prints.length - row.kept.length
    return {
      is: 'open',
      document: {
        ...sealed, sameText, cut,
        seconds: row.timed && sameText ? row.seconds : null,
        // Our server only knows how many were cut. When the names don't add up to that, we show none.
        cutNames: sealed.cutNames?.length === cut ? sealed.cutNames : [],
        times: { opened: row.opened_at, sent: row.sent_at },
      },
    }
  } catch {
    return { is: 'incomplete' }
  }
}

const PROBLEM = {
  incomplete: ['Part of this link is missing or changed.', 'The end of the link holds the key to what is behind it. Ask for it again, and copy all of it.'],
  gone: ['There is nothing behind this link.', 'The sender may have deleted it.'],
  unreachable: ['We couldn’t reach our server.', 'What they sent is still there. Try again in a moment.'],
} as const

function labelFor({ sameText, sample, code, pdf }: Opened): string | undefined {
  if (!sameText) return `This ${code ? 'code' : 'text'} is not the one they opened at the start, so we don’t show a time.`
  if (sample) return code ? 'This is our sample, a real change to this app.' : 'This is our sample document, not a real plan.'
  if (pdf) return 'These are the words of a PDF, without its pictures and charts.'
}

function Reader() {
  const [state, setState] = useState<State>({ is: 'opening' })
  const [slow, setSlow] = useState(false)
  const load = () => {
    setState({ is: 'opening' })
    void open().then(setState)
  }
  useEffect(() => {
    load()
    const timer = setTimeout(() => setSlow(true), 2500)
    addEventListener('hashchange', load)
    return () => clearTimeout(timer)
  }, [])

  const title = state.is === 'open' ? state.document.title : ''
  useEffect(() => {
    if (title) document.title = title
  }, [title])

  if (state.is === 'open') {
    const { document: opened } = state
    return (
      <DocumentView
        title={opened.title}
        sections={opened.sections}
        seconds={opened.seconds}
        cut={opened.cut}
        cutNames={opened.cutNames}
        tell={opened.tell}
        note={opened.note}
        code={opened.code}
        times={opened.times}
        label={labelFor(opened)}
      />
    )
  }
  if (state.is === 'opening') {
    return (
      <>
        <Top />
        <main class="page narrow"><p class="waiting-line" role="status">{slow ? 'Waking up our server. This can take a few seconds.' : 'Opening the link…'}</p></main>
      </>
    )
  }
  const [what, then] = PROBLEM[state.is]
  return (
    <>
      <Top />
      <main class="page narrow">
        <article class="sheet">
          <h1 class="ready">{what}</h1>
          <p>{then}</p>
          {state.is === 'unreachable' && <button type="button" class="button" onClick={load}>Try again</button>}
        </article>
      </main>
    </>
  )
}

render(<Reader />, document.getElementById('app')!)
