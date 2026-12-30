/** Links to pull requests: which ones we know, and what we say about every answer a site can give. */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { isLink, loadChange, readLink } from '../src/link.ts'
import { newFile, ONE_LINE, ONLY_A_LOCK_FILE } from './browser/real-change.ts'

const HUB = 'https://github.com/preactjs/preact/pull/5448'
const LAB = 'https://gitlab.com/gitlab-org/quality/tools/-/merge_requests/12'

describe('which links we know', () => {
  test.each([
    HUB, `${HUB}/`, `${HUB}/files`, `${HUB}/changes`, `${HUB}/commits/0a1b2c3`, `${HUB}.diff`, `${HUB}.patch`, `${HUB}?w=1`, `${HUB}#issuecomment-1`,
    `  ${HUB}\n`, HUB.replace('https', 'http'), HUB.replace('github', 'www.github'), HUB.replace('github.com', 'GitHub.com'),
  ])('GitHub: %s', (link) => {
    const read = readLink(link)
    expect(read?.plain).toMatch(/^https?:\/\/(www\.)?github\.com\/preactjs\/preact\/pull\/5448\.diff$/)
    expect(read?.from).toMatchObject({ site: 'GitHub', change: 'https://api.github.com/repos/preactjs/preact/pulls/5448', accept: 'application/vnd.github.diff' })
  })

  test.each([LAB, `${LAB}/diffs?tab=x`, `${LAB}.diff`, LAB.replace('/-', '')])('GitLab: %s', (link) => {
    const read = readLink(link)
    expect(read?.plain).toMatch(/merge_requests\/12\.diff$/)
    expect(read?.from).toMatchObject({
      site: 'GitLab', about: 'https://gitlab.com/api/v4/projects/gitlab-org%2Fquality%2Ftools/merge_requests/12',
      change: 'https://gitlab.com/api/v4/projects/gitlab-org%2Fquality%2Ftools/merge_requests/12/raw_diffs',
    })
  })

  // We never ask these ourselves, whatever they look like.
  test.each([
    ['http://gitlab.company.example:8080/team/shop/-/merge_requests/45/diffs', 'http://gitlab.company.example:8080/team/shop/-/merge_requests/45.diff'],
    ['https://git.company.example/team/shop/pull/7#top', 'https://git.company.example/team/shop/pull/7.diff'],
    ['https://code.example.org/team/shop/pulls/9', 'https://code.example.org/team/shop/pulls/9.diff'],
    ['https://github.com.example.org/a/b/pull/1', 'https://github.com.example.org/a/b/pull/1.diff'],
    ['https://example.org/github.com/a/b/pull/1', 'https://example.org/github.com/a/b/pull/1.diff'],
  ])('only the sender can open %s', (link, plain) => {
    expect(readLink(link)).toEqual({ plain })
  })

  test.each([
    'https://github.com/preactjs/preact', 'https://github.com/preactjs/preact/pulls', 'https://github.com/preactjs/preact/issues/5448',
    'https://docs.example.com/document/d/1a2b/edit', 'https://github.com/a/b/pull/12abc', 'https://', 'http://[',
  ])('not a pull request: %s', (link) => {
    expect(readLink(link)).toBeNull()
  })

  test('a link inside other words is just text', () => {
    for (const words of [`Please look at ${HUB}`, `${HUB}\n${LAB}`, '', 'pull/12', `javascript:alert(1)//${HUB}`]) {
      expect(isLink(words)).toBe(false)
      expect(readLink(words)).toBeNull()
    }
  })
})

describe('what comes back', () => {
  afterEach(() => vi.unstubAllGlobals())

  /** Stands in for GitHub: one answer for the change, one for the title. */
  const answer = (change: Response | Error, about: Response | Error | Promise<Response> = Response.json({ title: 'Say why it was late' })) => {
    const asked: { url: string; accept: string }[] = []
    vi.stubGlobal('fetch', async (url: string, { headers }: { headers: { Accept: string } }) => {
      asked.push({ url, accept: headers.Accept })
      const it = headers.Accept === 'application/json' ? about : change
      if (it instanceof Error) throw it
      return it
    })
    return asked
  }
  const { from, plain } = readLink(HUB)!
  const load = () => loadChange(from!, plain)

  test('the change exactly as it was sent, and the title that people gave it', async () => {
    const windows = ONE_LINE.replaceAll('two', 'two\r')
    const asked = answer(new Response(windows))
    expect(await load()).toEqual({ text: windows, title: 'Say why it was late' })
    expect(asked).toHaveLength(2)
    expect(new Set(asked.map(({ url }) => url))).toEqual(new Set(['https://api.github.com/repos/preactjs/preact/pulls/5448']))
  })

  test('without a title it still opens', async () => {
    for (const about of [new Response('', { status: 403 }), new Response('not what we asked for'), new TypeError('offline')]) {
      answer(new Response(ONE_LINE), about)
      expect(await load()).toEqual({ text: ONE_LINE, title: expect.any(String) })
    }
  })

  test('a title that takes too long does not hold up the change', async () => {
    vi.useFakeTimers()
    answer(new Response(ONE_LINE), new Promise<Response>(() => {}))
    const loading = load()
    await vi.advanceTimersByTimeAsync(2000)
    vi.useRealTimers()
    expect(await loading).toEqual({ text: ONE_LINE, title: '' })
  })

  test('a title can be anything, and only its words are kept', async () => {
    answer(new Response(ONE_LINE), Response.json({ title: `  \u202eevil\u202c  ${'long '.repeat(100)}` }))
    const { title } = (await load()) as { title: string }
    expect(title).toHaveLength(120)
    expect(title.startsWith('evil')).toBe(true)
  })

  test.each([
    [404, 'We can’t see this pull request. It’s private, or the link is wrong.'],
    [403, 'GitHub won’t open any more links for us right now.'],
    [429, 'GitHub won’t open any more links for us right now.'],
    [500, 'We couldn’t reach GitHub.'],
  ])('after %i we say why, and they can still copy the plain page', async (status, trouble) => {
    answer(new Response('', { status }))
    expect(await load()).toEqual({ trouble, plain: `${HUB}.diff` })
  })

  test('no connection', async () => {
    answer(new TypeError('Failed to fetch'), new TypeError('Failed to fetch'))
    expect(await load()).toEqual({ trouble: 'We couldn’t reach GitHub.', plain: `${HUB}.diff` })
  })

  test.each([
    ['GitHub finds it too big', new Response('', { status: 406 }), /^This pull request is too big\. We take up to 500 KB/],
    ['we find it too big', new Response(newFile('big.ts', 9000)), /^That is \d+ KB of code\. We take up to 500 KB/],
    ['only a lock file', new Response(ONLY_A_LOCK_FILE), /^There is nothing here to go through, only 1\slock file\.$/],
    ['nothing in it', new Response('\n'), /^There is nothing in this pull request yet\.$/],
  ])('%s: copying it by hand would not help, so we don’t say that', async (_, change, trouble) => {
    answer(change)
    expect(await load()).toEqual({ trouble: expect.stringMatching(trouble) })
  })

  test('a page that is not a change', async () => {
    answer(new Response('<html>Please sign in</html>'))
    expect(await load()).toEqual({ trouble: 'We can’t read what GitHub sent us.', plain: `${HUB}.diff` })
  })
})
