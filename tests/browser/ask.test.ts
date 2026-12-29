/** The person who gets the documents asks someone to read theirs here first. */
import AxeBuilder from '@axe-core/playwright'
import { expect, type Page } from '@playwright/test'
import { expectNoSidewaysScroll, getLink, PLAN, seeResult, test } from './help.ts'

async function check(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([])
  await expectNoSidewaysScroll(page)
}

test('Priya asks, the other person reads it here, and Priya gets the result', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/')
  await page.getByRole('button', { name: 'Ask someone to read it first' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  await expect(page.getByLabel('Your link')).toHaveCount(0)
  await expect(page.getByText('Then you get a link to send them.')).toBeVisible()
  await check(page)
  await page.getByLabel('Your name').fill('Priya')
  await expect(page.locator('.slip')).toHaveText('Priya asked you to read your document here first.')
  await check(page)
  await page.getByRole('button', { name: 'Copy link' }).click()
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible()
  const ask = await page.evaluate(() => navigator.clipboard.readText())

  // The other person, in another browser. Nothing we send anywhere has her name in it.
  const other = await context.browser()!.newContext()
  const sender = await other.newPage()
  const asked: string[] = []
  sender.on('request', (request) => asked.push(request.url() + (request.postData() ?? '') + JSON.stringify(request.headers())))
  await sender.goto(ask)
  await expect(sender.getByRole('heading', { level: 1 })).toHaveText('Priya asked you to read your document here first.')
  await expect(sender.getByRole('link', { name: 'See what Priya will get' })).toBeVisible()
  await check(sender)
  await sender.getByRole('textbox', { name: 'Paste your document' }).fill(PLAN)
  await sender.getByRole('button', { name: 'Start reading' }).click()
  await sender.waitForTimeout(1200)
  await sender.reload()
  await seeResult(sender)
  await sender.getByRole('button', { name: /Cut what|Next: get the link/ }).click()
  const link = await getLink(sender)
  await expect(sender.getByText('Priya asked you to read Team plan first. Send them this link.')).toBeVisible()
  await check(sender)
  expect(asked.length).toBeGreaterThan(3)
  expect(asked.filter((one) => one.includes('Priya'))).toEqual([])

  await page.goto(link)
  await expect(page.locator('.slip')).toContainText('They spent')

  // This browser started a document, and the shared clean-up only knows the first one.
  await sender.getByRole('button', { name: 'Delete it' }).click()
  await sender.getByRole('button', { name: 'Delete for everyone' }).click()
  await expect(sender.getByRole('heading', { level: 1 })).toHaveText('Send a document with the time you spent reading it.')
  await other.close()
})

test('a broken ask link is just the first page', async ({ page }) => {
  await page.goto('/#asked-by=%E0%A4%A')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Send a document')
})

test('a name is only ever text', async ({ page }) => {
  await page.goto(`/#asked-by=${encodeURIComponent('<img src=x onerror=alert(1)>')}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('<img src=x onerror=alert(1)> asked you to read your document here first.')
  await expect(page.locator('h1 img')).toHaveCount(0)
})

test('someone already reading keeps their place, and then sends it to who asked', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('textbox', { name: 'Paste your document' }).fill(PLAN)
  await page.getByRole('button', { name: 'Start reading' }).click()
  await page.waitForTimeout(1200)
  await page.goto('/#asked-by=Priya')
  await page.getByRole('button', { name: 'Continue reading' }).click()
  await seeResult(page)
  await page.getByRole('button', { name: /Cut what|Next: get the link/ }).click()
  await getLink(page)
  await expect(page.getByText('Priya asked you to read Team plan first.')).toBeVisible()
})

for (const [width, height] of [[320, 568], [375, 553], [768, 1024], [1080, 700], [1920, 1080]] as const) {
  test(`the ask fits a ${width} by ${height} screen, even with the longest name`, async ({ page, isMobile }) => {
    test.skip(isMobile, 'once is enough')
    await page.setViewportSize({ width, height })
    for (const name of ['Priya', 'W'.repeat(40)]) {
      await page.goto('/#ask')
      await page.getByLabel('Your name').fill(name)
      await expectNoSidewaysScroll(page)
      await page.goto(await page.getByLabel('Your link').inputValue())
      await expect(page.getByRole('heading', { level: 1 })).toContainText(`${name} asked you`)
      await expectNoSidewaysScroll(page)
    }
  })
}
