/** PDFs: what comes out has to be the document that went in. */
import { expect, test } from 'vitest'
import { pagesToText, type Part, type Piece } from '../src/pages.ts'
import { notesFor } from '../src/file.ts'
import { PdfTrouble, prepare } from '../src/pdf.ts'
import { splitDocument } from '../src/split.ts'
import { lines, makePdf, type Dot, type Words } from './make-pdf.ts'

const readPdf = await prepare()
const heading = (y: number, text: string, size = 14): Words => ({ text, y, size, bold: true })
const read = async (...args: Parameters<typeof makePdf>) => (await readPdf(makePdf(...args))).text
const troubleWith = (data: ArrayBuffer) => readPdf(data).then(() => 'none', (error) => (error instanceof PdfTrouble ? error.kind : error))

const WHY = [
  'We lose two hours a week to a slow report. Everyone waits for it on Monday mor-',
  'ning, and by the time it is there, half of the numbers in it are already old. The',
  'team asked for a faster one in the spring, and again in the summer.',
]
const WHY_IN_ONE = WHY.join(' ').replace('mor- ning', 'morning')

test('a PDF comes back as a document with its headings and paragraphs', async () => {
  const text = await read([
    [
      { text: 'Team plan', y: 90, size: 22, bold: true },
      heading(130, 'Why'), ...lines(150, WHY), ...lines(206, ['A second paragraph is short.']),
      heading(240, 'What it costs'), ...lines(260, ['It costs 40 dollars a month.']),
    ],
  ])
  expect(text).toBe([
    '# Team plan',
    '## Why',
    WHY_IN_ONE,
    'A second paragraph is short.',
    '## What it costs',
    'It costs 40 dollars a month.',
  ].join('\n\n'))
  const { title, sections } = splitDocument(text)
  expect(title).toBe('Team plan')
  expect(sections.map((section) => section.heading)).toEqual(['Why', 'What it costs'])
})

test('a hyphen at the end of a line stays when the word is written with one', async () => {
  const text = await read([[
    heading(80, 'Why'), ...lines(100, ['We agreed on a ten-step plan, and everyone who was in the room on that day liked the ten-', 'step plan a lot, so nobody asked for ano-', 'ther one.']),
    heading(150, 'Then'), ...lines(170, ['Rest.']),
  ]])
  expect(text).toContain('liked the ten-step plan a lot, so nobody asked for another one.')
})

test('headers, footers and page numbers are not part of the text', async () => {
  const pages = [1, 2, 3, 4].map((n) => [
    { text: 'Team plan, confidential', y: 30, size: 9 },
    heading(90, `Part ${n}`), ...lines(110, [`This is what part ${n} says.`]),
    { text: `Page ${n} of 4`, y: 815, size: 9 },
  ])
  expect(await read(pages)).toBe([1, 2, 3, 4].map((n) => `## Part ${n}\n\nThis is what part ${n} says.`).join('\n\n'))
})

test('a paragraph goes on at the next page, and a note at the bottom does not cut it in two', async () => {
  const text = await read([
    [heading(80, 'Why'), ...lines(100, WHY.slice(0, 2)), { text: '1 The spring of 2026.', y: 780, size: 8 }],
    [...lines(80, WHY.slice(2)), heading(120, 'Cost'), ...lines(140, ['It costs 40 dollars a month.'])],
  ])
  expect(text).toBe(`## Why\n\n${WHY_IN_ONE}\n\n1 The spring of 2026.\n\n## Cost\n\nIt costs 40 dollars a month.`)
})

test('the small raised number of a note stays small', async () => {
  const text = await read([[...lines(80, ['We asked for it in the spring.']), { text: '12', x: 211.5, y: 76, size: 7 }, heading(110, 'Why'), ...lines(130, ['Because.']), heading(160, 'So'), ...lines(180, ['Yes.'])]])
  expect(text).toContain('in the spring.¹²')
})

test('lists stay lists, also when an item is longer than a line', async () => {
  const text = await read([[
    heading(80, 'Steps'),
    ...lines(100, ['* Ask the team.', '* Wait for all of the answers, which took us more than a week the last time that we']), { text: 'tried it.', x: 80, y: 128 },
    ...lines(160, ['1. Send it.', '2. Celebrate.']),
    heading(200, 'Then'), ...lines(220, ['Rest.']),
  ]])
  expect(text).toBe([
    '## Steps',
    '- Ask the team.\n- Wait for all of the answers, which took us more than a week the last time that we tried it.\n1. Send it.\n2. Celebrate.',
    '## Then', 'Rest.',
  ].join('\n\n'))
})

