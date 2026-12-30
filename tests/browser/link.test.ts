/** The link of a pull request instead of the change itself. The tests play GitHub and GitLab, so nobody asks the real ones. */
import AxeBuilder from '@axe-core/playwright'
import { expect, type Page, type Route } from '@playwright/test'
import { expectNoSidewaysScroll, getLink, PLAN, paste, section, seeResult, test } from './help.ts'
import { CHANGE } from './real-change.ts'

const HUB = 'https://github.com/a-team/shop/pull/7'
const LAB = 'https://gitlab.com/a-team/tools/shop/-/merge_requests/12/diffs'
const COMPANY = 'http://gitlab.company.example/a-team/shop/-/merge_requests/45'

const box = (page: Page) => page.getByRole('textbox', { name: 'Paste your document' })
const summary = (page: Page) => page.locator('#paste-summary')

interface Played {
  status?: number
  /** Answers only when this is over. */
  after?: Promise<unknown>
}

/** Plays both sites, and tells which addresses were asked, also at any other site than ours. */
async function play(page: Page, { status = 200, after }: Played = {}): Promise<string[]> {
  const asked: string[] = []
  page.on('request', (request) => { if (new URL(request.url()).origin !== new URL(page.url()).origin) asked.push(request.url()) })
  const answer = async (route: Route) => {
    const headers = { 'access-control-allow-origin': '*' }
    if (route.request().headers().accept === 'application/json') return route.fulfill({ headers, json: { title: 'Say why it was late.' } })
    await after
    await route.fulfill({ status, headers, contentType: 'text/plain; charset=utf-8', body: status === 200 ? CHANGE : '{}' })
  }
  await page.route('https://api.github.com/**', answer)
  await page.route('https://gitlab.com/**', answer)
  return asked
}

test('the first screen says that pull requests work, and leads straight to the box', async ({ page }) => {
  await page.goto('/')
  const way = page.getByRole('link', { name: 'Paste its link' })
  const title = page.getByRole('heading', { name: 'Paste your document or pull request link' })
  await expect(way).toBeInViewport({ ratio: 1 })
  // Twice, because people scroll back up.
  for (let i = 0; i < 2; i++) {
    await way.click()
    await expect(box(page)).toBeFocused()
    await expect(title).toBeInViewport({ ratio: 1 })
    await expect(page.getByText('GitHub and GitLab links work.')).toBeInViewport({ ratio: 1 })
    await box(page).blur()
    await page.evaluate(() => scrollTo(0, 0))
  }
})

test('the page that checks a document opens no pull request', async ({ page }) => {
  await page.goto('/#check')
  const asked = await play(page)
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.evaluate((words) => navigator.clipboard.writeText(words), HUB)
  await page.getByRole('textbox', { name: 'Paste the document you got' }).focus()
  await page.keyboard.press('ControlOrMeta+V')
  await expect(summary(page)).toHaveText('This is a link to a pull request on GitHub. Here we only check documents.')
  expect(asked).toEqual([])
})

test('paste the link, go through the change, send it, and the reviewer sees its real name', async ({ page }) => {
  await page.goto('/')
  const asked = await play(page)
  await paste(page, HUB)
  await expect(summary(page)).toContainText('Say why it was late: 13 lines in 4 files. 4 more files aren’t counted')
  await expect(box(page)).toHaveValue(CHANGE.replaceAll('\r\n', '\n'))
  await expect(page.getByRole('button', { name: 'Start reading' })).toBeFocused()
  await expect(page.getByRole('button', { name: 'Start reading' })).toBeInViewport({ ratio: 1 })
  await expect(page.getByText('Is a new file missing?')).toHaveCount(0)
  expect(asked).toEqual(Array(2).fill('https://api.github.com/repos/a-team/shop/pulls/7'))

  await page.getByRole('button', { name: 'Start reading' }).click()
  await section(page, 'windows.txt').click()
  await page.waitForTimeout(1100)
  // Nothing about the code was changed on the way, not even how its lines end.
  const kept = await page.evaluate(() => (JSON.parse(localStorage.getItem('dyri.draft')!) as { sections: { text: string }[] }).sections.map(({ text }) => text))
  for (const text of kept) expect(CHANGE).toContain(text)
  expect(kept.join()).toContain('line five\r\n')
  await seeResult(page)
  await page.getByRole('button', { name: /^Next/ }).click()
  await page.goto(await getLink(page))
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Say why it was late.')
  await expect(page.locator('.slip')).toContainText('13 lines changed in 4 files.')
})

