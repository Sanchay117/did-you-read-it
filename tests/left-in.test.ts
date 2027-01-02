import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { cutAt, findLeftIn, placeIn } from '../src/left-in.ts'
import { replyFor, sayPlace } from '../src/message.ts'
import { splitDocument, wordsIn } from '../src/split.ts'
import { ASKS } from './left-in/asks.ts'

/** A line in the middle of an ordinary document with headings. */
const within = (line: string) => `# Plan\n\n## Why\n\nWe lose two hours a week.\n\n## How\n\n${line}\n\n## When\n\nWe start on Monday.`
const found = (text: string) => findLeftIn(splitDocument(text)).flatMap((line) => line.found)

describe('blanks that nobody filled in', () => {
  test.each([
    ['Prepared by: [Your Name]', '[Your Name]'],
    ['Contact: [Name, Title, Email, Phone]', '[Name, Title, Email, Phone]'],
    ['We start on [Date] with the first group.', '[Date]'],
    ['It runs from [Start Date] to [End Date].', '[End Date]'],
    ['The [Project Name] team meets weekly.', '[Project Name]'],
    ['**Owner:** [HR / People Operations]', '[HR / People Operations]'],
    ['The backlog grew by [X]% this year.', '[X]%'],
    ['The total cost is $[amount] a year.', '$[amount]'],
    ['It pays for itself in [X] months.', '[X]'],
    ['It takes [X-Y weeks].', '[X-Y weeks]'],
    ['The budget is $XX,XXX for the year.', '$XX,XXX'],
    ['We expect XX% more sign-ups.', 'XX%'],
    ['It starts in Q2 20XX.', '20XX'],
    ['It takes XX days.', 'XX'],
    ['Last month we repaired XX orders by hand.', 'XX'],
    ['We answer within XX business days.', 'XX'],
    ['| Platform | [e.g., WordPress, custom] |\n|---|---|\n| Pages | [#] |', '[e.g., WordPress, custom]'],
    ['- [Insert detailed comparison of the top 3 vendors]', '[Insert detailed comparison of the top 3 vendors]'],
    ['- [Lost orders, revenue, support tickets]', '[Lost orders, revenue, support tickets]'],
    ['Dear {{first_name}},', '{{first_name}}'],
    ['Dear <insert name>,', '<insert name>'],
    ['Dear <<Client Name>>,', '<<Client Name>>'],
    ['Sales went up. (Source: add the real survey here.)', '(Source: add the real survey here.)'],
    ['Venue: TBD', 'TBD'],
    ['Lorem ipsum dolor sit amet.', 'Lorem ipsum'],
    ['As shown in Error! Reference source not found.', 'Error! Reference source not found'],
    ['The total is #REF! for the year.', '#REF!'],
  ])('%s', (line, blank) => {
    expect(found(within(line))).toContain(blank)
  })
})

describe('a form that nobody filled in', () => {
  const form = 'Owner: [Name]\nStart: [Date]\nBudget: $[Amount]'
  const line = 'We work with [Partner A] on [a joint offering] [1]. Status: [Done]'

  test('has three different blanks, and then everything else in brackets is one too', () => {
    expect(found(within(`${form}\n${line}`))).toEqual(['[Name]', '[Date]', '$[Amount]', '[Partner A]', '[a joint offering]'])
  })

  test('with two of them, or the same one three times, we only take what we are sure of', () => {
    expect(found(within(`Owner: [Name]\nStart: [Date]\n${line}`))).toEqual(['[Name]', '[Date]'])
    expect(found(within(`Owner: [Name]\nBuyer: [Name]\nSeller: [Name]\n${line}`))).toEqual(['[Name]'])
  })
})

/** The answers are what the AI wrote, word for word. How we did this is in tests/left-in/README.md. */
describe('24 documents that we asked an AI for', () => {
  const left = (name: string) => findLeftIn(splitDocument(readFileSync(`tests/left-in/answers/${name}.md`, 'utf8')))
  test('three times it asked for details instead, and each of the other 21 has something left in', () => {
    expect(ASKS.map(([name]) => name).filter((name) => !left(name).length)).toEqual(['case-study', 'late-launch', 'checkout'])
  })
})

