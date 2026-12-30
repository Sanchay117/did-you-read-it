/**
 * Opens a pull request by its link. The browser asks GitHub or GitLab itself, so what
 * comes back never passes through our server.
 *
 * That only works for a pull request that everyone may see. We have no sign-in, and
 * browsers don't let a page on the internet reach a server inside a company. For those
 * there is another way: with .diff right after the number, the same link shows the
 * change as plain text to whoever may see it, and that can be copied.
 */
import { MOST_BYTES, readChange } from './change.ts'
import { sayTrouble } from './message.ts'
import { clean } from './split.ts'

/** Where any browser may get a pull request, if everyone may see it. */
interface Source {
  site: 'GitHub' | 'GitLab'
  thing: 'pull request' | 'merge request'
  /** The address of the change, and what kind of answer we want there. */
  change: string
  accept: string
  /** The address of its title. */
  about: string
}

export interface ChangeLink {
  /** The same page as plain text, for people who can open it themselves. */
  plain: string
  /** Not there for any other address, like a company's own. */
  from?: Source
}

export interface Problem {
  trouble: string
  /** Set when copying the plain page can still work. */
  plain?: string
}

/** A link and nothing else. Nobody spends time reading that, and a page like ours isn't allowed to open what is behind it. */
export const isLink = (words: string) => /^\s*https?:\/\/\S+\s*$/i.test(words)

/** The pull request that a link goes to, or null when it goes to something else. */
export function readLink(words: string): ChangeLink | null {
  if (!isLink(words)) return null
  let url
  try {
    url = new URL(words.trim())
  } catch {
    return null
  }
  const page = /^\/(.+?)\/(?:pulls?|merge_requests)\/(\d+)(?=[/.]|$)/.exec(url.pathname)
  if (!page) return null
  const [path, project = '', number] = page
  const plain = `${url.origin}${path}.diff`
  const site = url.host.replace(/^www\./, '')
  if (site === 'github.com') {
    const about = `https://api.github.com/repos/${project}/pulls/${number}`
    return { plain, from: { site: 'GitHub', thing: 'pull request', change: about, accept: 'application/vnd.github.diff', about } }
  }
  if (site === 'gitlab.com') {
    const about = `https://gitlab.com/api/v4/projects/${encodeURIComponent(project.replace(/\/-$/, ''))}/merge_requests/${number}`
    return { plain, from: { site: 'GitLab', thing: 'merge request', change: `${about}/raw_diffs`, accept: '*/*', about } }
  }
  return { plain }
}

/** How long the title may still take once the change itself is here. */
const TITLE_WAIT = 1500

/** Always the newest version, because they may have pushed something a moment ago. */
const ask = (url: string, accept: string) =>
  fetch(url, { headers: { Accept: accept }, cache: 'no-cache', signal: AbortSignal.timeout(20_000) })

/** Gets the change and its title. Only a change that we can take comes back, so nothing else ends up in the box. */
export async function loadChange({ site, thing, change, accept, about }: Source, plain: string): Promise<{ text: string; title: string } | Problem> {
  const title = ask(about, 'application/json')
    .then(async (answer) => (answer.ok ? clean(String((await answer.json()).title)).slice(0, 120) : ''))
    .catch(() => '')
  const { status, text } = await ask(change, accept)
    .then(async (answer) => ({ status: answer.status, text: answer.ok ? await answer.text() : '' }))
    .catch(() => ({ status: 0, text: '' }))

  if (status === 401 || status === 404) return { trouble: `We can’t see this ${thing}. It’s private, or the link is wrong.`, plain }
  if (status === 403 || status === 429) return { trouble: `${site} won’t open any more links for us right now.`, plain }
  if (status === 406) return { trouble: `This ${thing} is too big. We take up to ${MOST_BYTES / 1000} KB, about 14,000 lines. Send it in parts, for example with \`git diff main -- src\`.` }
  if (status !== 200) return { trouble: `We couldn’t reach ${site}.`, plain }
  if (!text.trim()) return { trouble: `There is nothing in this ${thing} yet.` }
  const read = readChange(text)
  if (!read) return { trouble: `We can’t read what ${site} sent us.`, plain }
  if ('trouble' in read) return { trouble: sayTrouble(read) }
  const late = new Promise<string>((done) => setTimeout(done, TITLE_WAIT, ''))
  return { text, title: await Promise.race([title, late]) }
}
