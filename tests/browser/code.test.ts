/** A code change, from paste to delete. The changes come from real git and go through the real clipboard. */
import { expect, type Page } from '@playwright/test'
import { linkPart } from '../../src/seal.ts'
import { OLD_LINK } from '../old-link.ts'
import { expectNoSidewaysScroll, getLink, PLAN, paste, section, seeResult, startOnChange, startReading, test } from './help.ts'
import { CHANGE, FILES, newFile, ONE_LINE, ONLY_A_LOCK_FILE } from './real-change.ts'

const summary = (page: Page) => page.locator('#paste-summary')
const slip = (page: Page) => page.locator('.slip')
const linesOf = (page: Page, kind: string) => page.locator(`.code .${kind} > div`).allTextContents()

test('paste, go through it, tell them what you didn’t open, send, open, delete', async ({ page, context }) => {
  await paste(page, CHANGE)
  await expect(summary(page)).toContainText(
    'This is a code change: 13 lines in 4 files. 4 more files aren’t counted: 1 lock file, 1 image, 1 deleted file and 1 file that was only renamed.',
  )
  await page.getByRole('button', { name: 'Start reading' }).click()
  await expect(section(page, FILES[0]!)).toHaveAttribute('aria-expanded', 'true')
  await page.waitForTimeout(1200)
  await page.getByRole('button', { name: `Next: ${FILES[1]}` }).click()
  await expect(section(page, FILES[1]!)).toBeFocused()
  await page.waitForTimeout(1200)
  await seeResult(page)

  // Your own result first, and nothing about how long it should have taken.
  await expect(slip(page)).toContainText('13 lines changed in 4 files.')
  await expect(slip(page)).toContainText('2 of 4 files were never opened.')
  await expect(slip(page)).toContainText('4 more files aren’t counted.')
  await expect(page.locator('.sections')).toContainText(/\d\sseconds? for 5\slines/)
  await expect(page.locator('.next-step .button')).toHaveText(['Tell them what I didn’t open'])
  await page.getByRole('button', { name: 'Tell them what I didn’t open' }).click()
  await expect(page.getByText('I never opened payments.ts and windows.txt. Please look closely at these.')).toBeVisible()
  await page.getByLabel('Add one line in your own words').fill('I read this in my editor.')
  const link = await getLink(page)

  // One button for the link and the note, ready for a pull request.
  await page.getByRole('button', { name: 'Copy the link and the note' }).click()
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    `I never opened \`payments.ts\` and \`windows.txt\`. Please look closely at these.\n\nI read this in my editor.\n\nHow long I had each file open: ${link}`,
  )
  await page.getByRole('button', { name: 'Copy link' }).click()
  await expect(page.getByRole('button', { name: 'Copied' })).toHaveCount(2)
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link)

  // Whoever has to review it, in another browser.
  const other = await context.browser()!.newContext()
  const reader = await other.newPage()
  await reader.goto(link)
  await expect(reader.getByRole('heading', { level: 1 })).toHaveText('access level.ts and 3 more files')
  await expect(slip(reader)).toContainText(/They spent \d+\sseconds? on\sthis\.\s?13\slines changed in 4\sfiles\.\s?2\sof 4\sfiles were never opened\./)
  const note = reader.locator('.files-note')
  await expect(note).toContainText('I never opened payments.ts and windows.txt. Please look closely at these.')
  await expect(note).toContainText('From the sender. It matches what we measured.')
  await expect(reader.locator('.note')).toContainText('I read this in my editor.')
  await expect(reader.locator('.note')).toContainText('Added by the sender. We didn’t measure this.')

  // Each name in the note goes to its file.
  await note.getByRole('button', { name: 'payments.ts' }).click()
  await expect(section(reader, 'src/shop/payments.ts')).toHaveAttribute('aria-expanded', 'true')
  await expect(section(reader, 'src/shop/payments.ts')).toBeFocused()
  await expect(section(reader, 'src/shop/payments.ts')).toBeInViewport()
  expect(await linesOf(reader, 'added')).toEqual(['\t\tlog("café, ₹%s", amount)   ', '\treturn 0'])
  await expect(reader.locator('body')).not.toContainText(/minutes to read|will take|long enough/)
  await expectNoSidewaysScroll(reader)

  // The files that aren't counted are there by name, with the reason.
  await reader.getByText('4 more files aren’t counted:').click()
  const aside = reader.locator('.not-counted')
  await expect(aside).toContainText(/after\.ts ?Only renamed from before\.ts/)
  await expect(aside).toContainText(/old\.ts ?Deleted, \+0 −40/)
  await expect(aside).toContainText('The whole change is 8 files: 11 lines added and 44 removed.')

  // What we can't check is one press away.
  const checks = reader.getByText('The time for each file comes from their own browser, and our server can’t check it.')
  await expect(checks).toBeHidden()
  await reader.getByText('How we measure, and what we can’t check').click()
  await expect(checks).toBeVisible()

  await page.getByRole('button', { name: 'Delete it' }).click()
  await page.getByRole('button', { name: 'Delete for everyone' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Send a document')
  await reader.reload()
  await expect(reader.getByRole('heading', { name: 'There is nothing behind this link.' })).toBeVisible()
  await other.close()
})

