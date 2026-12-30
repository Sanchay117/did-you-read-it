/**
 * "Left in by mistake?" on 225 papers that people wrote: npx vitest run tests/left-in/papers.test.ts
 * It reads them from GOV.UK, so it isn't part of `npm test`. It takes about half a minute.
 */
import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { findLeftIn } from '../../src/left-in.ts'
import { MOST_CHARACTERS, splitDocument } from '../../src/split.ts'

const toText = (html: string) => html
  .replace(/<(script|style)[\s\S]*?<\/\1>/g, '')
  .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/g, (_, level, words) => `\n\n${'#'.repeat(level)} ${words.replace(/<[^>]+>/g, '').trim()}\n\n`)
  .replace(/<\/t[dh]>\s*<t[dh][^>]*>/g, ' | ').replace(/<tr[^>]*>/g, '\n| ').replace(/<\/tr>/g, ' |')
  .replace(/<li[^>]*>/g, '\n- ').replace(/<\/(p|div|ul|ol|table)>/g, '\n\n').replace(/<br\s*\/?>/g, '\n')
  .replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;|&rsquo;/g, '’').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
  .replace(/\n{3,}/g, '\n\n').trim()

test('three false alarms in 225 papers', { timeout: 180_000 }, async () => {
  const links = readFileSync(new URL('papers.txt', import.meta.url), 'utf8').trim().split('\n')
  const found: string[] = []
  let words = 0
  const waiting = [...links]
  await Promise.all(Array.from({ length: 10 }, async () => {
    for (let link; (link = waiting.shift());) {
      const answer = await fetch(link.replace('www.gov.uk/', 'www.gov.uk/api/content/'))
      const paper = await answer.json() as { public_updated_at: string; details: { body: string } }
      expect(paper.public_updated_at < '2022-11-30', link).toBe(true)
      const text = toText(paper.details.body).slice(0, MOST_CHARACTERS)
      words += text.split(/\s+/).length
      found.push(...findLeftIn(splitDocument(text)).flatMap((line) => line.found))
    }
  }))
  console.log(`${links.length} papers, ${words.toLocaleString('en')} words`)
  expect(found.sort()).toEqual(['[organisation]', '[originally in error: ‘Defintions’]', '[region]'])
})
