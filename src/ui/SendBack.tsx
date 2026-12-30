/** "Send it back": a polite reply to whoever sent the document, ready to paste in a chat or an email. */
import { useEffect, useRef, useState } from 'preact/hooks'
import { askPart, cleanName, sayAsked } from '../ask.ts'
import type { LeftIn } from '../left-in.ts'
import { replyFor } from '../message.ts'
import type { Section } from '../split.ts'
import { Copy } from './Sent.tsx'

interface SendBackProps {
  words: number
  left: LeftIn[]
  sections: Section[]
}

const linkFrom = (name: string) => `${location.origin}/${name && `#${askPart(name)}`}`

export function SendBack({ words, left, sections }: SendBackProps) {
  const field = useRef<HTMLTextAreaElement>(null)
  const [typed, setTyped] = useState('')
  /** The reply after they changed something in it themselves. */
  const [own, setOwn] = useState<string | null>(null)
  const name = cleanName(typed)
  const link = linkFrom(name)
  const reply = own ?? replyFor(words, left, sections, link)
  // Another document needs another reply.
  useEffect(() => setOwn(null), [words, left])

  const rename = (next: string) => {
    setTyped(next)
    setOwn(own && own.replace(link, linkFrom(cleanName(next))))
  }

  return (
    <>
      {/* A reply can be longer than the screen, so the button comes first. */}
      <div class="link-row">
        <Copy main text={reply} label="Copy the reply" field={field} />
        {'share' in navigator && (
          <button type="button" class="quiet" onClick={() => void navigator.share({ text: reply }).catch(() => {})}>Share</button>
        )}
      </div>
      <textarea ref={field} aria-label="Your reply" value={reply} onInput={(event) => setOwn(event.currentTarget.value)} />
      {reply.includes(link) && (
        <label class="field">
          Your name, if you want it in the link
          <input type="text" autocomplete="given-name" value={typed} onInput={(event) => rename(event.currentTarget.value)} />
          {name && <span class="help">They will see “{sayAsked(name)}”</span>}
        </label>
      )}
    </>
  )
}
