import { describe, expect, test } from 'vitest'
import { clean, splitDocument, toBlocks, wordsIn } from '../src/split.ts'

const lorem = (words: number) =>
  Array.from({ length: Math.ceil(words / 10) }, (_, i) => `This is sentence number ${i + 1} and it says nothing new.`).join(' ')
const headingsOf = (text: string) => splitDocument(text).sections.map((section) => section.heading)

describe('finding the sections people already wrote', () => {
  test('a chat answer with ## headings', () => {
    const doc = splitDocument(`# Q1 plan\n\n## Summary\n\n${lorem(30)}\n\n### Detail\n\n${lorem(20)}\n\n## Budget\n\n- Tools: $400\n- People: $900\n\n## Next steps\n\n1. Book a room\n2. Tell the team`)
    expect(doc.title).toBe('Q1 plan')
    expect(doc.sections.map((s) => s.heading)).toEqual(['Summary', 'Budget', 'Next steps'])
    expect(doc.sections[0]!.text).toContain('### Detail')
  })

  test('only small headings, and no title', () => {
    const doc = splitDocument(`### One\n${lorem(30)}\n### Two\n${lorem(30)}`)
    expect(doc.sections.map((s) => s.heading)).toEqual(['One', 'Two'])
    expect(doc.title).toBe('One')
  })

  test('numbered headings, with a numbered list inside', () => {
    const text = `Onboarding plan\n\n1. Background\n\n${lorem(40)}\n\n2. What we do\n\n${lorem(20)}\n\n1. First thing\n2. Second thing\n3. Third thing\n\n3. Risks\n\n${lorem(40)}`
    expect(splitDocument(text).title).toBe('Onboarding plan')
    expect(headingsOf(text)).toEqual(['1. Background', '2. What we do', '3. Risks'])
  })

  test('headings as plain short lines, the way a document pastes', () => {
    const text = `Customer onboarding plan\nExecutive summary\n${lorem(40)}\nBackground and context\n${lorem(40)}\n${lorem(30)}\nBudget\n${lorem(25)}`
    expect(headingsOf(text)).toEqual(['Executive summary', 'Background and context', 'Budget'])
    expect(splitDocument(text).title).toBe('Customer onboarding plan')
  })

  test('bold lines and capital lines', () => {
    expect(headingsOf(`**Why now**\n\n${lorem(30)}\n\n**What it costs**\n\n${lorem(30)}`)).toEqual(['Why now', 'What it costs'])
    expect(headingsOf(`BACKGROUND\n\n${lorem(30)}\n\nNEXT STEPS\n\n${lorem(30)}`)).toEqual(['BACKGROUND', 'NEXT STEPS'])
  })

  test('"TL;DR" is a heading like the plain ones around it', () => {
    const text = `Moving the billing job\n\nTL;DR\n\n${lorem(40)}\n\nCurrent state\n\n${lorem(40)}\n\nNext steps\n\n${lorem(40)}`
    const doc = splitDocument(text)
    expect(doc.title).toBe('Moving the billing job')
    expect(doc.sections.map((s) => s.heading)).toEqual(['TL;DR', 'Current state', 'Next steps'])
    expect(doc.sections[0]!.text).not.toContain('TL;DR')
    // Two short words in capitals don't mean that all its headings are.
    expect(headingsOf(text.replace('Next steps', 'KPIS'))).toEqual(['TL;DR', 'Current state', 'KPIS'])
    expect(headingsOf(text.replace('TL;DR', 'SUMMARY'))).toEqual(['SUMMARY', 'Current state', 'Next steps'])
  })

  test('small headings under capital ones stay in their section', () => {
    const text = `BACKGROUND\n\nWhy now\n\n${lorem(30)}\n\nWho asked\n\n${lorem(30)}\n\nCOST\n\n${lorem(30)}\n\nNEXT STEPS\n\n${lorem(30)}`
    expect(headingsOf(text)).toEqual(['BACKGROUND', 'COST', 'NEXT STEPS'])
  })

  test('underlined headings', () => {
    expect(headingsOf(`Plan\n====\n\nWhy\n---\n${lorem(30)}\n\nHow\n---\n${lorem(30)}`)).toEqual(['Why', 'How'])
  })

  test('a heading with nothing under it joins the next one', () => {
    expect(headingsOf(`## Why\n\n${lorem(30)}\n\n## Part A\n\n## Costs\n\n${lorem(30)}\n\n## Dates\n\n${lorem(30)}`)).toEqual(['Why', 'Part A: Costs', 'Dates'])
    expect(headingsOf(`1. Money\n\n1.1 Costs\n\n${lorem(30)}\n\n1.2 Savings\n\n${lorem(30)}`)).toEqual(['1. Money: 1.1 Costs', '1.2 Savings'])
  })

  test('hash signs inside code are not headings', () => {
    const text = `## Set up\n\n\`\`\`\n# install\nnpm ci\n## run\n\`\`\`\n\n${lorem(20)}\n\n## Test\n\n${lorem(20)}`
    expect(headingsOf(text)).toEqual(['Set up', 'Test'])
  })

  test('a title of the chatbot above the title of the document', () => {
    const doc = splitDocument(`# Plan for the shop\n\nI'll write a plan for you.\n\n# SHOP PLAN\n\n## Goals\n\n${lorem(60)}\n\n## Costs\n\n${lorem(60)}\n\n### Rent\n\n${lorem(30)}\n\n## Dates\n\n${lorem(60)}`)
    expect(doc.title).toBe('Plan for the shop')
    expect(doc.sections.map((s) => s.heading)).toEqual(['Plan for the shop', 'SHOP PLAN: Goals', 'Costs', 'Dates'])
    expect(doc.sections[2]!.text).toContain('### Rent')
  })

  test('chapters with smaller headings in them stay chapters', () => {
    const chapter = (name: string) => `# ${name}\n\n## Why\n\n${lorem(40)}\n\n## How\n\n${lorem(40)}\n\n## When\n\n${lorem(40)}`
    expect(headingsOf(['Hiring', 'Training', 'Pay'].map(chapter).join('\n\n'))).toEqual(['Hiring', 'Training', 'Pay'])
  })

  test('a whole document in one block of code, with or without blocks of its own', () => {
    const inside = (code: string) => `Here is your plan:\n\n\`\`\`markdown\n# Plan\n\n## Set up\n\n${lorem(30)}\n\n${code}## Test\n\n${lorem(30)}\n\n## Undo\n\n${lorem(30)}\n\`\`\`\n\nWant me to change anything?`
    for (const text of [inside(''), inside('```\nnpm ci\n```\n\n```\nnpm test\n```\n\n')]) {
      expect(splitDocument(text).title).toBe('Plan')
      expect(headingsOf(text)).toEqual(['Set up', 'Test', 'Undo'])
    }
  })

  test('what the chatbot says before it begins is not the title', () => {
    const opener = 'Sure! Here\'s a proposal you can share with your team:'
    const parts = (mark: (name: string) => string) => ['Overview', 'Cost', 'Risks'].map((name) => `${mark(name)}\n\n${lorem(30)}`).join('\n\n')
    for (const text of [
      `${opener}\n\n**Moving the orders**\n\n${parts((name) => `**${name}**`)}`,
      `${opener}\n\n# Moving the orders\n\n${parts((name) => `## ${name}`)}`,
      `${opener}\n\n## Moving the orders\n\n${parts((name) => `## ${name}`)}`,
    ]) {
      const { title, sections } = splitDocument(text)
      expect(title).toBe('Moving the orders')
      expect(sections.map(({ heading }) => heading)).toEqual(['Overview', 'Cost', 'Risks'])
      expect(sections[0]!.text).toMatch(/^Sure! Here's a proposal/)
    }
    expect(splitDocument(`${opener}\n\nWe move the orders in May.\n\n${lorem(40)}`).title).toBe('We move the orders in May.')
    // People begin like this too, and then it says best what it is.
    expect(splitDocument(`Here's the plan for next week:\n\nWe move the orders in May.\n\n${lorem(40)}`).title).toBe('Here\'s the plan for next week')
    // A long introduction belongs to the document, so the heading after it is not the title of everything.
    expect(splitDocument(`We begin in May. ${lorem(90)}\n\n# Moving the orders\n\n${parts((name) => `## ${name}`)}`).title).toBe('We begin in May. This is sentence…')
  })

  test('a heading with nothing under it is only the title when it is the only one', () => {
    const { title, sections } = splitDocument(`**Team plan**\n\n**Why**\n\n${lorem(30)}\n\n**How**\n\n${lorem(30)}`)
    expect([title, ...sections.map(({ heading }) => heading)]).toEqual(['Team plan', 'Why', 'How'])
    const part = (name: string) => `**${name}**\n\n**Why**\n\n${lorem(30)}\n\n**How**\n\n${lorem(30)}`
    expect(headingsOf(`${part('Part one')}\n\n${part('Part two')}`)).toEqual(['Part one: Why', 'How', 'Part two: Why', 'How'])
  })

  test('text before the first heading is kept', () => {
    const doc = splitDocument(`Hi team, please read this before Friday.\n\n## One\n\n${lorem(30)}\n\n## Two\n\n${lorem(30)}`)
    expect(doc.sections[0]!.text).toContain('before Friday')
    const long = splitDocument(`${lorem(60)}\n\n## One\n\n${lorem(30)}\n\n## Two\n\n${lorem(30)}`)
    expect(long.sections).toHaveLength(3)
  })
})

describe('text with no headings', () => {
  test('an email is cut at its paragraphs and named by its first words', () => {
    const text = Array.from({ length: 8 }, (_, i) => `Paragraph ${i + 1} starts here. ${lorem(90)}`).join('\n\n')
    const { sections } = splitDocument(text)
    expect(sections.length).toBeGreaterThan(2)
    expect(sections.length).toBeLessThan(9)
    expect(sections[0]!.heading).toMatch(/^Paragraph 1 starts here/)
  })

  test('a line that becomes the name of its section is not said twice', () => {
    const [first] = splitDocument(`Summary:\n\n${lorem(40)}\n\n## One\n\n${lorem(30)}\n\n## Two\n\n${lorem(30)}`).sections
    expect(first!.heading).toBe('Summary')
    expect(first!.text).toMatch(/^This is sentence number 1 /)
    // A list, a table or code keeps its first line, because it is part of what is there.
    for (const start of ['- Buy milk\n- Buy eggs', '- Buy milk\n\n- Buy eggs', '| Item |\n|---|\n| Desk |', '```\nnpm ci\n```', '> They said so.']) {
      expect(splitDocument(`${start}\n\n${lorem(60)}`).sections[0]!.text).toContain(start)
    }
  })

  test('a very long section is cut at its own smaller headings', () => {
    const doc = splitDocument(`## Results\n\n${lorem(40)}\n\n### Price\n\n${lorem(700)}\n\n### Delivery\n\n${lorem(700)}\n\n## Next steps\n\n${lorem(30)}`)
    expect(doc.sections.map((s) => s.heading)).toEqual(['Results', 'Results: Price', 'Results: Delivery', 'Next steps'])
  })

  test('one giant paragraph is cut at its sentences', () => {
    const { sections } = splitDocument(lorem(1500))
    expect(sections.length).toBeGreaterThan(4)
    for (const section of sections) expect(section.text).toMatch(/\.$/)
  })

  test('a sign-off is not a heading', () => {
    expect(splitDocument(`Hello Sam,\n\n${lorem(60)}\n\nBest regards\n\nAlex`).sections).toHaveLength(1)
  })

  test('a short note is one section', () => {
    expect(splitDocument('Lunch is at one today, in the big room.').sections).toHaveLength(1)
  })
})

describe('nothing gets lost or invented', () => {
  test.each([
    ['headings', `# T\n\n## A\n\n${lorem(200)}\n\n## B\n\n${lorem(300)}\n\n## C\n\n${lorem(100)}`],
    ['no headings', Array.from({ length: 12 }, () => lorem(120)).join('\n\n')],
    ['one very long section', `## A\n\n${Array.from({ length: 30 }, () => lorem(110)).join('\n\n')}\n\n## B\n\n${lorem(20)}`],
    ['a wall of text', lorem(2500)],
  ])('%s: every sentence is still there, once, in order', (_, text) => {
    const sentences = (s: string) => s.match(/This is sentence number \d+/g) ?? []
    const { sections } = splitDocument(text)
    expect(sentences(sections.map((s) => s.text).join('\n'))).toEqual(sentences(text))
  })

  test('never more than 60 sections, and never an empty one', () => {
    const many = Array.from({ length: 150 }, (_, i) => `## Heading ${i}\n\nA line about ${i}.`).join('\n\n')
    const { sections } = splitDocument(many)
    expect(sections.length).toBeLessThanOrEqual(60)
    expect(sections.map((s) => s.text).join(' ')).toContain('A line about 149.')
    for (const section of sections) expect(wordsIn(section)).toBeGreaterThan(0)
  })

  test('nothing in, nothing out', () => {
    expect(splitDocument('  \n\n ').sections).toEqual([])
  })
})

describe('pasted text is only text', () => {
  test('hidden and direction-changing characters are removed', () => {
    expect(clean('pay\u200bment \u202egnp.exe\u202c a\u00a0b')).toBe('payment gnp.exe a b')
  })

  test('links become words and an address', () => {
    expect(toBlocks('See [the plan](https://example.com/a) and ![logo](x.png).')).toEqual([
      { kind: 'paragraph', text: 'See the plan (https://example.com/a) and logo (x.png).' },
    ])
  })

  test('tags stay visible as text', () => {
    expect(toBlocks('<img src=x onerror=alert(1)>')).toEqual([{ kind: 'paragraph', text: '<img src=x onerror=alert(1)>' }])
  })

  test('lists, tables, quotes and code are recognised', () => {
    const blocks = toBlocks('### Costs\n- a\n- b\n\n1. one\n\n2. two\n\n| Item | Cost |\n|---|---|\n| Desk | 5 |\n\n> said so\n\n```\nx = 1\n\ny = 2\n```\n\nLast line')
    expect(blocks).toEqual([
      { kind: 'heading', text: 'Costs' },
      { kind: 'list', from: null, items: ['a', 'b'] },
      { kind: 'list', from: 1, items: ['one', 'two'] },
      { kind: 'table', rows: [['Item', 'Cost'], ['Desk', '5']] },
      { kind: 'quote', text: 'said so' },
      { kind: 'code', text: 'x = 1\n\ny = 2' },
      { kind: 'paragraph', text: 'Last line' },
    ])
  })
})