describe('what a chatbot said to the person who asked', () => {
  test.each([
    'As an AI language model, I can’t predict the future.',
    'As of my last update, I do not have access to your real customer numbers.',
    'Would you like me to expand on any section?',
    'If you’d like, I can turn this into a slide deck.',
    'If you share your real numbers, I can update the report.',
    'I can also save this as a Word document.',
    'Let me know how you’d like to customize this further!',
    'I’ll create a comprehensive project proposal for you.',
    'Certainly! Here is a more detailed version of this section:',
    'Here’s a polished version of your plan:',
    'Rewrite this part so it sounds like a person wrote it:',
    'You didn’t give me a budget, so I’ve made assumptions.',
    'Replace the bracketed items with your details.',
  ])('%s', (line) => {
    expect(found(within(line))).toEqual([line])
  })

  test('only the sentence that was not meant for the reader', () => {
    expect(found(within('Sales are up. If you want, I can add a table. We go on in May.'))).toEqual(['If you want, I can add a table.'])
  })
})

describe('what people write on purpose', () => {
  test.each([
    'He said the plan was “great [sic]” and left.',
    '- [New] You can choose a PDF now.\n- [End of transcript]',
    '“We [the council] will pay for it,” she said. [Applause]',
    'Costs fell by 4% [1], and then rose again [12].',
    'See [the full report](https://example.com/report) for more.',
    '[1]: https://example.com/report',
    '- [ ] Call the bank\n- [x] Pay the rent',
    'Status: [Done]\nPriority: [High]\nReview: [In progress]',
    'The witness [name redacted] did not answer.',
    'Paid in full [emphasis added].',
    'Call `list[index]` and then `items[0]`.',
    'We sold 20 X-ray machines, and the X axis shows the year.',
    'Phase XX was the last one. Chapter XXX is about whales.',
    'The Roman numeral XXII means 22.',
    'Women have XX chromosomes.',
    'We will expand this to three more cities next year.',
    'The todo list is on the wall, and we do it all.',
    'If you want to join us, call the front desk.',
    'I can help on Monday if you like.',
    'We can write to you if you give us your address.',
    'If you give us your new address, we can update the contract.',
    'Would you like to join the team?',
    'Please let me know if you have any questions.',
    'I hope this finds you well.',
    'Our customers use ChatGPT, and some of them told us that it can make mistakes.',
    'Certainly the best year we have had!',
    'Here is the version we agreed on last week.',
    'Expand the table below to see all rows.',
  ])('%s', (line) => {
    expect(found(within(line))).toEqual([])
  })

  test('in an email, an offer is an offer', () => {
    const email = 'Hi Priya,\n\nThe plan is ready. If you’d like, I can turn this into a slide deck.\n\nWould you like me to add a table?\n\nBest,\nSam'
    expect(found(email)).toEqual([])
    expect(found(`${email}\n[Your Name]`)).toEqual(['[Your Name]'])
  })

  test('code is code', () => {
    expect(found(within('```\nhello [name], you have $X\n```'))).toEqual([])
  })
})

describe('the list', () => {
  const plan = '# [Company] plan\n\n## Who\n\nLead: [Name]\n\n## What\n\nCost: $X\n\n## Sign\n\n[Name]\n\n[Name], [Date]'
  const doc = splitDocument(plan)
  const lines = findLeftIn(doc)

  test('says each thing once, where it is first, and in how many more places it is', () => {
    expect(lines.map((line) => [sayPlace(line, doc.sections).replaceAll('\u00a0', ' '), line.parts.join('')])).toEqual([
      ['The title', '[Company] plan'],
      ['Who, and in 1 more place', 'Lead: [Name]'],
      ['What', 'Cost: $X'],
      ['Sign', '[Name], [Date]'],
    ])
  })

  test('shows the words around it, cut short', () => {
    const long = `${'before '.repeat(30)}[Your Name] ${'after '.repeat(30)}`
    const [line] = findLeftIn(splitDocument(within(long)))
    expect(line!.parts).toHaveLength(3)
    expect(line!.parts[1]).toBe('[Your Name]')
    expect(line!.parts[0]).toMatch(/^…before .{20,40}before $/)
    expect(line!.parts[2]).toMatch(/^ after .{20,40}after…$/)
  })

  test('a long sentence is cut so that you still see what is wrong with it', () => {
    const sentence = 'Paste a document you got, and you see how long it will take, and what looks left in by mistake, like "[insert current number]" or "As of my last update".'
    const pasted = within(`You can use it on your own, too. ${sentence}`)
    const doc = splitDocument(pasted)
    const lines = findLeftIn(doc)
    expect(lines.map((line) => line.parts.join(''))).toEqual(['…looks left in by mistake, like "[insert current number]" or "As of my last update".'])
    expect(replyFor(900, lines, doc.sections, 'https://example.com')).toContain('- How: “…by mistake, like "[insert current number]" or "As of my…”')
    // Pressing it still goes to the whole sentence.
    expect(pasted.slice(...placeIn(pasted, lines[0]!)!)).toBe(sentence)
  })

  test.each([0, 40, 85, 99, 130, 400])('after %i characters, both the list and the reply show what the chatbot said', (length) => {
    const said = 'as of my last update'
    const before = 'and so on '.repeat(Math.ceil(length / 10)).slice(0, length).trimEnd()
    const doc = splitDocument(within(`${before} ${said} ${'and then some '.repeat(20)}`.trim()))
    const [line] = findLeftIn(doc)
    expect(line!.parts.join('')).toContain(said)
    expect(line!.parts[1]!.length).toBeLessThanOrEqual(102)
    expect(replyFor(900, [line!], doc.sections, 'https://example.com')).toContain(said)
  })

  test('finds the place in the text as it was pasted', () => {
    const pasted = within('| **Owner** | [Name] |\n|---|---|\n| Cost | **$X** |\n\n**Note:** I don’t have details about your company, so **these numbers** are examples.')
    const at = findLeftIn(splitDocument(pasted)).map((line) => pasted.slice(...placeIn(pasted, line)!))
    expect(at).toEqual(['[Name]', '$X', 'I don’t have details about your company, so **these numbers** are examples.'])
  })

  test('marks it in the text', () => {
    const marks = cutAt(lines)!
    expect('Lead: [Name] costs $X.'.split(marks)).toEqual(['Lead: ', '[Name]', ' costs ', '$X', '.'])
    expect(cutAt([])).toBeNull()
  })

  test('the longest text we take is quick, whatever is in it', () => {
    for (const words of ['[', '[a ', '[Name] ', '| [Name] ', '*a ', '$X,', 'if you want ', '(add ', 'happy to ', '{{a', '```\n']) {
      const document = splitDocument(within(words.repeat(Math.ceil(99_000 / words.length)).slice(0, 99_000)))
      const start = performance.now()
      const all = findLeftIn(document)
      if (all[0]) placeIn(words, all[0])
      expect(performance.now() - start, words).toBeLessThan(2000)
    }
  })
})

