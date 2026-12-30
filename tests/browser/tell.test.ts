/** What the reader can do with the time: read only what the sender read, or check what the sender never opened. */
import { expect, type Page } from '@playwright/test'
import { expectAccessible, expectNoSidewaysScroll, getLink, section, seeResult, startReading, test } from './help.ts'

/** The first section takes a moment. The other five take about a minute each, so a test never reads them. */
const LONG = [
  '# Team plan', '', '## Why', '', 'We lose two hours a week.', '',
  ...['Cost', 'People', 'Risks', 'Dates', 'Next steps'].flatMap((name) => [`## ${name}`, '', `This is about ${name}. `.repeat(50), '']),
].join('\n')

const inList = (page: Page, name: string) => page.locator('.sections').getByRole('button', { name: new RegExp(`^${name}`) })
const note = (page: Page) => page.locator('.sender-note')

test('“Tell them what I didn’t open” puts a note on the reader’s page, and each name leads to its section', async ({ page, context, isMobile }) => {
  await startReading(page)
  await page.waitForTimeout(1200)
  await seeResult(page)
  await page.getByRole('button', { name: 'Tell them what I didn’t open' }).click()
  const told = page.locator('.told')
  await expect(told).toContainText('I never opened “Cost” and “Details”. Please check these for me.')
  await expect(page.locator('.sections > li')).toHaveCount(3)
  await expect(page.getByRole('button', { name: 'Get the link' })).toBeInViewport({ ratio: 1 })
  await expectAccessible(page)
  await expectNoSidewaysScroll(page)

  // The same in a small laptop window, with the browser's own bars around it.
  if (!isMobile) await page.setViewportSize({ width: 1366, height: 650 })
  await page.getByRole('button', { name: 'Take it out' }).click()
  await expect(told).toHaveCount(0)
  await page.getByRole('button', { name: 'Tell them what I didn’t open' }).click()
  await expect(page.getByText(/^You spent/)).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('button', { name: 'Get the link' })).toBeInViewport({ ratio: 1 })
  // The reader's page works out the names from the time. Without it, there is no note.
  await page.getByLabel('Leave the time out').check()
  await expect(told).toHaveCount(0)
  await page.getByLabel('Leave the time out').uncheck()
  await page.reload()
  await expect(told).toBeVisible()

  const reader = await context.newPage()
  await reader.goto(await getLink(page))
  await expect(note(reader)).toContainText('I never opened Cost and Details. Please check these for me.')
  await expect(note(reader)).toContainText('From the sender. It matches what we measured.')
  await expectAccessible(reader)
  await expectNoSidewaysScroll(reader)
  await note(reader).getByRole('button', { name: 'Details' }).click()
  await expect(inList(reader, 'Details')).toBeFocused()
  await expect(inList(reader, 'Details')).toHaveAttribute('aria-expanded', 'true')
  await expect(reader.getByText('Detail number 1 explains')).toBeInViewport()
})

test('more than three: the note counts them, and one press opens them all', async ({ page, context }) => {
  await startReading(page, LONG)
  await page.waitForTimeout(1200)
  await seeResult(page)
  await page.getByRole('button', { name: 'Tell them what I didn’t open' }).click()
  await expect(page.locator('.told')).toContainText(/I never opened 5\sof these 6\ssections\. Please check them for me\./)

  const reader = await context.newPage()
  await reader.goto(await getLink(page))
  await expect(note(reader)).toContainText(/I never opened 5\sof these 6\ssections\. Please check them for me\./)
  await note(reader).getByRole('button', { name: 'Open these 5' }).click()
  await expect(reader.locator('.sections > li.open')).toHaveCount(5)
  await expect(inList(reader, 'Cost')).toBeFocused()
  await expect(inList(reader, 'Cost')).toBeInViewport({ ratio: 1 })
  await expect(inList(reader, 'Why')).toHaveAttribute('aria-expanded', 'false')

  // Or they don't have the time for that, and skip all five.
  await reader.getByRole('button', { name: 'Read only what they read' }).click()
  await expect(reader.locator('.sections > li')).toHaveCount(1)
  await expect(reader.getByRole('status')).toHaveText(/^This one was open long enough to read\. The other 5\sare hidden\.$/)
  // The note still works, and brings back what it is about.
  await note(reader).getByRole('button', { name: 'Open these 5' }).click()
  await expect(reader.locator('.sections > li')).toHaveCount(6)
  await expect(inList(reader, 'Cost')).toBeFocused()
})