test('nothing about the code is changed, and what is hidden in it is shown', async ({ page }) => {
  await startOnChange(page, CHANGE)
  const { sections } = await page.evaluate(() => JSON.parse(localStorage.getItem('dyri.draft')!))
  expect(sections.map(({ heading }: { heading: string }) => heading)).toEqual(FILES)
  for (const { text } of sections) expect(CHANGE).toContain(text)
  expect(sections[3].text).toContain('+line five\r\n')

  const file = page.locator('.open')
  await expect(file.locator('mark')).toHaveText(['U+202E', 'U+2066', 'U+2069', 'U+2066', 'U+00A0', 'U+200B'])
  await expect(file).toContainText('There are 6 hidden characters in here.')
  await expect(file).toContainText('grant(`<img src=x onerror="window.hacked=1">`)')
  await expect(page.locator('article img')).toHaveCount(0)
  expect(await page.evaluate(() => 'hacked' in window)).toBe(false)

  await section(page, 'windows.txt').click()
  await expect(file).toContainText('Its lines end the way Windows does it.')
  await expect(file.locator('mark')).toHaveCount(0)
})

test('copying code from the page gives the code and nothing else', async ({ page }) => {
  await startOnChange(page, CHANGE)
  await section(page, 'src/shop/payments.ts').click()
  await page.evaluate(() => {
    const range = document.createRange()
    range.setStartBefore(document.querySelector('.code .same > div')!)
    range.setEndAfter([...document.querySelectorAll('.code .same > div')].at(-1)!)
    getSelection()!.removeAllRanges()
    getSelection()!.addRange(range)
  })
  await page.keyboard.press('ControlOrMeta+C')
  expect((await page.evaluate(() => navigator.clipboard.readText())).trimEnd()).toBe(
    'export function pay(amount: number) {\n\tif (amount > 0) {\n\t\tlog("café, ₹%s", amount)   \n\t\treturn charge(amount)\n\t}\n\treturn 0\n}',
  )
})

test('documents stay the main story, and code is one small line below', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Send a document with the time you spent reading it.')
  await expect(page.locator('.offer .button')).toHaveText(['See the 38-second example', 'Check a document you got'])
  await page.getByRole('link', { name: 'see an example' }).click()
  await expect(slip(page)).toContainText('They spent 38 seconds on this.')
})

test('the example for code asks no server, and says that only the time is made up', async ({ page, baseURL }) => {
  const asked: string[] = []
  page.on('request', (request) => { if (!request.url().startsWith(baseURL!)) asked.push(request.url()) })
  await page.goto('/example-code')
  await expect(page.getByText('An example. The code is a real change to this app. We made up the time.')).toBeVisible()
  await expect(slip(page)).toContainText('1,707 lines changed in 17 files.')
  await expect(slip(page)).toContainText('13 of 17 files were never opened.')
  await expect(page.locator('.never')).toHaveCount(13)
  await expect(page.locator('.files-note').getByRole('button')).toHaveCount(13)
  await page.locator('.files-note').getByRole('button', { name: 'parts.tsx' }).click()
  await expect(section(page, 'src/ui/parts.tsx')).toBeFocused()
  await expect(section(page, 'src/ui/parts.tsx')).toBeInViewport()
  expect(asked).toEqual([])

  await page.getByRole('link', { name: 'Try sending one' }).click()
  await expect(summary(page)).toContainText('This is our sample, a real change to this app: 1,707 lines in 17 files.')
  await expect(page.getByRole('button', { name: 'Start reading' })).toBeFocused()
})

