/** The 38-second example. It needs no server, so it always opens. */
import { render } from 'preact'
import { EXAMPLE_SECTIONS, STILL_IN_THERE } from '../example.ts'
import sample from '../sample.md?raw'
import { splitDocument } from '../split.ts'
import { DocumentView } from '../ui/DocumentView.tsx'
import '../styles.css'

const { title, sections } = splitDocument(sample)

render(
  <DocumentView
    title={title}
    sections={sections}
    seconds={EXAMPLE_SECTIONS.map(({ seconds }) => seconds)}
    cut={0}
    label="An example. We made up the document and the times."
  >
    <div class="next-step">
      <div class="leftovers">
        <p>What they missed in this example:</p>
        <ul>{STILL_IN_THERE.map((line) => <li>“{line}”</li>)}</ul>
      </div>
      <a class="button wide-button" href="/#sample">Try sending one</a>
      <p>Use this document or your own. No account needed.</p>
      <p>Do you get documents like this one? <a href="/#ask">Ask someone to read it first</a></p>
    </div>
  </DocumentView>,
  document.getElementById('app')!,
)