describe('our own sample', () => {
  const pasted = readFileSync('src/sample.md', 'utf8')
  const { sections } = splitDocument(pasted)
  const lines = findLeftIn(splitDocument(pasted))

  test('has eight things that a list can find', () => {
    expect(lines.map((line) => [sections[line.section!]!.heading, line.found.join(' '), line.more])).toEqual([
      ['Background and context', 'As of my last update, I do not have access to your real customer numbers, so the figures in this section are typical for the industry.', 0],
      ['Goals for the quarter', '[insert current number]', 1],
      ['Where customers get stuck', '(Source: add the real survey here.)', 0],
      ['The new onboarding steps', 'Expand on this if needed.', 0],
      ['Roles and responsibilities', '[name]', 1],
      ['Training the support team', 'Certainly! Here is a longer and more detailed version of the training section:', 0],
      ['Risks and how we handle them', 'Would you like me to turn this section into a risk table?', 0],
      ['Communication plan', 'Rewrite this part so it sounds like a person wrote it:', 0],
    ])
  })

  test('and three that you only find by reading', () => {
    for (const wrong of ['30 February', '140 percent', 'Tool A, Tool B and Tool C']) {
      expect(pasted).toContain(wrong)
      expect(lines.map((line) => line.parts.join('')).join()).not.toContain(wrong)
    }
  })

  test('the reply is polite, short, and only asks', () => {
    const words = sections.map(wordsIn).reduce((a, b) => a + b)
    expect(replyFor(words, lines, sections, 'https://example.com/#asked-by=Priya')).toBe([
      'Thanks for sending this. Before I read it, could you go through it once more? These look like they were left in by mistake:',
      '',
      '- Background and context: “As of my last update, I do not have access to your real…”',
      '- Goals for the quarter: “[insert current number]”',
      '- Where customers get stuck: “(Source: add the real survey here.)”',
      '- and 5 more',
      '',
      'It would take me about 22 minutes to read. If you read it here first, I’ll also know which parts to focus on: https://example.com/#asked-by=Priya',
    ].join('\n'))
    expect(replyFor(words, [], sections, 'https://example.com')).toBe(
      'Thanks for sending this. It would take me about 22 minutes to read. Could you read it here first, so I know which parts to focus on? https://example.com',
    )
  })

  test('something short is quicker to read than to send back', () => {
    expect(replyFor(200, [], sections, 'https://example.com')).toBe('')
    expect(replyFor(200, lines.slice(1, 2), sections, 'https://example.com')).toBe([
      'Thanks for sending this. Before I read it, could you go through it once more? This looks like it was left in by mistake:',
      '',
      '- Goals for the quarter: “[insert current number]”',
    ].join('\n'))
  })
})
