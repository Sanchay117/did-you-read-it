import AxeBuilder from '@axe-core/playwright'
import { expect, test as base, type Page, type Request } from '@playwright/test'

/** Every test deletes the documents it started, so testing the live site leaves nothing behind. */
export const test = base.extend<{ tidy: void }>({
  tidy: [async ({ context, request }, use) => {
    const started: Promise<{ url: string; apikey: string; id: string; secret: string } | null>[] = []
    context.on('request', (asked) => {
      if (asked.method() === 'POST' && asked.url().endsWith('/rpc/start_reading')) started.push(whatStarted(asked).catch(() => null))
    })
    await use()
    // A quick test can be over before the page has even asked.
    await Promise.all(context.pages().map((page) => page.waitForLoadState('networkidle').catch(() => {})))
    for (const it of await Promise.all(started)) {
      if (!it) continue
      const { url, apikey, id, secret } = it
      await request.post(url.replace('start_reading', 'delete_document'), { headers: { apikey }, data: { id, secret } })
    }
  }, { auto: true }],
})

/** Waits for the answer, even when the test was over before it came. */
async function whatStarted(asked: Request) {
  const answer = await asked.response()
  if (!answer?.ok()) return null
  const [{ id }] = await answer.json()
  return { url: asked.url(), apikey: asked.headers().apikey ?? '', id, secret: asked.postDataJSON().secret }
}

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

/** Pastes the way a person does, so the text is exactly what is on the clipboard. */
export async function paste(page: Page, text: string) {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/')
  await page.evaluate((words) => navigator.clipboard.writeText(words), text)
  await page.getByRole('textbox', { name: 'Paste your document' }).focus()
  await page.keyboard.press('ControlOrMeta+V')
}

export async function startOnChange(page: Page, text: string) {
  await paste(page, text)
  await expect(page.getByText('This is a code change:')).toBeVisible()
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

export async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([])
}

/** The page never scrolls sideways. */
export async function expectNoSidewaysScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
}
