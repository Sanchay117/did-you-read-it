/** For the person who gets the documents: a link that asks someone to read theirs here first. */
import { useRef, useState } from 'preact/hooks'
import { askPart, cleanName, sayAsked } from '../ask.ts'
import { Copy } from './Sent.tsx'
import { Top, useArrive } from './parts.tsx'

export function Ask() {
  const heading = useArrive('Ask someone to read it first')
  const field = useRef<HTMLInputElement>(null)
  const [typed, setTyped] = useState('')
  const name = cleanName(typed)
  const link = `${location.origin}/#${askPart(name)}`
  return (
    <>
      <Top />
      <main class="page narrow">
        <article class="sheet">
          <h1 class="ready" ref={heading} tabIndex={-1}>Ask someone to read it first.</h1>
          <p>
            Is someone about to send you a long document? Ask them to read it here first. They send you back a
            link, and it shows how long they spent, and which sections they never opened.
          </p>
          <label class="field">
            Your name, so they know who is asking
            <input type="text" autocomplete="given-name" value={typed} onInput={(event) => setTyped(event.currentTarget.value)} />
            {!name && <span class="help">Then you get a link to send them.</span>}
          </label>
          {name && (
            <>
              <div class="link-row">
                <input
                  ref={field} class="link" type="text" readOnly value={link} aria-label="Your link"
                  onFocus={(event) => event.currentTarget.select()}
                />
                <Copy main text={link} label="Copy link" field={field} />
                {'share' in navigator && (
                  <button type="button" class="quiet" onClick={() => void navigator.share({ url: link }).catch(() => {})}>Share</button>
                )}
              </div>
              <h2>What they will see</h2>
              <div class="slip"><p class="big">{sayAsked(name)}</p></div>
              <p><a href={link} target="_blank" rel="noreferrer">Open it</a></p>
            </>
          )}
          <ul class="facts">
            <li>The same link works for everyone you want to ask.</li>
            <li>Your name is only in the link. We never see it, and we can’t tell you if someone opened it.</li>
            <li>They see their own result before you do, and they can leave the time out.</li>
          </ul>
        </article>
      </main>
    </>
  )
}
