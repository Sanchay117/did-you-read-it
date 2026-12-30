/** The 38-second example. It needs no server, so it always opens. */
import { render } from 'preact'
import { EXAMPLE_SECTIONS, MISSED } from '../example.ts'
import { cutAt, findLeftIn } from '../left-in.ts'
import sample from '../sample.md?raw'
import { splitDocument } from '../split.ts'
import { DocumentView } from '../ui/DocumentView.tsx'
import { Quote } from '../ui/LeftIn.tsx'
import { Marks } from '../ui/parts.tsx'
import '../styles.css'

const plan = splitDocument(sample)

render(
  // A real reader doesn't get these red lines. Here they show what this sender missed.
  <Marks.Provider value={cutAt(findLeftIn(plan))}>
    <DocumentView
      title={plan.title}
      sections={plan.sections}
      seconds={EXAMPLE_SECTIONS.map(({ seconds }) => seconds)}
      cut={0}
      label="An example. We made up the document and the times."
    >
      {(goTo) => (
        <div class="next-step">
          <div class="leftovers">
            <p>What they missed in this example:</p>
            <ul>
              {MISSED.map(({ section, parts }) => (
                <li><button type="button" class="place" onClick={() => goTo(section)}>“<Quote parts={parts} />”</button></li>
              ))}
            </ul>
            <p class="help">We show you the red ones before you send, and only you. “30&nbsp;February” you only find by reading.</p>
          </div>
          <a class="button wide-button" href="/#sample">Try sending one</a>
          <p>Use this document or your own. No account needed.</p>
          <p>Do you get documents like this one? <a href="/#check">Check one that you got</a></p>
        </div>
      )}
    </DocumentView>
  </Marks.Provider>,
  document.getElementById('app')!,
)
