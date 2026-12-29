/** Keyboard only, screen readers, and small screens. */
import AxeBuilder from '@axe-core/playwright'
import { expect, type Page } from '@playwright/test'
import { expectNoSidewaysScroll, getLink, paste, PLAN, section, seeResult, startOnChange, startReading, test } from './help.ts'
import { CHANGE, LONG } from './real-change.ts'

async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([])
}

/** Presses Tab until something with this name has the focus. */
async function tabTo(page: Page, name: string | RegExp, role: 'button' | 'link' | 'textbox' = 'button') {
  const target = page.getByRole(role, { name }).first()
  for (let i = 0; i < 40; i++) {
    if (await target.evaluate((element) => element === document.activeElement).catch(() => false)) return
    await page.keyboard.press('Tab')
  }
  throw new Error(`Tab never reached ${name}`)
}

test('all screens pass the accessibility check and never scroll sideways', async ({ page }) => {
  const check = async () => { await expectAccessible(page); await expectNoSidewaysScroll(page) }
  await page.goto('/')
  await check()
  await page.goto('/example')
  await page.getByRole('button', { name: 'Open all sections' }).click()
  await check()
  await startReading(page)
  await section(page, 'Details').click()
  await check()
  await seeResult(page)
  await check()
  await page.getByRole('button', { name: /Cut what|Next: get the link/ }).click()
  await page.waitForTimeout(800)
  await check()
  const link = await getLink(page)
  await check()
  await page.goto('/')
  await check()
  await page.goto(link)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Team plan')
  await check()
})

test('the screens for a code change pass it too', async ({ page }) => {
  const check = async () => { await expectAccessible(page); await expectNoSidewaysScroll(page) }
  await page.goto('/example-code')
  await page.locator('.files-note').getByRole('button').first().click()
  await page.getByText('2 more files aren’t counted:').click()
  await check()
  await paste(page, CHANGE)
  await expect(page.getByText('This is a code change:')).toBeVisible()
  await check()
  await page.getByRole('button', { name: 'Start reading' }).click()
  await expect(page.getByText('There are 6 hidden characters in here.')).toBeVisible()
  await check()
  await section(page, 'windows.txt').click()
  await check()
  await seeResult(page)
  await check()
  await page.getByRole('button', { name: 'Tell them what I didn’t open' }).click()
  await check()
  const link = await getLink(page)
  await check()
  await page.goto(link)
  await page.getByRole('button', { name: 'Open all files' }).click()
  await page.getByText('4 more files aren’t counted:').click()
  await check()
})

test('your time stays in view, and never covers the section you open', async ({ page }) => {
  await startReading(page)
  await section(page, 'Details').click()
  await page.evaluate(() => scrollBy(0, 1200))
  await expect(page.getByRole('timer')).toBeInViewport()
  await section(page, 'Why').click()
  const line = (await section(page, 'Why').boundingBox())!
  const slip = (await page.locator('.slip').boundingBox())!
  const sideBySide = slip.x >= line.x + line.width
  if (!sideBySide) expect(line.y).toBeGreaterThanOrEqual(slip.y + slip.height - 1)
})

test('everything works with only a keyboard', async ({ page, isMobile }) => {
  test.skip(isMobile, 'phones have no Tab key')
  await page.goto('/')
  await tabTo(page, 'Paste your document', 'textbox')
  await page.keyboard.insertText(PLAN)
  await tabTo(page, 'Start reading')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  await tabTo(page, 'Next: Cost')
  await page.keyboard.press('Enter')
  await expect(section(page, 'Cost')).toBeFocused()
  await tabTo(page, 'Next: Details')
  await page.keyboard.press('Space')
  await expect(section(page, 'Details')).toBeFocused()
  await page.waitForTimeout(500)
  await page.keyboard.press('Shift+Tab')
  await tabTo(page, /See my result/)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  await tabTo(page, 'Cut what I didn’t read')
  await page.keyboard.press('Enter')
  await tabTo(page, 'Get the link')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Your link is ready.' })).toBeFocused()
  await tabTo(page, 'Copy link')
})

test('a code change works with only a keyboard too', async ({ page, isMobile }) => {
  test.skip(isMobile, 'phones have no Tab key')
  await paste(page, CHANGE)
  await tabTo(page, 'Treat it as a document')
  await tabTo(page, 'Start reading')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  await tabTo(page, 'Next: src/auth.ts')
  await page.keyboard.press('Enter')
  await expect(section(page, 'src/auth.ts')).toBeFocused()
  await tabTo(page, /See my result/)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  await tabTo(page, 'Tell them what I didn’t open')
  await page.keyboard.press('Enter')
  await tabTo(page, 'Take it out')
  await tabTo(page, 'Get the link')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Your link is ready.' })).toBeFocused()
  await tabTo(page, 'Copy the link and the note')
  await page.goto(await page.getByLabel('Your link').inputValue())
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('access level.ts and 3 more files')
  await tabTo(page, 'windows.txt')
  await page.keyboard.press('Enter')
  await expect(section(page, 'windows.txt 1 added')).toBeFocused()
  await expect(section(page, 'windows.txt 1 added')).toHaveAttribute('aria-expanded', 'true')
})

const SCREENS = [[320, 568], [375, 553], [768, 1024], [1080, 700], [1920, 1080]] as const
for (const [width, height] of SCREENS) {
  test(`code fits a ${width} by ${height} screen, with the longest names and lines`, async ({ page, isMobile }) => {
    test.skip(isMobile, 'once is enough')
    await page.setViewportSize({ width, height })
    await page.goto('/example-code')
    await expect(page.getByText('1,707 lines changed in 17 files.')).toBeInViewport()
    await page.getByRole('button', { name: 'Open all files' }).click()
    await expectNoSidewaysScroll(page)
    await startOnChange(page, LONG + CHANGE)
    await expectNoSidewaysScroll(page)
    await expect(page.getByRole('button', { name: 'See my result' }).first()).toBeInViewport()
    await seeResult(page)
    await expectNoSidewaysScroll(page)
  })
}

for (const [width, height] of SCREENS) {
  test(`fits a ${width} by ${height} screen`, async ({ page, isMobile }) => {
    test.skip(isMobile, 'once is enough')
    await page.setViewportSize({ width, height })
    await page.goto('/')
    await expectNoSidewaysScroll(page)
    await expect(page.getByRole('link', { name: 'See the 38-second example' })).toBeInViewport()
    await page.goto('/example')
    await expectNoSidewaysScroll(page)
    await expect(page.getByText('It will take you about 22 minutes.')).toBeInViewport()
    await startReading(page)
    await expectNoSidewaysScroll(page)
    await expect(page.getByRole('button', { name: 'See my result' })).toBeInViewport()
  })
}