test('GitLab goes the same way', async ({ page }) => {
  await page.goto('/')
  const asked = await play(page)
  await paste(page, LAB)
  await expect(summary(page)).toContainText('Say why it was late: 13 lines in 4 files.')
  const about = 'https://gitlab.com/api/v4/projects/a-team%2Ftools%2Fshop/merge_requests/12'
  expect(asked.sort()).toEqual([about, `${about}/raw_diffs`])
})

test('a link inside a company: we ask nobody, and copying the plain page takes two steps', async ({ page, context }) => {
  await context.route(`${COMPANY}.diff`, (route) => route.fulfill({ contentType: 'text/plain; charset=utf-8', body: CHANGE }))
  await page.goto('/')
  const asked = await play(page)
  await paste(page, `${COMPANY}/diffs`)
  await expect(summary(page)).toHaveText('We can only open links to github.com and gitlab.com. Open it as plain text, copy the whole page, and paste it here.')
  expect(asked).toEqual([])
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])

  const opened = page.waitForEvent('popup')
  await page.getByRole('link', { name: 'Open it as plain text' }).click()
  const plain = await opened
  await plain.waitForLoadState()
  expect(plain.url()).toBe(`${COMPANY}.diff`)
  await plain.keyboard.press('ControlOrMeta+A')
  await plain.keyboard.press('ControlOrMeta+C')
  await plain.close()

  // Back here the box is waiting for it. What they paste takes the place of the link.
  await page.bringToFront()
  await expect(box(page)).toBeFocused()
  await page.keyboard.press('ControlOrMeta+V')
  await expect(summary(page)).toContainText('This is a code change: 13 lines in 4 files.')
  await expect(box(page)).not.toHaveValue(/gitlab\.company/)
})

test('a private one: we say so, and show the other way', async ({ page }) => {
  await page.goto('/')
  await play(page, { status: 404 })
  await paste(page, HUB)
  await expect(summary(page)).toHaveText('We can’t see this pull request. It’s private, or the link is wrong. Open it as plain text, copy the whole page, and paste it here.')
  await expect(page.getByRole('link', { name: 'Open it as plain text' })).toHaveAttribute('href', `${HUB}.diff`)
  await expect(page.getByRole('button', { name: 'Start reading' })).toHaveAttribute('aria-disabled', 'true')
  await expect(box(page)).toHaveValue(HUB)
  await expectNoSidewaysScroll(page)
})

test('you can clear the box while we wait, and then nothing comes in later', async ({ page }) => {
  let go = () => {}
  await page.goto('/')
  await play(page, { after: new Promise<void>((done) => { go = done }) })
  await paste(page, HUB)
  await expect(summary(page)).toHaveText('Getting it from GitHub…')
  await page.getByRole('button', { name: 'Clear' }).click()
  await expect(box(page)).toHaveValue('')
  const answered = page.waitForResponse((answer) => answer.headers()['content-type']?.startsWith('text/plain') ?? false)
  go()
  await answered
  await page.waitForTimeout(200)
  await expect(box(page)).toHaveValue('')
  await expect(summary(page)).toHaveText('')
})

test('someone who types a link opens it with the button, and a link inside a text is only text', async ({ page }) => {
  await page.goto('/')
  const asked = await play(page)
  await box(page).pressSequentially(HUB)
  await expect(summary(page)).toHaveText('This is a link to a pull request on GitHub.')
  expect(asked).toEqual([])
  await page.getByRole('button', { name: 'Open it' }).click()
  await expect(summary(page)).toContainText('Say why it was late: 13 lines in 4 files.')

  asked.length = 0
  await box(page).fill(PLAN)
  await box(page).press('End')
  await page.evaluate((words) => navigator.clipboard.writeText(words), HUB)
  await page.keyboard.press('ControlOrMeta+V')
  await expect(box(page)).toHaveValue(new RegExp(`${HUB}$`))
  await expect(summary(page)).toContainText('3 sections')
  expect(asked).toEqual([])
})

test('a change that was saved as a file works too', async ({ page }) => {
  await page.goto('/')
  await box(page).fill(COMPANY)
  const dataTransfer = await page.evaluateHandle((words) => {
    const transfer = new DataTransfer()
    transfer.items.add(new File([words], '45.diff'))
    return transfer
  }, CHANGE)
  await page.dispatchEvent('h1', 'drop', { dataTransfer })
  await expect(summary(page)).toContainText('This is a code change: 13 lines in 4 files.')
  await page.getByRole('button', { name: 'Start reading' }).click()
  await expect(page.getByRole('timer')).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('dyri.draft'))).toContain('line five\\r\\n')
})
