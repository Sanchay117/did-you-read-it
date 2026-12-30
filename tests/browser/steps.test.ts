/** The four steps, the way a real person goes through them. */
import { expect } from '@playwright/test'
import { lock } from '../../src/seal.ts'
import { expectAccessible, expectNoSidewaysScroll, getLink, PLAN, secondsIn, section, seeResult, startReading, test } from './help.ts'

test('paste, read, see your result, send, open, delete', async ({ page, context }) => {
  await startReading(page)
  await page.waitForTimeout(2200)
  await page.getByRole('button', { name: 'Next: Cost' }).click()
  await page.waitForTimeout(2200)
  await expect(section(page, 'Cost')).toBeFocused()
  await seeResult(page)

  // Your own result first. Nobody else has it yet.
  await expect(page.getByText('Only you can see this until you send it.')).toBeVisible()
  await expect(page.locator('.slip')).toContainText('1 of 3 sections was never opened.')
  expect(await secondsIn(page)).toBeGreaterThanOrEqual(4)
  await expect(page.locator('.sections > li', { hasText: 'Details' })).toContainText('Never opened')
  await page.getByRole('button', { name: 'Next, without a note' }).click()
  await page.getByLabel('Add one line in your own words').fill('I wrote this by hand.')
  const link = await getLink(page)

  // Someone else opens it, in another browser.
  const other = await context.browser()!.newContext()
  const reader = await other.newPage()
  await reader.goto(link)
  await expect(reader.getByRole('heading', { level: 1 })).toHaveText('Team plan')
  await expect(reader.locator('.slip')).toContainText('1 of 3 sections was never opened.')
  await expect(reader.getByText('I wrote this by hand.')).toBeVisible()
  await expect(reader.getByText('Added by the sender. We didn’t measure this.')).toBeVisible()
  // The page stays short on a phone. What we measure, and what we can't check, is one press away.
  const checks = reader.getByText('The total can’t be longer than that, plus 10 seconds for a slow connection. The time for each section comes from their own browser, and our server can’t check it.')
  await expect(checks).toBeHidden()
  await reader.getByText('How we measure, and what we can’t check').click()
  await expect(checks).toBeVisible()
  await expect(reader.getByText('They can start over and send you a new link, and we can’t tell you if they did.')).toBeVisible()
  await section(reader, 'Cost').click()
  await expect(reader.getByText('It costs 40 dollars a month.')).toBeVisible()

  // All of it is there, opened or not.
  await expect(reader.locator('.sections > li')).toHaveCount(3)
  await reader.getByRole('button', { name: 'Open all sections' }).click()
  await expect(reader.getByText('Detail number 40 explains')).toBeVisible()
  await expectNoSidewaysScroll(reader)

  // The sender takes it back.
  await page.getByRole('button', { name: 'Delete it' }).click()
  await page.getByRole('button', { name: 'Delete for everyone' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Send a document')
  await reader.reload()
  await expect(reader.getByRole('heading', { name: 'There is nothing behind this link.' })).toBeVisible()
  await other.close()
})

test('your result has one big button, and after the next step your time and “Get the link” are both on the screen', async ({ page }) => {
  await startReading(page)
  await page.waitForTimeout(1200)
  await seeResult(page)
  await expect(page.locator('.next-step .button')).toHaveText(['Tell them what I didn’t open'])
  await page.getByRole('button', { name: 'Next, without a note' }).click()
  await expect(page.getByText(/^You spent/)).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('button', { name: 'Get the link' })).toBeInViewport({ ratio: 1 })
})

test('after a paste, what we made of it and the next button are on the screen', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/')
  await page.evaluate((words) => navigator.clipboard.writeText(words), PLAN)
  // Click at the top of the box: a smaller laptop shows no more of it than that.
  await page.getByRole('textbox', { name: 'Paste your document' }).click({ position: { x: 60, y: 12 } })
  await page.keyboard.press('ControlOrMeta+V')
  await expect(page.getByText(/^3 sections, about \d minutes to read\.$/)).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('button', { name: 'Start reading' })).toBeInViewport({ ratio: 1 })
})

