/** "Left in by mistake?" for the sender: before they start, while they read, and before they send. */
import { expect } from '@playwright/test'
import { expectAccessible, expectNoSidewaysScroll, getLink, section, seeResult, startReading, test } from './help.ts'

/** Two sections that are quick to read, and two long ones with things that nobody meant to send. */
const PLAN = [
  '# Team plan', '',
  '## Why', '', 'We lose two hours a week.', '',
  '## Cost', '', 'It costs 40 dollars.', '',
  '## People', '', 'The lead is **[Your Name]**.', '', ...Array.from({ length: 60 }, (_, i) => `Person number ${i + 1} has one more small job in this plan.`), '',
  '## Risks', '', ...Array.from({ length: 60 }, (_, i) => `Risk number ${i + 1} is small, and we watch it.`), '', 'Would you like me to turn this into a table?',
].join('\n')

test('before you start: press one, type over it, and it is gone from the list', async ({ page }) => {
  await page.goto('/')
  const box = page.getByRole('textbox', { name: 'Paste your document' })
  await box.fill(PLAN)
  const list = page.locator('.left-in li')
  await expect(list).toHaveText([/The lead is \[Your Name\]\.People/, /Would you like me to turn this into a table\?Risks/])
  await expect(page.locator('#paste-summary')).toContainText('2 things may be left in by mistake.')
  await expectAccessible(page)
  await expectNoSidewaysScroll(page)

  // The second one is far down, and the box shows it.
  await list.nth(1).getByRole('button').click()
  await expect(box).toBeFocused()
  const selected = () => box.evaluate((area: HTMLTextAreaElement) => area.value.slice(area.selectionStart, area.selectionEnd))
  expect(await selected()).toBe('Would you like me to turn this into a table?')
  expect(await box.evaluate((area) => area.scrollTop)).toBeGreaterThan(1000)
  await page.keyboard.press('Delete')
  await expect(list).toHaveCount(1)

  await list.getByRole('button').click()
  expect(await selected()).toBe('[Your Name]')
  await page.keyboard.insertText('Priya')
  await expect(page.getByRole('heading', { name: 'Left in by mistake?' })).toHaveCount(0)
  await expect(box).toHaveValue(/The lead is \*\*Priya\*\*\./)
})

test('before you send: you see it below the section you never opened, and the reader never does', async ({ page, context }) => {
  await startReading(page, PLAN)
  await page.waitForTimeout(1200)
  await page.getByRole('button', { name: 'Next: Cost' }).click()
  await page.waitForTimeout(1200)
  await seeResult(page)
  const inPeople = page.locator('.sections > li', { hasText: 'People' })
  await expect(inPeople).toContainText('Never opened')
  await expect(inPeople.locator('.place')).toHaveText('Left in by mistake? The lead is [Your Name].')
  await expectAccessible(page)
  await expectNoSidewaysScroll(page)

  // One press goes to the first one, and one more to its place in the text.
  await page.getByRole('button', { name: 'Left in by mistake? See 2 things in red' }).click()
  await expect(inPeople.locator('.place')).toBeFocused()
  await expect(inPeople.locator('.place')).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('Enter')
  await expect(section(page, 'People')).toBeFocused()
  await expect(section(page, 'People')).toHaveAttribute('aria-expanded', 'true')
  await expect(page.locator('.text mark')).toHaveText('[Your Name]')
  await expect(page.locator('.text mark')).toBeInViewport()
  await expectAccessible(page)

  // The other one is at the end of a long section, and that is where they land.
  await seeResult(page)
  await page.locator('.sections > li', { hasText: 'Risks' }).locator('.place').click()
  await expect(section(page, 'Risks')).toBeFocused()
  await expect(page.locator('.text mark')).toHaveText('Would you like me to turn this into a table?')
  await expect(page.locator('.text mark')).toBeInViewport({ ratio: 1 })

  // Cutting takes out what you never read, and what is wrong with it.
  await seeResult(page)
  await page.getByRole('button', { name: 'Cut what I didn’t read' }).click()
  await expect(page.locator('.sections > li')).toHaveCount(2)
  await expect(page.locator('.left-here')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /See .* in red/ })).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await page.getByRole('button', { name: /^Next/ }).click()
  await expect(page.getByRole('button', { name: /See .* in red/ })).toBeVisible()

  const link = await getLink(page)
  const reader = await context.newPage()
  await reader.goto(link)
  await reader.getByRole('button', { name: 'Open all sections' }).click()
  await expect(reader.getByText('The lead is [Your Name].')).toBeVisible()
  await expect(reader.getByText(/by mistake/i)).toHaveCount(0)
  await expect(reader.locator('mark')).toHaveCount(0)
})

test('a document with a dozen of them shows four, and the rest when you ask', async ({ page }) => {
  await page.goto('/')
  const blanks = Array.from({ length: 12 }, (_, i) => `- Goal ${i + 1}: [Insert goal ${i + 1}]`).join('\n')
  await page.getByRole('textbox').fill(`# Plan\n\n## Goals\n\n${blanks}\n\n## When\n\nWe start on Monday.`)
  await expect(page.locator('.left-in li')).toHaveCount(4)
  await page.getByRole('button', { name: 'Show 8 more' }).click()
  await expect(page.locator('.left-in li')).toHaveCount(12)
  await page.getByRole('button', { name: 'Start reading' }).click()
  await seeResult(page)
  await expect(page.locator('.left-here .place')).toHaveCount(2)
  await expect(page.getByText('and 10 more here')).toBeVisible()
})

test('a document with nothing left in it says nothing about it', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('textbox').fill('# Plan\n\n## Why\n\nWe lose two hours [1] a week.\n\n## When\n\nWe start on Monday.')
  await expect(page.locator('#paste-summary')).toHaveText('2 sections, less than a minute to read.')
  await expect(page.getByText(/by mistake/i)).toHaveCount(0)
})
