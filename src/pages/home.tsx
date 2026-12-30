/** The sender's page: paste, read, see your result, send. */
import { render } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { readAskPart } from '../ask.ts'
import {
  loadDraft, loadSent, newDraft, noteStart, saveDraft, saveSent, type Draft, type SentItem,
} from '../draft.ts'
import type { SplitDocument } from '../split.ts'
import { Ask } from '../ui/Ask.tsx'
import { Home } from '../ui/Home.tsx'
import { Read } from '../ui/Read.tsx'
import { Result } from '../ui/Result.tsx'
import { Sent } from '../ui/Sent.tsx'
import '../styles.css'

/** Or the end of a link that asks someone to read here first. That is the first page too. */
type Step = 'home' | 'paste' | 'sample' | 'sample-code' | 'check' | 'ask' | 'read' | 'result' | 'sent'

function App() {
  const [draft, setDraft] = useState<Draft | null>(loadDraft)
  const [sent, setSent] = useState<SentItem[]>(loadSent)
  const [step, setStep] = useState<Step>(() => (location.hash.slice(1) || 'home') as Step)
  const [serverSilent, setServerSilent] = useState(false)
  const [toRed, setToRed] = useState(false)

  // The newest draft, for things that finish after the screen has moved on.
  const latest = useRef(draft)
  const change = (part: Partial<Draft>, show = true) => {
    if (!latest.current) return
    latest.current = { ...latest.current, ...part }
    saveDraft(latest.current)
    if (show) setDraft(latest.current)
  }
  const replaceDraft = (next: Draft | null) => {
    latest.current = next
    saveDraft(next)
    setDraft(next)
  }

  const go = (next: Step, how: 'push' | 'replace' = 'push') => {
    history[`${how}State`](null, '', next === 'home' ? '/' : `/#${next}`)
    setStep(next)
    scrollTo(0, 0)
  }

  const asking = useRef(false)
  const tellServer = async () => {
    const reading = latest.current
    if (!reading || reading.id || asking.current) return
    asking.current = true
    setServerSilent(false)
    try {
      const noted = await noteStart(reading)
      if (latest.current?.key === reading.key) change(noted)
    } catch {
      setServerSilent(true)
    } finally {
      asking.current = false
      // They threw it away and started another one while we were waiting.
      if (latest.current && latest.current.key !== reading.key) void tellServer()
    }
  }

  useEffect(() => {
    const moved = () => setStep((location.hash.slice(1) || 'home') as Step)
    const online = () => void tellServer()
    addEventListener('popstate', moved)
    addEventListener('online', online)
    if (latest.current) void tellServer()
    return () => {
      removeEventListener('popstate', moved)
      removeEventListener('online', online)
    }
  }, [])

  const askedBy = readAskPart(step)
  const start = (document: SplitDocument, sample: boolean, more?: Pick<Draft, 'pdf' | 'code'>) => {
    replaceDraft({ ...newDraft(document, sample, more), ...(askedBy && { askedBy }) })
    void tellServer()
    go('read')
  }
  const remember = (list: SentItem[]) => {
    setSent(list)
    saveSent(list)
  }
  const deleted = (item: SentItem) => {
    remember(sent.filter((other) => other.id !== item.id))
    if (step === 'sent') go('home', 'replace')
  }

  if (step === 'read' && draft) {
    return (
      <Read
        key={draft.key}
        draft={draft}
        toRed={toRed}
        onKeep={(progress) => change(progress, false)}
        onDone={() => { go('result'); void tellServer() }}
      />
    )
  }
  if (step === 'result' && draft) {
    return (
      <Result
        key={draft.key}
        draft={latest.current ?? draft}
        serverSilent={serverSilent}
        onChange={change}
        onRetry={() => void tellServer()}
        onBack={(open) => {
          change({ cut: false, tell: false, ...(open !== undefined && { open }) })
          setToRed(open !== undefined)
          go('read')
        }}
        onSent={(item) => { remember([item, ...sent]); replaceDraft(null); go('sent', 'replace') }}
      />
    )
  }
  if (step === 'sent' && sent[0]) {
    return <Sent key={sent[0].id} item={sent[0]} onDeleted={deleted} onHome={() => go('paste')} />
  }
  if (step === 'ask') return <Ask />
  return (
    <Home
      key={step === 'check' ? 'check' : 'home'}
      askedBy={askedBy}
      checking={step === 'check'}
      draft={draft}
      sent={sent}
      toBox={step === 'paste'}
      withSample={step === 'sample' ? 'document' : step === 'sample-code' ? 'code' : null}
      onStart={start}
      onAsk={() => go('ask')}
      onCheck={() => go('check')}
      onContinue={() => { if (askedBy) change({ askedBy }); go('read') }}
      onThrowAway={() => replaceDraft(null)}
      onDeleted={deleted}
    />
  )
}

render(<App />, document.getElementById('app')!)