test('the example opens without asking any server', async ({ page, baseURL }) => {
  const asked: string[] = []
  page.on('request', (request) => { if (!request.url().startsWith(baseURL!)) asked.push(request.url()) })
  await page.goto('/')
  await page.getByRole('link', { name: 'See the 38-second example' }).click()
  await expect(page.locator('.slip')).toContainText('They spent 38 seconds on this.')
  await expect(page.locator('.slip')).toContainText('It will take you about 22 minutes.')
  await expect(page.locator('.slip')).toContainText('11 of 14 sections were never opened.')
  await expect(page.locator('.never')).toHaveCount(11)
  await expect(page.getByText('An example. We made up the document and the times.')).toBeVisible()
  expect(asked).toEqual([])

  await page.getByRole('link', { name: 'Try sending one' }).click()
  await expect(page.getByText('This is our sample document.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Start reading' })).toBeFocused()
})

test('a refresh loses nothing, and an unsent document stays in this browser', async ({ page }) => {
  await startReading(page)
  await page.waitForTimeout(2500)
  await section(page, 'Details').click()
  await page.waitForTimeout(1500)
  await page.reload()
  await expect(section(page, 'Details')).toHaveAttribute('aria-expanded', 'true')
  expect(await secondsIn(page)).toBeGreaterThanOrEqual(3)
  await page.goto('/')
  await expect(page.getByText('You were reading Team plan.')).toBeVisible()
  await page.getByRole('button', { name: 'Continue reading' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Team plan')
  await page.goto('/')
  await page.getByRole('button', { name: 'Throw it away' }).click()
  await page.reload()
  await expect(page.getByText('You were reading')).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem('dyri.draft'))).toBeNull()
})

test('the last seconds of a section count too', async ({ page }) => {
  await startReading(page)
  await section(page, 'Details').click()
  await page.waitForTimeout(4300)
  await seeResult(page)
  await expect(page.locator('.sections > li', { hasText: 'Details' })).toContainText(/[45]\sseconds/)
})

test('the time can be left out, and then no number is shown to anyone', async ({ page, context }) => {
  await startReading(page)
  await seeResult(page)
  await page.getByRole('button', { name: 'Next, without a note' }).click()
  await page.getByLabel('Leave the time out').check()
  await expect(page.locator('.slip')).toContainText('No time will be shown.')
  const link = await getLink(page)
  const reader = await context.newPage()
  await reader.goto(link)
  await expect(reader.locator('.slip')).toContainText('No time is shown here.')
  await expect(reader.getByText('No time doesn’t mean no reading.')).toBeVisible()
  await expect(reader.getByText(/second/)).toHaveCount(0)
  await expect(reader.locator('.never')).toHaveCount(0)
})

test('nothing opened long enough: the black button takes you back to reading', async ({ page }) => {
  await startReading(page, PLAN.replace('We lose two hours a week to a slow report.', 'word '.repeat(300)))
  await seeResult(page)
  await expect(page.locator('.next-step .button')).toHaveText(['Keep reading', 'Tell them what I didn’t open'])
  await expect(page.locator('.next-step .button:not(.outlined)')).toHaveText('Keep reading')
  await page.getByRole('button', { name: 'Keep reading' }).click()
  await expect(page.getByRole('timer')).toBeVisible()
})

test('a document that is too long says so before you start', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('textbox').fill('word '.repeat(20_100))
  await expect(page.getByText('That is 100,500 characters. We take up to 100,000')).toBeVisible()
  await page.getByRole('button', { name: 'Start reading' }).press('Enter')
  await expect(page.getByRole('textbox')).toBeFocused()
})

test('a link on its own is not a document: we say that we can’t open it', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/')
  const box = page.getByRole('textbox', { name: 'Paste your document' })
  await box.fill(' https://docs.example.com/document/d/1a2b3c/edit?tab=t.0#heading=h.1 \n')
  await expect(page.locator('#paste-summary')).toHaveText('We can’t open this link. Open it, copy everything, and paste it here.')
  await page.getByRole('button', { name: 'Start reading' }).press('Enter')
  await expect(box).toBeFocused()
  // They open it themselves and come back with the text. It takes the place of the link.
  await page.evaluate((words) => navigator.clipboard.writeText(words), PLAN)
  await box.press('End')
  await box.press('ControlOrMeta+V')
  await expect(page.locator('#paste-summary')).toContainText('3 sections')
  await expect(box).toHaveValue(PLAN)
  await box.fill('Please read https://docs.example.com/document/d/1a2b3c first.')
  await expect(page.locator('#paste-summary')).toHaveText('1 section, less than a minute to read.')
})

