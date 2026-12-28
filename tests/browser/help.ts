import { expect, type Page } from '@playwright/test'

/** Three sections. The first two are short, so a moment is enough time for them. The third is long. */
export const PLAN = [
  '# Team plan', '',
  '## Why', '', 'We lose two hours a week to a slow report.', '',
  '## Cost', '', 'It costs 40 dollars a month.', '',
  '## Details', '', ...Array.from({ length: 40 }, (_, i) => `Detail number ${i + 1} explains one more small thing about the report.`),
].join('\n')

export async function startReading(page: Page, text = PLAN) {
  await page.goto('/')
  await page.getByRole('textbox', { name: 'Paste your document' }).fill(text)
  await page.getByRole('button', { name: 'Start reading' }).click()
  await expect(page.getByRole('button', { name: 'See my result' }).first()).toBeVisible()
}

export const section = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^${name}`) })
export async function seeResult(page: Page) {
  await page.getByRole('button', { name: 'See my result' }).first().click()
  await expect(page.getByText('Only you can see this until you send it.')).toBeVisible()
}

export async function getLink(page: Page): Promise<string> {
  await page.getByRole('button', { name: 'Get the link' }).click()
  await expect(page.getByRole('heading', { name: 'Your link is ready.' })).toBeVisible({ timeout: 30_000 })
  return page.getByLabel('Your link').inputValue()
}

/** The number of seconds a slip or a line mentions first. */
export async function secondsIn(page: Page, selector = '.slip .big'): Promise<number> {
  const text = (await page.locator(selector).first().innerText()).replaceAll('\u00a0', ' ')
  return Number(/(\d+) second/.exec(text)?.[1] ?? NaN)
}

/** The page never scrolls sideways. */
export async function expectNoSidewaysScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
}
