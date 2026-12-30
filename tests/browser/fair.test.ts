/** Hard to fake, and fair to the person being timed. */
import { expect } from '@playwright/test'
import { getLink, PLAN, secondsIn, section, seeResult, startReading, test } from './help.ts'

test('scrolling to the bottom gives time to the open section only', async ({ page }) => {
  await startReading(page)
  await page.mouse.move(200, 300)
  for (let i = 0; i < 5; i++) await page.evaluate(() => scrollBy(0, 2000))
  await seeResult(page)
  await expect(page.locator('.slip')).toContainText('2 of 3 sections were never opened.')
})

test('another tab stops the clock', async ({ page }) => {
  await startReading(page)
  await page.waitForTimeout(1500)
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  const before = await secondsIn(page)
  await page.waitForTimeout(3000)
  expect(await secondsIn(page)).toBe(before)
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.waitForTimeout(1500)
  expect(await secondsIn(page)).toBeGreaterThan(before)
})

test('changing the saved time in the browser doesn’t work: our server’s clock decides', async ({ page, context }) => {
  await startReading(page)
  await page.waitForTimeout(1000)
  await seeResult(page)
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('dyri.draft')!).id)
  await page.evaluate(() => {
    const draft = JSON.parse(localStorage.getItem('dyri.draft')!)
    draft.spent = [600_000, 600_000, 600_000]
    draft.notedAt -= 3_600_000 // and pretend we started an hour ago
    localStorage.setItem('dyri.draft', JSON.stringify(draft))
  })
  await page.reload()
  await expect(page.locator('.slip')).toContainText('You spent 30 minutes on this.')
  await page.getByRole('button', { name: 'Get the link' }).click()
  await expect(page.getByRole('alert')).toContainText('Our server’s clock doesn’t agree with this time, so nothing was sent. Try again in a minute, or leave the time out.')
  await page.getByLabel('Leave the time out').check()
  const link = await getLink(page)
  const reader = await context.newPage()
  await reader.goto(link)
  await expect(reader.locator('.slip')).toContainText('No time is shown here.')
})

test('when our server hears about a read too late, the time is left out and the sender knows why', async ({ page }) => {
  await startReading(page)
  await seeResult(page)
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('dyri.draft')!).id)
  await page.evaluate(() => {
    const draft = JSON.parse(localStorage.getItem('dyri.draft')!)
    draft.spent = [60_000, 60_000, 60_000] // three minutes of reading before our server's first answer
    localStorage.setItem('dyri.draft', JSON.stringify(draft))
  })
  await page.reload()
  await expect(page.locator('.slip')).toContainText('No time will be shown.')
  await expect(page.getByText('maybe because you were offline')).toBeVisible()
  await expect(page.getByLabel('Leave the time out')).toHaveCount(0)
  await getLink(page)
})

test('swapping the text after reading is noticed, and then no time is shown', async ({ page, context }) => {
  await startReading(page)
  await page.waitForTimeout(1500)
  await seeResult(page)
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('dyri.draft')!).id)
  await page.evaluate(() => {
    const draft = JSON.parse(localStorage.getItem('dyri.draft')!)
    draft.sections[1].text = 'It costs 4,000 dollars a month.'
    localStorage.setItem('dyri.draft', JSON.stringify(draft))
  })
  await page.reload()
  await page.getByRole('button', { name: 'Next, without a note' }).click()
  const link = await getLink(page)
  const reader = await context.newPage()
  await reader.goto(link)
  await expect(reader.getByText('This text is not the one they opened at the start, so we don’t show a time.')).toBeVisible()
  await expect(reader.locator('.slip')).toContainText('No time is shown here.')
})

test('pasted code is shown as text and never runs', async ({ page, context }) => {
  const nasty = [
    '# <img src=x onerror="window.hacked=1">', '', '## <script>window.hacked=1</script>', '',
    '[click me](javascript:alert(1)) and [our site](https://example.com) and https://example.org', '',
    '<iframe src="https://example.com"></iframe> <a href="https://example.com">x</a>', '', '## Two', '', 'Fine.',
  ].join('\n')
  await startReading(page, nasty)
  await seeResult(page)
  await page.getByRole('button', { name: /^Next/ }).or(page.getByRole('button', { name: 'Get the link' })).first().click()
  const link = await getLink(page).catch(async () => page.getByLabel('Your link').inputValue())
  const reader = await context.newPage()
  await reader.goto(link)
  await reader.getByRole('button', { name: 'Open all sections' }).click()
  await expect(reader.getByText('click me (javascript:alert(1)) and our site (https://example.com) and https://example.org')).toBeVisible()
  await expect(reader.getByText('<iframe src="https://example.com"></iframe>')).toBeVisible()
  await expect(reader.locator('article a, article img, article iframe, article script')).toHaveCount(0)
  expect(await reader.evaluate(() => 'hacked' in window)).toBe(false)
  expect(await page.evaluate(() => 'hacked' in window)).toBe(false)
})

test('when our server is down, reading still works and we say so', async ({ page }) => {
  await page.route('**/rest/**', (route) => route.abort())
  await startReading(page)
  await page.waitForTimeout(1500)
  await seeResult(page)
  await page.getByRole('button', { name: 'Tell them what I didn’t open' }).click()
  await expect(page.getByText('We can’t reach our server, so there is no link yet. Your read is saved in this browser.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Get the link' })).toHaveCount(0)
  await page.unroute('**/rest/**')
  await page.getByRole('button', { name: 'Try again' }).click()
  await getLink(page)
})

test('formatted text from Word or a web page keeps its headings', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('textbox').evaluate((area) => {
    const data = new DataTransfer()
    data.setData('text/plain', 'Plan\nWhy\nBecause it is slow today and people wait\nCost\nForty\nTotal')
    data.setData('text/html', `<h1>Plan</h1><h2>Why</h2><p>Because it is <b>slow</b> today<br>and people wait</p>
      <h2>Cost</h2><ul><li>Forty</li><li>Fifty</li></ul><table><tr><th>Item</th><th>Cost</th></tr><tr><td>Total</td><td>90</td></tr></table>
      <img src="https://example.com/spy.gif"><script>window.hacked=1</script>`)
    area.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await expect(page.getByRole('textbox')).toHaveValue(
    '# Plan\n\n## Why\n\nBecause it is slow today\nand people wait\n\n## Cost\n\n- Forty\n- Fifty\n\n| Item | Cost |\n| --- | --- |\n| Total | 90 |',
  )
  await expect(page.getByText('2 sections')).toBeVisible()
  expect(await page.evaluate(() => 'hacked' in window)).toBe(false)
})

test('the clock stops when nothing moves for a long time, and says so', async ({ page }) => {
  await page.clock.install()
  await page.goto('/')
  await page.getByRole('textbox').fill(PLAN)
  await page.getByRole('button', { name: 'Start reading' }).click()
  for (let i = 0; i < 90; i++) await page.clock.runFor(500)
  await expect(page.getByText('The clock stopped, because nothing moved for a while.')).toBeVisible()
  expect(await secondsIn(page)).toBeLessThanOrEqual(31)
  await section(page, 'Why').press('Tab')
  await page.clock.runFor(2000)
  await expect(page.getByText('The clock stopped')).toHaveCount(0)
})
