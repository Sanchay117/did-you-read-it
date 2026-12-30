/** Step 4: the link. Also the list of links sent from this browser. */
import type { RefObject } from 'preact'
import { useRef, useState } from 'preact/hooks'
import { deleteDocument } from '../api.ts'
import { linkFor, type SentItem } from '../draft.ts'
import { stopAfter } from '../message.ts'
import { Top, useArrive } from './parts.tsx'

interface CopyProps {
  text: string
  label: string
  main?: boolean
  /** A field with the same text, for browsers that only copy what is selected. */
  field?: RefObject<HTMLInputElement | HTMLTextAreaElement | null>
}

export function Copy({ text, label, main = false, field }: CopyProps) {
  const [told, setTold] = useState<'' | 'Copied' | 'Couldn’t copy'>('')
  const copy = async () => {
    const copied = await navigator.clipboard.writeText(text).then(() => true, () => {
      field?.current?.select()
      return !!field?.current && document.execCommand('copy')
    })
    setTold(copied ? 'Copied' : 'Couldn’t copy')
    setTimeout(() => setTold(''), 2500)
  }
  return (
    <>
      <button type="button" class={main ? 'button' : 'quiet'} onClick={copy}>{told || label}</button>
      <span class="unseen" role="status">{told}</span>
    </>
  )
}

function DeleteLink({ item, onDeleted }: { item: SentItem; onDeleted(item: SentItem): void }) {
  const [step, setStep] = useState<'idle' | 'asking' | 'busy' | 'failed'>('idle')
  const remove = async () => {
    setStep('busy')
    try {
      await deleteDocument(item.id, item.secret)
      onDeleted(item)
    } catch {
      setStep('failed')
    }
  }
  if (step === 'idle') return <button type="button" class="quiet" onClick={() => setStep('asking')}>Delete it</button>
  return (
    <span class="sure" role="group" aria-label={`Delete ${item.title}`}>
      <span role="status">
        {step === 'failed' ? 'We couldn’t reach our server. It is not deleted.' : 'The link will stop working for everyone. This can’t be undone.'}
      </span>
      <button type="button" class="quiet" aria-disabled={step === 'busy'} onClick={() => step !== 'busy' && remove()}>
        {step === 'busy' ? 'Deleting…' : step === 'failed' ? 'Try deleting again' : 'Delete for everyone'}
      </button>
      <button type="button" class="quiet" onClick={() => setStep('idle')}>Keep it</button>
    </span>
  )
}

export function Sent({ item, onDeleted, onHome }: { item: SentItem; onDeleted(item: SentItem): void; onHome(): void }) {
  const heading = useArrive(`Your link: ${item.title}`)
  const field = useRef<HTMLInputElement>(null)
  const link = linkFor(item)
  const { code, askedBy } = item
  return (
    <>
      <Top />
      <main class="page narrow">
        <article class="sheet">
          <h1 class="ready" ref={heading} tabIndex={-1}>Your link is ready.</h1>
          <p>
            {askedBy
              ? <><strong>{askedBy}</strong> asked you to read <strong>{item.title}</strong> first. Send them this link.</>
              : <>Send it to whoever has to {code ? 'review' : 'read'} <strong>{item.title}</strong>{stopAfter(item.title)}</>}
            {code?.paste && ' The link and your note together are ready to paste into a pull request.'}
          </p>
          <div class="link-row">
            <input
              ref={field} class="link" type="text" readOnly value={link} aria-label="Your link"
              onFocus={(event) => event.currentTarget.select()}
            />
            {code?.paste && <Copy main text={code.paste + link} label="Copy the link and the note" />}
            <Copy main={!code?.paste} text={link} label="Copy link" field={field} />
            {'share' in navigator && (
              <button type="button" class="quiet" onClick={() => void navigator.share({ title: item.title, url: link }).catch(() => {})}>Share</button>
            )}
          </div>
          <p><a href={link} target="_blank" rel="noreferrer">See what they will see</a></p>
          <h2>What happens now</h2>
          <ul class="facts">
            <li>Nobody can change the result any more, and that includes you.</li>
            <li>Your {code ? 'code' : 'text'} was locked in this browser before we saved it. The key is only in the link: whoever has the link can read it, and we can’t.</li>
            <li>You can delete it here, from this browser. <DeleteLink item={item} onDeleted={onDeleted} /></li>
          </ul>
          <button type="button" class="quiet" onClick={onHome}>{code ? 'Send another one' : 'Send another document'}</button>
        </article>
      </main>
    </>
  )
}

const clock = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export function SentList({ items, onDeleted }: { items: SentItem[]; onDeleted(item: SentItem): void }) {
  return (
    <section class="sheet sent-list" aria-labelledby="sent-title">
      <h2 id="sent-title">Sent from this browser</h2>
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <p><a href={linkFor(item)} target="_blank" rel="noreferrer">{item.title}</a> <span class="help">{clock.format(new Date(item.sentAt))}</span></p>
            <p class="actions"><Copy text={linkFor(item)} label="Copy link" /><DeleteLink item={item} onDeleted={onDeleted} /></p>
          </li>
        ))}
      </ul>
    </section>
  )
}
