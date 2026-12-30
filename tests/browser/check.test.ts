/** Someone checks a document they got, and sends it back with a polite reply. */
import { readFileSync } from 'node:fs'
import { expect, type Page } from '@playwright/test'
import { expectAccessible, expectNoSidewaysScroll, test } from './help.ts'
import { lines, makePdf } from '../make-pdf.ts'

const SAMPLE = readFileSync('src/sample.md', 'utf8')
const box = (page: Page) => page.getByRole('textbox', { name: 'Paste the document you got' })
const reply = (page: Page) => page.getByRole('textbox', { name: 'Your reply' })

test('from the first page to a reply you can paste, and nothing leaves the browser', async ({ page, context, baseURL }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/')
  const asked: string[] = []
  page.on('request', (request) => { if (request.method() !== 'GET' || !request.url().startsWith(baseURL!)) asked.push(request.url()) })
  await page.getByRole('button', { name: 'Check a document you got' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  await expect(page.getByRole('button', { name: 'Start reading' })).toHaveCount(0)
  await expectAccessible(page)

  await page.evaluate((words) => navigator.clipboard.writeText(words), SAMPLE)
  await box(page).click({ position: { x: 60, y: 12 } })
  await page.keyboard.press('ControlOrMeta+V')
  await expect(page.locator('.slip')).toHaveText(/It will take you about 22\sminutes\.8\sthings may be left in by mistake\./)
  await expect(page.locator('.slip .big')).toBeInViewport({ ratio: 1 })
  await expect(page.locator('.left-in li')).toHaveCount(4)
  await expectAccessible(page)
  await expectNoSidewaysScroll(page)

  await expect(reply(page)).toHaveValue(/^Thanks for sending this\. .*\n\n- Background and context: “As of my last update/)
  await expect(reply(page)).toHaveValue(/It would take me about 22 minutes to read\. .* http\S+\/$/)
  await page.getByLabel('Your name, if you want it in the link').fill('Priya')
  await expect(page.getByText('They will see “Priya asked you to read your document here first.”')).toBeVisible()
  await expect(reply(page)).toHaveValue(/\/#asked-by=Priya$/)
  await expectAccessible(page)
  await expectNoSidewaysScroll(page)

  // They can change it, and it stays changed when they change the name.
  await reply(page).fill((await reply(page).inputValue()).replace('Thanks for sending this.', 'Hi Sam!'))
  await page.getByLabel('Your name, if you want it in the link').fill('Priya S')
  await expect(reply(page)).toHaveValue(/^Hi Sam! .*[\s\S]*\/#asked-by=Priya%20S$/)
  await page.getByRole('button', { name: 'Copy the reply' }).click()
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await reply(page).inputValue())
  expect(asked).toEqual([])

  // The link brings the other person to the right place.
  const link = /http\S+$/.exec(await reply(page).inputValue())![0]
  const other = await context.newPage()
  await other.goto(link)
  await expect(other.getByRole('heading', { level: 1 })).toHaveText('Priya S asked you to read your document here first.')

  // Another document needs another reply. The name stays.
  await box(page).fill('# Plan\n\n## Why\n\nWe lose two hours a week.\n\n## Who\n\nThe lead is [Your Name].')
  await expect(reply(page)).toHaveValue('Thanks for sending this. Before I read it, could you go through it once more? This looks like it was left in by mistake:\n\n- Who: “[Your Name]”')
  await expect(page.getByLabel('Your name, if you want it in the link')).toHaveCount(0)
})

test('something short with nothing wrong: just read it', async ({ page }) => {
  await page.goto('/#check')
  await box(page).fill('# Plan\n\n## Why\n\nWe lose two hours a week.\n\n## When\n\nWe start on Monday.')
  await expect(page.locator('.slip')).toHaveText('It will take you less than a minute.That’s short, so just read it.')
  await expect(page.getByText('We found nothing.')).toBeVisible()
  await expect(reply(page)).toHaveCount(0)
})

test('something long with nothing wrong: ask them to read it first', async ({ page }) => {
  await page.goto('/#check')
  await box(page).fill(`# Plan\n\n${Array.from({ length: 9 }, (_, i) => `## Part ${i + 1}\n\n${'We looked at every detail of it. '.repeat(40)}`).join('\n\n')}`)
  await expect(page.locator('.slip')).toContainText('We found nothing left in by mistake.')
  await expect(reply(page)).toHaveValue(/^Thanks for sending this\. It would take me about \d+ minutes to read\. Could you read it here first, so I know which parts to focus on\? http\S+$/)
})

test('it takes a PDF too, and the sample', async ({ page }) => {
  await page.goto('/#check')
  const picker = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Choose a PDF' }).click()
  const words = [{ text: 'Who', y: 80, size: 16, bold: true }, ...lines(110, ['The lead is [Your Name].']), { text: 'Cost', y: 150, size: 16, bold: true }, ...lines(180, ['40 dollars.'])]
  await (await picker).setFiles({ name: 'plan.pdf', mimeType: 'application/pdf', buffer: Buffer.from(makePdf([words])) })
  await expect(page.locator('.left-in li')).toHaveText([/The lead is \[Your Name\]\./])
  await expect(reply(page)).toHaveValue(/- Who: “\[Your Name\]”$/)
  await page.getByRole('button', { name: 'Clear' }).click()
  await page.getByRole('button', { name: 'Use our sample' }).click()
  await expect(page.getByText('This is our sample document.')).toBeVisible()
  await expect(page.locator('.slip')).toContainText('8 things may be left in by mistake.')
})

test('your own unsent document is not in the way, and the way back is the back button', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('textbox').fill('# Mine\n\n## Why\n\nWe lose two hours a week.\n\n## When\n\nWe start on Monday.')
  await page.getByRole('button', { name: 'Start reading' }).click()
  await page.goto('/')
  await expect(page.getByText('You were reading Mine.')).toBeVisible()
  await page.getByRole('button', { name: 'Check a document you got' }).click()
  await expect(page.getByText('You were reading')).toHaveCount(0)
  await page.goBack()
  await expect(page.getByText('You were reading Mine.')).toBeVisible()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Send a document')
})

for (const [width, height] of [[320, 568], [375, 553], [768, 1024], [1080, 700], [1920, 1080]] as const) {
  test(`the check fits a ${width} by ${height} screen`, async ({ page, isMobile }) => {
    test.skip(isMobile, 'once is enough')
    await page.setViewportSize({ width, height })
    await page.goto('/#check')
    await expect(box(page)).toBeInViewport()
    await box(page).fill(SAMPLE)
    await expect(page.locator('.slip')).toBeVisible()
    await expectNoSidewaysScroll(page)
  })
}
