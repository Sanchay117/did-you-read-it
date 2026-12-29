import { describe, expect, it } from 'vitest'
import { askPart, cleanName, readAskPart, sayAsked } from '../src/ask.ts'

describe('the link that asks someone to read it first', () => {
  it('brings the name back exactly', () => {
    for (const name of ['Priya', 'प्रिया शर्मा', 'Zoë O’Neil-Smith Jr.', '100% & #1 = me?', '👩‍💻 Ana', '*Li_*']) {
      expect(readAskPart(askPart(name))).toBe(name)
    }
  })

  it('has no sign in it that a chat app would drop or turn into something else', () => {
    expect(askPart('J. (*Li_*)!')).toMatch(/^asked-by=[A-Za-z0-9%]+$/)
  })

  it('says it the way we promised', () => {
    expect(sayAsked('Priya')).toBe('Priya asked you to read this here before you send it.')
  })

  it('keeps a name to one short line, with nothing that turns text around', () => {
    expect(cleanName('  Priya\n\n of\tSales ')).toBe('Priya of Sales')
    expect(cleanName('Pri\u202Eya\u2066')).toBe('Priya')
    expect([...cleanName('👍'.repeat(90))]).toHaveLength(40)
    expect(readAskPart(`asked-by=${'x'.repeat(5000)}`)).toHaveLength(40)
  })

  it('is no such link when the name is missing or broken', () => {
    for (const part of ['', 'sample', 'read', 'asked-by=', 'asked-by=%20%0A', 'asked-by=%E0%A4%A']) {
      expect(readAskPart(part)).toBeNull()
    }
  })
})
