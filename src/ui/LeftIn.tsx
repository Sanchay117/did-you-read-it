/**
 * "Left in by mistake?" as a list, and below the name of a section.
 *
 * Only the sender sees this, and whoever checks a document they got. It is never
 * on the page that the sender's link opens.
 */
import { useState } from 'preact/hooks'
import type { LeftIn } from '../left-in.ts'
import { sayPlace } from '../message.ts'
import type { Section } from '../split.ts'

export const Quote = ({ parts }: Pick<LeftIn, 'parts'>) => <>{parts.map((part, i) => (i % 2 ? <mark class="wavy">{part}</mark> : part))}</>

/** A chatbot can leave a dozen blanks. All of them at once would push everything else off the screen. */
const AT_FIRST = 4

interface LeftInListProps {
  lines: LeftIn[]
  sections: Section[]
  /** Goes to that place in the text. */
  onGo(line: LeftIn): void
}

export function LeftInList({ lines, sections, onGo }: LeftInListProps) {
  const [all, setAll] = useState(false)
  // "Show 1 more" would take as much room as the line itself.
  const more = all || lines.length <= AT_FIRST + 1 ? 0 : lines.length - AT_FIRST
  return (
    <>
      <ul class="left-in">
        {lines.slice(0, more ? AT_FIRST : undefined).map((line) => (
          <li>
            <button type="button" class="place" onClick={() => onGo(line)}><Quote parts={line.parts} /></button>
            <span class="help">{sayPlace(line, sections)}</span>
          </li>
        ))}
      </ul>
      {more > 0 && <button type="button" class="quiet" onClick={() => setAll(true)}>Show {more} more</button>}
    </>
  )
}

/** More than this below one name, and you can't see any more which sections there are. */
const HERE = 2

/** Below the name of the section it is in. The red says what it is, and a screen reader says it in words. */
export function LeftInHere({ lines, onGo }: { lines: LeftIn[]; onGo(): void }) {
  if (!lines.length) return null
  const more = lines.length > HERE + 1 ? lines.length - HERE : 0
  return (
    <div class="left-here">
      {lines.slice(0, more ? HERE : undefined).map(({ parts }) => (
        <button type="button" class="place" onClick={onGo}><span class="unseen">Left in by mistake? </span><Quote parts={parts} /></button>
      ))}
      {more > 0 && <span class="help">and {more} more here</span>}
    </div>
  )
}