test('copying gives the whole link, and we don’t say “Copied” when it didn’t work', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await startReading(page)
  await seeResult(page)
  await page.getByRole('button', { name: 'Next, without a note' }).click()
  const link = await getLink(page)
  await page.getByRole('button', { name: 'Copy link' }).click()
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link)

  await page.getByRole('button', { name: 'Send another document' }).click()
  // Straight to the box. The top of the page is for people who are new here.
  await expect(page.getByRole('textbox', { name: 'Paste your document' })).toBeFocused()
  await expect(page.getByRole('textbox', { name: 'Paste your document' })).toBeInViewport({ ratio: 1 })
  // The same document can be sent twice, so the list says the time too.
  await expect(page.locator('.sent-list .help')).toHaveText(/\d[:.]\d\d/)
  await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('refused')) })
  await page.getByRole('button', { name: 'Copy link' }).click()
  await expect(page.getByRole('button', { name: 'Couldn’t copy' })).toBeVisible()
})

test('a link with a missing or a changed end explains itself', async ({ page }) => {
  const problem = page.getByRole('heading', { name: 'Part of this link is missing or changed.' })
  await page.goto('/r#abc')
  await expect(problem).toBeVisible()

  await startReading(page)
  await seeResult(page)
  await page.getByRole('button', { name: /^Next/ }).click()
  const link = await getLink(page)
  await page.goto(link.replace(/[^.]+$/, (key) => `${key[0] === 'A' ? 'B' : 'A'}${key.slice(1)}`))
  await expect(problem).toBeVisible()
})

test('a link with a section missing says so', async ({ page }) => {
  // Until 31 December 2026 our page could cut sections, and those links still work. Someone who edits the page can do the same.
  const openWithout = async (cutNames?: string[]) => {
    await startReading(page)
    await page.waitForTimeout(1200)
    await page.getByRole('button', { name: 'Next: Cost' }).click()
    await page.waitForTimeout(1200)
    await seeResult(page)
    await page.getByRole('button', { name: 'Next, without a note' }).click()
    const { key, sections } = await page.evaluate(() => JSON.parse(localStorage.getItem('dyri.draft')!))
    await page.route('**/rpc/send_document', async (route) => {
      const asked = route.request().postDataJSON()
      const body = await lock(key, asked.id, { title: 'Team plan', note: '', sample: false, sections: sections.slice(0, 2), ...(cutNames && { cutNames }) })
      await route.continue({ postData: { ...asked, body, kept: [0, 1], seconds: asked.seconds.slice(0, 2) } })
    }, { times: 1 })
    await page.goto(await getLink(page))
    await expect(page.locator('.slip')).toContainText('They cut 1 of 3 sections before sending.')
    await expect(page.locator('.slip')).toContainText('The other 2 were open long enough to read.')
    await expect(page.locator('.sections > li')).toHaveCount(2)
  }
  await openWithout(['Details'])
  await expect(page.locator('.cut-names')).toHaveText('Cut before sending:Details')
  await expectAccessible(page)
  await openWithout()
  await expect(page.locator('.cut-names')).toHaveCount(0)
})

test('whoever gets a document can ask for the next one to be read first', async ({ page }) => {
  await startReading(page)
  await seeResult(page)
  await page.getByRole('button', { name: /^Next/ }).click()
  await page.goto(await getLink(page))
  const link = page.url()
  await page.getByRole('link', { name: 'ask someone to read it first' }).click()
  await expect(page.getByLabel('Your name, so they know who is asking')).toBeVisible()
  await page.goto(link)
  await page.getByRole('link', { name: 'Check one that you got' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Check a document you\sgot\./)
})