test('a list stays a list when its dots are drawn and not written', async () => {
  const dots = (...rows: number[]): Dot[] => rows.map((y) => ({ dot: 3, x: 78, y: y - 3 }))
  const page = [
    heading(80, 'Steps'), ...dots(100, 114, 142),
    ...lines(100, ['Ask the team.', 'Wait for all of the answers, which took us more than a week the last time that', 'we tried it.', 'Celebrate.'], { x: 88 }),
    heading(180, 'Then'), ...lines(200, ['Rest.']),
  ]
  const text = await read([page])
  expect(text).toBe([
    '## Steps',
    '- Ask the team.\n- Wait for all of the answers, which took us more than a week the last time that we tried it.\n- Celebrate.',
    '## Then', 'Rest.',
  ].join('\n\n'))
  expect(await read([page], { turned: true })).toBe(text)
})

test('other shapes are not the dots of a list', async () => {
  const text = await read([[
    heading(80, 'Shops'), ...lines(100, ['Open until nine.']),
    { dot: 7, x: 62, y: 97 }, // as big as the marks in a chart
    ...lines(130, ['Closed on Sundays.']), { dot: 3, x: 40, y: 127 }, // too far to the left
    { text: 'North', y: 160 }, { dot: 3, x: 110, y: 157 }, { text: 'South', x: 118, y: 160 }, // between two words
    ...lines(190, ['The end.']), { dot: 3, x: 66, y: 200 }, // under the line
    heading(220, 'Then'), ...lines(240, ['Rest.']),
  ]])
  expect(text).toBe('## Shops\n\nOpen until nine.\n\nClosed on Sundays.\n\nNorth South\n\nThe end.\n\n## Then\n\nRest.')
})

test('a table stays a table, with its empty cells and with cells of more than one line', async () => {
  const row = (y: number, cells: string[]) => cells.flatMap((text, i) => (text ? [{ text, x: 72 + i * 130, y }] : []))
  const text = await read([[
    heading(80, 'Prices'), ...lines(100, ['These are the prices per seat, for a year and for everyone in both of the teams.']),
    ...row(130, ['Supplier', 'Last year', 'This year']),
    ...row(150, ['Alder', '$1,204', '$1,250']),
    { text: 'Birch and', y: 170 }, { text: 'Sons', y: 183 }, { text: '$1,180', x: 202, y: 170 }, { text: '$1,391', x: 332, y: 170 },
    ...row(205, ['Cedar', '', 'no answer']),
    ...lines(240, ['We keep the first one.']),
    heading(270, 'Then'), ...lines(290, ['Rest.']),
  ]])
  expect(text).toContain([
    '| Supplier | Last year | This year |', '| --- | --- | --- |', '| Alder | $1,204 | $1,250 |', '| Birch and Sons | $1,180 | $1,391 |', '| Cedar |  | no answer |',
  ].join('\n'))
  expect(text).toContain('\n\nWe keep the first one.\n\n## Then')
})

