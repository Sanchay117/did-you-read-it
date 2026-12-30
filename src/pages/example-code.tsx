/**
 * The example for code: one of this app's own changes, exactly as git prints it. Only the
 * time is made up, and the page says so. It needs no server, so it always opens.
 */
import { render } from 'preact'
import { readChange, type Change } from '../change.ts'
import change from '../example-code.diff?raw'
import { CODE_SECONDS } from '../example.ts'
import { DocumentView } from '../ui/DocumentView.tsx'
import '../styles.css'

const { title, sections, aside } = readChange(change) as Change

render(
  <DocumentView
    title={title}
    sections={sections}
    seconds={sections.map(({ heading }) => CODE_SECONDS[heading] ?? 0)}
    cut={0}
    tell
    code={{ aside }}
    label="An example. The code is a real change to this app. We made up the time."
  >
    {() => (
      <div class="next-step">
        <a class="button wide-button" href="/#sample-code">Try sending one</a>
        <p>Use this change or your own pull request. No account needed.</p>
      </div>
    )}
  </DocumentView>,
  document.getElementById('app')!,
)
