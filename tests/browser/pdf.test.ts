/** A PDF instead of a pasted text. */
import AxeBuilder from '@axe-core/playwright'
import { expect, type Page } from '@playwright/test'
import { lines, makePdf } from '../make-pdf.ts'
import { expectNoSidewaysScroll, getLink, section, seeResult, test } from './help.ts'

const TEXT = 'We lose two hours a week to a slow report, and everyone waits for it. '.repeat(6)
const PLAN = `
  <h1>Team plan</h1>
  <h2>Why</h2><p>${TEXT}</p><ul><li>It is slow</li><li>It is wrong on Mondays</li></ul>
  <h2>What it costs</h2><p>These are the prices for a year.</p>
  <table><tr><th>Supplier</th><th>Last year</th><th>This year</th></tr><tr><td>Alder</td><td>$1,204</td><td>$1,250</td></tr><tr><td>Cedar</td><td></td><td>no answer</td></tr></table>
  <h2>Next steps</h2><p>${TEXT}</p>`

const small = (words = 'It is slow.') => Buffer.from(makePdf([[
  { text: 'Why', y: 80, size: 16, bold: true }, ...lines(110, [words]), { text: 'Cost', y: 150, size: 16, bold: true }, ...lines(180, ['40 dollars.']),
]]))

const box = (page: Page) => page.getByRole('textbox', { name: 'Paste your document' })
const summary = (page: Page) => page.locator('#paste-summary')

async function choose(page: Page, name: string, buffer: Buffer, mimeType = 'application/pdf') {
  const picker = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Choose a PDF' }).click()
  await (await picker).setFiles({ name, mimeType, buffer })
}

/** What the browser hands over when someone drops or pastes a file. */
const handOver = (page: Page, buffer: Buffer, name = 'plan.pdf', type = 'application/pdf') =>
  page.evaluateHandle(([data, name, type]) => {
    const transfer = new DataTransfer()
    transfer.items.add(new File([Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0))], name, { type }))
    return transfer
  }, [buffer.toString('base64'), name, type] as const)

test('choose a PDF, read it, send it, and the reader learns that it was one', async ({ page, context }) => {
  const printer = await context.newPage()
  await printer.setContent(PLAN)
  const pdf = await printer.pdf({ format: 'A4', tagged: true })
  await printer.close()

  await page.goto('/')
  const sent: string[] = []
  page.on('request', (asked) => { if (asked.method() !== 'GET') sent.push(asked.url()) })
  await choose(page, 'plan.pdf', pdf)
  await expect(summary(page)).toContainText('3 sections, about 1 minute to read.')
  await expect(summary(page)).toContainText('Only the words came out of your PDF, no pictures or charts.')
  await expect(box(page)).toHaveValue(/^# Team plan\n\n## Why\n\nWe lose two hours/)
  await expect(page.getByRole('button', { name: 'Start reading' })).toBeFocused()
  await expect(page.getByRole('button', { name: 'Start reading' })).toBeInViewport({ ratio: 1 })
  expect(sent).toEqual([])
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
  await expectNoSidewaysScroll(page)

  await page.getByRole('button', { name: 'Start reading' }).click()
  await section(page, 'What it costs').click()
  await expect(page.getByRole('row')).toHaveText([/Supplier.*Last year.*This year/, /Alder.*\$1,204.*\$1,250/, /Cedar.*no answer/])
  await page.waitForTimeout(1100)
  await seeResult(page)
  await page.getByRole('button', { name: /^Next/ }).click()
  const link = await getLink(page)

  await page.goto(link)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Team plan')
  await expect(page.getByText('These are the words of a PDF, without its pictures and charts.')).toBeVisible()
  await section(page, 'Why').click()
  await expect(page.getByRole('listitem').filter({ hasText: /^It is wrong on Mondays$/ })).toBeVisible()
})

test('a PDF can be dropped anywhere on the page, and so can the next one', async ({ page }) => {
  await page.goto('/')
  for (const words of ['It is slow.', 'It is wrong.']) {
    const dataTransfer = await handOver(page, small(words))
    await page.dispatchEvent('h1', 'dragover', { dataTransfer })
    await expect(box(page)).toHaveClass('over')
    await page.dispatchEvent('h1', 'drop', { dataTransfer })
    await expect(box(page)).toHaveValue(`## Why\n\n${words}\n\n## Cost\n\n40 dollars.`)
    await expect(box(page)).not.toHaveClass('over')
  }
  await expect(page).toHaveURL(/\/$/)
})

test('a PDF that was copied as a file can be pasted', async ({ page }) => {
  await page.goto('/')
  const copied = await handOver(page, small())
  await box(page).evaluate((element, clipboardData) => {
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  }, copied)
  await expect(summary(page)).toContainText('2 sections')
})

test('a file never replaces what you wrote yourself', async ({ page }) => {
  await page.goto('/')
  await box(page).fill('My own words, which took me an hour.')
  await page.dispatchEvent('h1', 'drop', { dataTransfer: await handOver(page, small()) })
  await expect(summary(page)).toHaveText('There is already text in the box. Clear it first, then add your file.')
  await expect(box(page)).toHaveValue('My own words, which took me an hour.')
  await page.getByRole('button', { name: 'Clear' }).click()
  await choose(page, 'plan.pdf', small())
  await expect(summary(page)).toContainText('2 sections')

  // What they paste over it is theirs again, and not a PDF.
  await box(page).fill('')
  await box(page).fill('My own words again.')
  await expect(summary(page)).toHaveText('1 section, less than a minute to read.')
})

test('we say plainly what we can’t read, and leave the box empty', async ({ page }) => {
  await page.goto('/')
  const long = makePdf(Array.from({ length: 30 }, () => lines(60, Array.from({ length: 52 }, () => TEXT.slice(0, 160)), { size: 5 })))
  const cases: [string, Buffer, string, string][] = [
    ['locked.pdf', Buffer.from(makePdf([lines(80, ['Secret'])], { locked: true })), 'application/pdf', 'This PDF needs a password, so we can’t read it. Open it, copy everything, and paste it here.'],
    ['scan.pdf', Buffer.from(makePdf([[], []])), 'application/pdf', 'This PDF has no text in it, only pictures of its pages, like a scan. We can’t read those.'],
    ['long.pdf', Buffer.from(long), 'application/pdf', 'This PDF has 30 pages, and that is too long. We take up to 100,000 characters, about 40 pages. Send it in parts.'],
    ['broken.pdf', Buffer.from('%PDF-1.7 and then nothing'), 'application/pdf', 'We can’t read this PDF. Open it, copy everything, and paste it here.'],
    ['plan.docx', Buffer.from('PK'), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'We can’t read Word files. Open it, copy everything, and paste it here.'],
    ['photo.png', Buffer.from('PNG'), 'image/png', 'We can only read PDF and text files.'],
  ]
  for (const [name, buffer, type, words] of cases) {
    await page.dispatchEvent('h1', 'drop', { dataTransfer: await handOver(page, buffer, name, type) })
    await expect(summary(page)).toHaveText(words)
    await expect(box(page)).toHaveValue('')
  }
  await choose(page, 'plan.md', Buffer.from('## Why\r\n\r\nIt is slow.\r\n\r\n## Cost\r\n\r\n40 dollars.'), 'text/markdown')
  await expect(summary(page)).toHaveText('2 sections, less than a minute to read.')
  // A file from Windows ends its lines another way. It is still our text, so the next file can take its place.
  await page.dispatchEvent('h1', 'drop', { dataTransfer: await handOver(page, small()) })
  await expect(summary(page)).toContainText('Only the words came out of your PDF')
})