test('someone who opened everything has nothing to tell, and their reader has nothing to skip', async ({ page, context }) => {
  await startReading(page, '# Plan\n\n## Why\n\nWe lose two hours a week.\n\n## When\n\nWe start on Monday.')
  await page.waitForTimeout(1200)
  await page.getByRole('button', { name: 'Next: When' }).click()
  await page.waitForTimeout(1200)
  await seeResult(page)
  await expect(page.getByRole('button', { name: 'Tell them what I didn’t open' })).toHaveCount(0)
  const reader = await context.newPage()
  await reader.goto(await getLink(page))
  await expect(reader.locator('.slip')).toContainText('Both sections were open long enough to read.')
  await expect(reader.getByRole('button', { name: 'Read only what they read' })).toHaveCount(0)
  await expect(note(reader)).toHaveCount(0)
})

test('“Read only what they read” hides the rest, and brings it back', async ({ page }) => {
  await page.goto('/example')
  await expect(page.getByText(/^3\ssections, about 2\sminutes instead of 22\.$/)).toBeInViewport({ ratio: 1 })
  await section(page, 'Roles').click()
  await page.getByRole('button', { name: 'Read only what they read' }).press('Enter')
  await expect(page.locator('.sections > li')).toHaveCount(3)
  await expect(page.locator('.sections > li.open')).toHaveCount(3)
  await expect(page.locator('.slip')).toContainText(/It will take you about 2\sminutes\./)
  await expect(page.locator('.slip')).toContainText(/11\sof 14\ssections were never opened\./)
  await expect(page.getByRole('status')).toHaveText(/^These 3\swere open long enough to read\. The other 11\sare hidden\.$/)
  await expect(page.getByRole('button', { name: 'Show all 14 sections' }).first()).toBeFocused()
  // On a phone the list is below the screen. They see where it went.
  await expect(section(page, 'Executive summary')).toBeInViewport({ ratio: 1 })
  await expect(page.getByText('This plan sets out how we will improve')).toBeInViewport()
  await expectAccessible(page)
  await expectNoSidewaysScroll(page)

  // At the end of the three there is a way back too. What they had open is still open.
  await page.getByRole('button', { name: 'Show all 14 sections' }).last().click()
  await expect(page.locator('.sections > li')).toHaveCount(14)
  await expect(section(page, 'Roles')).toHaveAttribute('aria-expanded', 'true')
  await expect(page.locator('.slip')).toContainText(/It will take you about 22\sminutes\./)
})

test('in the example, what they missed is one press away', async ({ page }) => {
  await page.goto('/example')
  await page.getByRole('button', { name: 'Read only what they read' }).click()
  await page.getByRole('button', { name: 'from [insert current number] days' }).click()
  await expect(section(page, 'Goals for the quarter')).toBeFocused()
  await expect(page.locator('.text .wavy').first()).toHaveText('[insert current number]')
  await expect(page.locator('.text .wavy').first()).toBeInViewport({ ratio: 1 })
  await expect(page.locator('.sections > li')).toHaveCount(14)
  await page.getByRole('button', { name: 'all new customers on 30 February' }).click()
  await expect(section(page, 'Timeline and milestones')).toBeFocused()
  await expect(section(page, 'Timeline and milestones')).toBeInViewport({ ratio: 1 })
  await expectAccessible(page)
})