test('what is for documents stays out of code', async ({ page }) => {
  // Code is full of things that would be a blank in a document.
  await startOnChange(page, [
    'diff --git a/names.ts b/names.ts', 'new file mode 100644', 'index 0000000..1234567', '--- /dev/null', '+++ b/names.ts', '@@ -0,0 +1,3 @@',
    '+const label = "[Your Name]"', '+// Would you like me to add more?', '+const price = "$X"', '',
  ].join('\n'))
  await expect(page.locator('.code .added > div')).toHaveCount(3)
  await expect(page.locator('.wavy')).toHaveCount(0)
  await seeResult(page)
  await expect(page.getByText('Left in by mistake?')).toHaveCount(0)

  await page.goto('/example-code')
  await expect(page.locator('.files-note')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Read only what they read' })).toHaveCount(0)
})

test('the page that checks a document says so when it gets code', async ({ page }) => {
  await page.goto('/#check')
  const box = page.getByRole('textbox', { name: 'Paste the document you got' })
  await box.fill(CHANGE)
  await expect(summary(page)).toHaveText('This looks like a code change. Here we only check documents.')
  await expect(page.locator('.findings')).toHaveCount(0)
  await page.getByRole('button', { name: 'Treat it as a document' }).click()
  await expect(page.locator('.findings')).toBeVisible()
})

test('you can treat a change as a document, and change your mind', async ({ page }) => {
  await paste(page, CHANGE)
  await page.getByRole('button', { name: 'Treat it as a document' }).click()
  await expect(summary(page)).toContainText(/^\d+ sections?, .*to read\.$/)
  await page.getByRole('button', { name: 'Treat it as a code change' }).click()
  await expect(summary(page)).toContainText('This is a code change:')
  await page.getByRole('button', { name: 'Treat it as a document' }).click()
  await page.getByRole('button', { name: 'Start reading' }).click()
  await expect(page.getByRole('timer')).toBeVisible()
  await expect(page.locator('.files')).toHaveCount(0)
})

test('a document with some code in it stays a document', async ({ page }) => {
  await paste(page, `${PLAN}\n\n## The change\n\n\`\`\`diff\n${ONE_LINE}\`\`\`\n`)
  await expect(summary(page)).toContainText(/^4 sections, .*to read\.$/)
  await expect(page.getByRole('button', { name: /Treat it as/ })).toHaveCount(0)
})

const CANT_TAKE: [string, string, string | RegExp][] = [
  ['only a lock file', ONLY_A_LOCK_FILE, 'There is nothing here to go through, only 1 lock file.'],
  ['too many files', Array.from({ length: 81 }, (_, i) => newFile(`file${i}.ts`, 1)).join(''), 'That is 81 files. We take up to 80, not counting lock files, images and the like.'],
  ['too big', newFile('big.ts', 9000), /That is \d+ KB of code\. We take up to 500 KB, about 14,000 lines\. Send it in parts/],
  ['a missing end', CHANGE.slice(0, -40), 'Part of this change is missing or damaged, in windows.txt. Copy all of it again.'],
]
for (const [what, text, says] of CANT_TAKE) {
  test(`${what}: we say what is wrong, and don’t start`, async ({ page }) => {
    await paste(page, text)
    await expect(summary(page)).toContainText(says)
    await expect(page.locator('#paste-code')).toBeVisible()
    await page.getByRole('button', { name: 'Start reading' }).press('Enter')
    await expect(page.getByRole('textbox')).toBeFocused()
    await expect(page.getByRole('timer')).toHaveCount(0)
  })
}

test('one changed line: every file was opened, so there is nothing to tell', async ({ page }) => {
  await paste(page, ONE_LINE)
  await expect(summary(page)).toContainText('This is a code change: 1 line in 1 file.')
  await page.getByRole('button', { name: 'Start reading' }).click()
  await seeResult(page)
  await expect(slip(page)).toContainText('1 line changed in 1 file.')
  await expect(slip(page)).toContainText('It was opened.')
  await expect(page.getByRole('button', { name: 'Tell them what I didn’t open' })).toHaveCount(0)
  await getLink(page)
  await expect(page.getByRole('button', { name: 'Copy the link and the note' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Copy link' })).toBeVisible()
})

test('the note can be taken out again, and then nobody sees one', async ({ page, context, isMobile }) => {
  await startOnChange(page, CHANGE)
  await seeResult(page)
  await page.getByRole('button', { name: 'Tell them what I didn’t open' }).click()
  await expect(page.getByText(/^You spent/)).toBeInViewport({ ratio: 1 })
  // A phone has no room for the button too.
  if (!isMobile) await expect(page.getByRole('button', { name: 'Get the link' })).toBeInViewport({ ratio: 1 })
  await page.getByRole('button', { name: 'Take it out' }).click()
  await page.getByRole('button', { name: 'Next, without a note' }).click()
  await expect(page.locator('.told')).toHaveCount(0)
  const link = await getLink(page)
  const reader = await context.newPage()
  await reader.goto(link)
  await expect(slip(reader)).toContainText('3 of 4 files were never opened.')
  await expect(reader.locator('.files-note')).toHaveCount(0)
})

test('with the time left out there is no note and no hint about any file', async ({ page, context }) => {
  await startOnChange(page, CHANGE)
  await seeResult(page)
  await page.getByRole('button', { name: 'Tell them what I didn’t open' }).click()
  await expect(page.locator('.told')).toBeVisible()
  await page.getByLabel('Leave the time out').check()
  await expect(page.locator('.told')).toHaveCount(0)
  await expect(slip(page)).toContainText('No time will be shown.')
  const link = await getLink(page)
  const reader = await context.newPage()
  await reader.goto(link)
  await expect(slip(reader)).toContainText('No time is shown here.')
  await expect(reader.getByText('No time doesn’t mean no reading.')).toBeVisible()
  await expect(reader.locator('.files-note, .never, .opened')).toHaveCount(0)
  await expect(reader.locator('body')).not.toContainText(/second|never opened/)
})

test('a refresh in the middle loses nothing', async ({ page }) => {
  await startOnChange(page, CHANGE)
  await section(page, FILES[1]!).click()
  await page.waitForTimeout(3300)
  await page.reload()
  await expect(section(page, FILES[1]!)).toHaveAttribute('aria-expanded', 'true')
  await expect(slip(page)).toContainText('13 lines in 4 files')
  await seeResult(page)
  await expect(slip(page)).toContainText('2 of 4 files were never opened.')
  await expect(page.locator('.sections > li', { hasText: 'auth.ts' })).toContainText(/[345]\sseconds for 4\slines/)
})

const CHEATS: [string, (draft: any) => void][] = [
  ['changing the code after reading', (draft) => { draft.sections[1].text = draft.sections[1].text.replace('check(8)', 'check(9)') }],
  ['moving a file to the ones that aren’t counted', (draft) => {
    const [file] = draft.sections.splice(3, 1)
    draft.spent.splice(3, 1)
    draft.code.aside.push({ path: file.heading, why: 'lock', added: 1, removed: 1 })
  }],
  ['sending it as a document', (draft) => { delete draft.code }],
]
for (const [what, cheat] of CHEATS) {
  test(`${what} is noticed, and then no time is shown`, async ({ page, context }) => {
    await startOnChange(page, CHANGE)
    await seeResult(page)
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('dyri.draft')!).id)
    const draft = await page.evaluate(() => JSON.parse(localStorage.getItem('dyri.draft')!))
    cheat(draft)
    await page.evaluate((changed) => localStorage.setItem('dyri.draft', JSON.stringify(changed)), draft)
    await page.reload()
    await page.getByRole('button', { name: /^Next/ }).click()
    const link = await getLink(page)
    const reader = await context.newPage()
    await reader.goto(link)
    await expect(reader.getByText(/This (code|text) is not the one they opened at the start, so we don’t show a time\./)).toBeVisible()
    await expect(slip(reader)).toContainText('No time is shown here.')
  })
}

test('people can stare at code for 5 minutes before the clock stops', async ({ page }) => {
  await page.clock.install()
  await page.goto('/')
  await page.getByRole('textbox').fill(CHANGE)
  await page.getByRole('button', { name: 'Start reading' }).click()
  for (let i = 0; i < 58; i++) await page.clock.runFor(5000)
  await expect(page.getByRole('timer')).toContainText(/4\sminutes\s\d+\sseconds/)
  await expect(page.getByText('The clock stopped')).toHaveCount(0)
  for (let i = 0; i < 12; i++) await page.clock.runFor(5000)
  await expect(page.getByText('The clock stopped, because nothing moved for a while. Scroll or tap to go on.')).toBeVisible()
  await expect(page.getByRole('timer')).toContainText('5 minutes')
})

test('a link that was sent before code changes existed still opens', async ({ page }) => {
  const { id, key, body, prints } = OLD_LINK
  await page.route('**/rpc/open_link', (route) => route.fulfill({
    headers: { 'access-control-allow-origin': '*' },
    json: [{ opened_at: '2026-12-28T10:00:00Z', sent_at: '2026-12-28T10:05:00Z', prints, kept: [0, 1], timed: true, seconds: [12, 0], body }],
  }))
  await page.goto(`/r#${linkPart(id, key)}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Q1 plan')
  await expect(slip(page)).toContainText('They spent 12 seconds on this.')
  await expect(slip(page)).toContainText('1 of 2 sections was never opened.')
  await expect(page.getByText('I wrote this by hand')).toBeVisible()
  await section(page, 'Budget').click()
  await expect(page.getByText('48,000')).toBeVisible()
})

test('a document still goes the way it did', async ({ page }) => {
  await startReading(page)
  await expect(page.locator('.files, .code, .size')).toHaveCount(0)
  await expect(slip(page)).toContainText(/minutes?/)
  await seeResult(page)
  await expect(slip(page)).toContainText('2 of 3 sections were never opened.')
  await expect(page.getByRole('button', { name: 'Tell them what I didn’t open' })).toBeVisible()
})