test('the list of contents goes, because we show our own', async () => {
  const names = ['Why', 'Cost', 'Next steps']
  const text = await read([
    [{ text: 'Team plan', y: 90, size: 22, bold: true }, heading(130, 'Contents'), ...lines(150, names.map((name, i) => `${name} ${'. '.repeat(30)}${i + 2}`))],
    ...names.map((name) => [heading(90, name), ...lines(110, [`All about ${name.toLowerCase()}.`])]),
  ])
  expect(text).toBe(`# Team plan\n\n${names.map((name) => `## ${name}\n\nAll about ${name.toLowerCase()}.`).join('\n\n')}`)
})

test('on slides, every page is a section with the name of the slide', async () => {
  const slide = (name: string, text: string) => [{ text: name, y: 80, size: 32 }, ...lines(160, [text], { size: 18 })]
  expect(await read([slide('Our plan', 'A faster report.'), slide('The cost', '40 dollars a month.')], { wide: true })).toBe(
    '# Our plan\n\n## Page 1: Our plan\n\nA faster report.\n\n## Page 2: The cost\n\n40 dollars a month.',
  )
})

test('a page that is stored on its side reads the same', async () => {
  const page = [heading(80, 'Why'), ...lines(100, WHY), heading(160, 'Cost'), ...lines(180, ['It costs 40 dollars a month.'])]
  expect(await read([page], { turned: true })).toBe(await read([page]))
})

test('what the PDF says about its own text counts more than how it looks', () => {
  // Every line looks the same here. Only the PDF knows which one is a heading.
  let y = 0
  const piece = (text: string, part?: Part): Piece => ({ text, x: 72, y: (y += 14), width: text.length * 5, size: 11, bold: false, font: 'a', ends: true, part })
  const text = pagesToText([{ width: 595, height: 842, pieces: [
    piece('Why', { id: 1, kind: 'heading', level: 2 }),
    piece('It is slow, and', { id: 2, kind: 'text' }), piece('everyone waits.', { id: 2, kind: 'text' }),
    piece('Steps', { id: 3, kind: 'heading', level: 2 }),
    piece('Ask', { id: 4, kind: 'item' }), piece('Decide', { id: 5, kind: 'item' }),
    piece('Who', { id: 6, kind: 'row', table: 9, cell: 0 }), piece('When', { id: 6, kind: 'row', table: 9, cell: 1 }),
    piece('Priya', { id: 7, kind: 'row', table: 9, cell: 0 }), piece('May', { id: 7, kind: 'row', table: 9, cell: 1 }),
  ] }])
  expect(text).toBe('## Why\n\nIt is slow, and everyone waits.\n\n## Steps\n\n- Ask\n- Decide\n\n| Who | When |\n| --- | --- |\n| Priya | May |')
})

test('a line that starts with "# " is only a heading for us when it was one in the PDF', async () => {
  const text = await read([[heading(80, 'Install'), ...lines(100, ['# first this', 'npm install']), heading(140, 'Run'), ...lines(160, ['npm start'])]])
  expect(splitDocument(text).sections.map((section) => section.heading)).toEqual(['Install', 'Run'])
})

test('a page without text is named, and a PDF without any text says so', async () => {
  const page = [heading(80, 'Why'), ...lines(100, WHY)]
  expect((await readPdf(makePdf([page, [], page]))).emptyPages).toEqual([2])
  expect(await troubleWith(makePdf([[], []]))).toBe('only pictures')
})

test('we say what is missing', () => {
  const words = 'Only the words came out of your PDF, no pictures or charts.'
  const change = 'Headings start with ##, and you can still change them here.'
  const note = (emptyPages: number[], hasGaps = false) => notesFor({ emptyPages, pages: 40, hasGaps })
  expect(note([])).toBe(`${words} ${change}`)
  expect(note([2])).toBe(`${words} Page 2 has no text, so it is missing. ${change}`)
  expect(note([2, 5, 9])).toBe(`${words} Pages 2, 5, and 9 have no text, so they are missing. ${change}`)
  expect(note([1, 2, 3, 4, 5, 6])).toBe(`${words} 6 of its 40 pages have no text, so they are missing. ${change}`)
  expect(note([], true)).toBe(`${words} Some letters are missing too, because the PDF doesn’t say what they are. ${change}`)
})

test('letters that the PDF doesn’t explain are left out, and we notice', async () => {
  const { text, hasGaps } = await readPdf(makePdf([[heading(80, 'Why'), ...lines(100, ['We~~~ lose two ~~~hours a~~ week.'])]], { gaps: true }))
  expect(text).toBe('# Why\n\nWe lose two hours a week.')
  expect(hasGaps).toBe(true)
  expect((await readPdf(makePdf([[heading(80, 'Why'), ...lines(100, WHY)]]))).hasGaps).toBe(false)
})

test('we say what is wrong with a PDF that we can’t read', async () => {
  expect(await troubleWith(makePdf([[heading(80, 'Secret')]], { locked: true }))).toBe('locked')
  expect(await troubleWith(new TextEncoder().encode('This is not a PDF.').buffer as ArrayBuffer)).toBe('broken')
  expect(await troubleWith(new ArrayBuffer(0))).toBe('broken')
  const long = Array.from({ length: 30 }, () => lines(60, Array.from({ length: 52 }, () => WHY[1]!.repeat(2)), { size: 5 }))
  expect(await troubleWith(makePdf(long))).toBe('too long')
})
