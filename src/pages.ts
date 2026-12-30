/**
 * Turns the pages of a PDF back into a document.
 *
 * A PDF says where every letter goes on the paper, not what it means. Good ones also
 * say what is a heading and what belongs together, and then we use that. In the others
 * we look at the page the way a person does: a heading is bigger or bold, a new
 * paragraph leaves a gap, and what stands at the edge of every page isn't the text.
 *
 * The result is plain text with "## " in front of its headings, like a pasted document.
 */
import { countWords } from './reading.ts'
import { withTables } from './tables.ts'

/** One piece of text on a page. Often a whole line, sometimes a single letter. */
export interface Piece {
  text: string
  /** In points, from the left and from the top of the page. */
  x: number
  y: number
  width: number
  /** The size of its letters. */
  size: number
  bold: boolean
  font: string
  /** The line ends here. */
  ends: boolean
  part?: Part
}

/** What the PDF itself says about a piece, if it says anything. */
export interface Part {
  /** The same for everything in one paragraph, one list item or one row of a table. */
  id: number
  kind: 'heading' | 'item' | 'row' | 'text'
  /** For a heading: 1 is the highest. */
  level?: number
  table?: number
  cell?: number
}

export interface PdfPage {
  width: number
  height: number
  pieces: Piece[]
}

export interface Bookmark {
  title: string
  level: number
}

const BULLET = /^(?:[\u2022\u00b7\u25aa\u25ab\u25e6\u2023\u2043\u25cf\u25cb\u25a0\u25a1\u25c6\u25c7\u27a2\u27a4\u2794\u2713\u2714\u2756\ue000-\uf8ff]\s*|[*\u2013\u2014-]\s+)(?=\S)/
const NUMBER = /^(?:\d{1,3}[.)]|[a-z][.)]|\(\w{1,3}\))\s+\S/
const SECTION_NUMBER = /^\d{1,2}(?:\.\d{1,2})*\.?\s+\p{Lu}/u
const SENTENCE_END = /[.!?:;\u2026\u3002\uff01\uff1f]["'\u201d\u2019)\]]*$/
/** The number of a note, or the 2 in "m²". */
const RAISED = '\u2070\u00b9\u00b2\u00b3\u2074\u2075\u2076\u2077\u2078\u2079\u207b'
const PAGE_NUMBER = /^[-\u2013\s]*(?:(?:page|p\.?|seite|página|pagina)\s*)?\d{1,4}(?:\s*(?:of|\/|von|de|di|sur)\s*\d{1,4})?[-\u2013\s]*$/i
/** A line in a list of contents: dots, and the number of a page. */
const LISTED = /(?:[.\u2026\u00b7]\s?){4,}\s*\d+$/
/** Slides have fewer words than this on a page. */
const WORDS_ON_A_SLIDE = 300

const sameSize = (a: { size: number }, b: { size: number }) => Math.abs(a.size - b.size) <= 0.6

/** The value that most of the text has. */
function usual(items: Iterable<readonly [value: number, weight: number]>): number {
  const weights = new Map<number, number>()
  for (const [value, weight] of items) {
    const near = Math.round(value * 2) / 2
    weights.set(near, (weights.get(near) ?? 0) + weight)
  }
  return [...weights].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0
}

// Lines ------------------------------------------------------------------------

export interface Line {
  text: string
  page: number
  x: number
  right: number
  y: number
  size: number
  bold: boolean
  /** How wide its first word is, so we know if it would have fitted on the line before. */
  firstWord: number
  part?: Part
  /** Its pieces, if there are wide gaps between them. */
  bits: { text: string; x: number; right: number }[]
  /** In a table: what stands in each column. */
  cells?: string[]
}

/** Single spaces, no little pictures from icon fonts, and the real sign for some Chinese look-alikes. */
const tidy = (text: string) =>
  text.replace(/\s+/g, ' ').trim().replace(/(?!^)[\ue000-\uf8ff]/g, '').replace(/[\u2f00-\u2fd5]/g, (sign) => sign.normalize('NFKC'))

function lineFrom(pieces: Piece[], page: number): Line[] {
  const words = pieces.filter(({ text }) => text.trim())
  const [first, second] = words
  if (!first) return []
  // Word draws these letters in another font to make a bullet.
  const isDrawnBullet = /^[o§Øüvq]$/.test(first.text.trim()) && second && first.font !== second.font && second.x - first.x - first.width > first.size * 0.4
  const size = usual(words.map((piece) => [piece.size, piece.text.length]))
  const { y } = words.find((piece) => sameSize(piece, { size })) ?? first
  // Designers like to put spaces between letters: "R E P O R T" is one word.
  const isSpread = words.every(({ text }) => /^\S(?: \S)*$/.test(text.trim())) && words.some(({ text }) => /^\p{L}(?: \p{L}){2,}$/u.test(text.trim()))

  let text = ''
  const cells: string[] = []
  const bits: Line['bits'] = []
  for (const piece of pieces) {
    const isRaised = /^[-\u2212]?\d{0,3}$/.test(piece.text.trim()) && piece.size <= size * 0.85 && y - piece.y > size * 0.15
    const part = piece === first && isDrawnBullet ? '\u2022 '
      : isRaised ? piece.text.replace(/[-\u2212\d]/g, (sign) => RAISED[/\d/.test(sign) ? Number(sign) : 10]!) + (piece === first ? ' ' : '')
        : isSpread && piece.text.trim() ? piece.text.replaceAll(' ', '') : piece.text
    text += part
    if (piece.text.trim()) {
      const bit = bits.at(-1)
      const right = piece.x + piece.width
      // The space after a bullet or the number of a chapter can be wide too.
      const isMark = bits.length === 1 && (/^(?:[^\p{L}\p{N}]|\(?\w{1,3}[.)])$/u.test(bit!.text.trim())
        || (/^\d{1,2}(?:\.\d{1,2})*$/.test(bit!.text.trim()) && /^\p{L}/u.test(piece.text.trim())))
      if (!bit || (piece.x - bit.right > size && !isMark)) bits.push({ text: part, x: piece.x, right })
      else Object.assign(bit, { text: bit.text + part, right: Math.max(bit.right, right) })
    } else if (bits.length) bits.at(-1)!.text += part
    if (piece.part?.cell !== undefined) cells[piece.part.cell] = (cells[piece.part.cell] ?? '') + part
  }
  const letters = (some: Piece[]) => some.reduce((sum, piece) => sum + piece.text.length, 0)
  return [{
    text: tidy(text), page, size, y, part: first.part,
    x: Math.min(...words.map(({ x }) => x)),
    right: Math.max(...words.map(({ x, width }) => x + width)),
    bold: letters(words.filter(({ bold }) => bold)) >= letters(words) * 0.8,
    firstWord: (first.width * first.text.trimStart().split(/\s/)[0]!.length) / first.text.length,
    bits: bits.map((bit) => ({ ...bit, text: tidy(bit.text) })),
    ...(first.part?.kind === 'row' && { cells: Array.from(cells, (cell = '') => tidy(cell)) }),
  }]
}

function linesOf({ pieces }: PdfPage, page: number): Line[] {
  const lines: Piece[][] = [[]]
  for (const piece of pieces) {
    const before = lines.at(-1)!.at(-1)
    if (before && (before.ends || before.part?.id !== piece.part?.id)) lines.push([])
    lines.at(-1)!.push(piece)
  }
  return lines.flatMap((line) => lineFrom(line, page))
}

/** Takes away page numbers, and small lines that stand at the same place on many pages. */
function withoutEdges(pages: Line[][], ordinary: number): Line[] {
  const edges = pages.map((lines) => {
    const down = lines.filter(({ size }) => size <= ordinary * 1.1).sort((a, b) => a.y - b.y)
    return new Set([...down.slice(0, 3), ...down.slice(-3)])
  })
  const key = ({ text, y }: Line) => `${Math.round(y / 4)} ${text.replace(/\d+/g, '0')}`
  const seen = new Map<string, number>()
  for (const lines of edges) for (const name of new Set([...lines].map(key))) seen.set(name, (seen.get(name) ?? 0) + 1)
  const many = pages.length === 2 ? 2 : Math.max(3, pages.length * 0.4)
  return pages.flatMap((lines, i) =>
    lines.filter((line) => !edges[i]!.has(line) || (!PAGE_NUMBER.test(line.text) && seen.get(key(line))! < many)))
}

// Paragraphs ---------------------------------------------------------------------

interface Block extends Line {
  kind: Part['kind']
  lines: number
  /** 1 for the highest kind of heading, then 2, 3 and so on. 0 for everything else. */
  rank: number
}

/** How far each line could have gone. Most columns are as wide as the text, and a narrow one shows it: nearly all its lines are full. */
function roomOf(lines: Line[], ordinary: number, isBelow: (above: Line, line: Line) => boolean): Map<Line, number> {
  const usually = new Map<number, number>()
  const usualEnd = (x: number) => {
    const near = Math.round(x / 10)
    if (!usually.has(near)) {
      const ends = lines.filter((line) => Math.abs(line.x - x) < 60 && sameSize(line, { size: ordinary })).map(({ right }) => right).sort((a, b) => a - b)
      usually.set(near, ends[Math.floor(ends.length * 0.85)] ?? 0)
    }
    return usually.get(near)!
  }
  const room = new Map<Line, number>()
  let column: Line[] = []
  const end = () => {
    const far = Math.max(...column.map(({ right }) => right))
    const full = column.slice(1).filter((line, i) => column[i]!.right + line.firstWord + line.size * 0.3 >= far).length
    const showsIt = column.length > 3 && full >= (column.length - 1) * 0.85
    for (const line of column) room.set(line, showsIt ? far : usualEnd(line.x))
    column = []
  }
  for (const line of lines) {
    const above = column.at(-1)
    if (above && !(isBelow(above, line) && Math.abs(line.x - above.x) <= 3)) end()
    column.push(line)
  }
  end()
  return room
}

const CHINESE_OR_JAPANESE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3001\u3002\uff0c]/u

/** "exam-" and "ple" are one word, "ten-" and "step" are two. The rest of the text tells us which. */
function joiner(lines: Line[]): (a: string, b: string) => string {
  const known = new Set(lines.flatMap(({ text }) => text.toLowerCase().match(/[\p{L}\p{M}]+(?:-[\p{L}\p{M}]+)*/gu) ?? []))
  const breaksWords = lines.filter(({ text }) => /\p{L}-$/u.test(text)).length > lines.length * 0.03
  return (a, b) => {
    const [, left] = /([\p{L}\p{M}]+)[-\u00ad]$/u.exec(a) ?? []
    const [right] = /^\p{L}[\p{L}\p{M}]*/u.exec(b) ?? []
    if (left && right) {
      const isOneWord = /^\p{Ll}/u.test(right) && (a.endsWith('\u00ad') || known.has((left + right).toLowerCase())
        || (breaksWords && !known.has(`${left}-${right}`.toLowerCase())))
      return isOneWord ? a.slice(0, -1) + b : a + b
    }
    return CHINESE_OR_JAPANESE.test(a.at(-1)!) && CHINESE_OR_JAPANESE.test(b[0]!) ? a + b : `${a} ${b}`
  }
}

function blocksOf(lines: Line[], ordinary: number): Block[] {
  // Lines of one paragraph are usually this far apart, in letters.
  const apart = Math.max(1, usual(lines.flatMap((line, i) => {
    const above = lines[i - 1]
    const gap = above && above.page === line.page && sameSize(above, line) ? (line.y - above.y) / line.size : 0
    return gap > 0.8 && gap < 2.6 ? [[gap * 20, line.text.length] as const] : []
  })) / 20 || 1.2)
  const isBelow = (above: Line, line: Line, most = apart * 1.22) =>
    above.page === line.page && sameSize(above, line) && line.y > above.y && line.y - above.y <= line.size * most
  const room = roomOf(lines, ordinary, isBelow)
  const join = joiner(lines)

  const howItGoesOn = (block: Block, last: Line, line: Line, isItem: boolean): 'new' | 'line' | 'join' => {
    const { part } = line
    if (part && last.part) {
      if (part.id === last.part.id) return 'join'
      if (part.kind !== 'text' || last.part.kind !== 'text') return 'new'
    }
    if (isItem || !sameSize(last, line)) return 'new'
    const breaksOff = !SENTENCE_END.test(last.text)
    const fits = last.right + line.firstWord + line.size < room.get(last)!
    if (last.page !== line.page || line.y < last.y - line.size) {
      // It goes on at the top of the next page or column.
      return breaksOff && (!fits || /^\p{Ll}/u.test(line.text)) ? 'join' : 'new'
    }
    if (part || last.part || LISTED.test(last.text) || (SECTION_NUMBER.test(line.text) && SECTION_NUMBER.test(last.text))) return 'new'
    if (line.size >= ordinary * 1.12) return isBelow(last, line, 1.6) && last.bold === line.bold ? 'join' : 'new'
    const isInPlace = line.bold || Math.abs(line.x - last.x) <= 3
      || (block.lines === 1 && (block.kind === 'item' ? line.x > last.x : line.x < last.x && last.x - line.x < 45))
    // A heading doesn't start in the middle of a sentence. There it is only a few words in bold.
    if (!isBelow(last, line) || !isInPlace || (last.bold !== line.bold && (fits || !breaksOff))) return 'new'
    return fits && !/\p{L}-$/u.test(last.text) ? 'line' : 'join'
  }

  const blocks: Block[] = []
  const isSmall = ({ size }: Line) => size < ordinary * 0.93
  // The last lines, with and without notes and other small print.
  let last: { block: Block; line: Line } | undefined
  let body = last
  for (const line of lines) {
    // A note at the bottom of a page doesn't end the paragraph above it, that goes on at the next page.
    const before = last && isSmall(last.line) && !isSmall(line) ? body : last
    const isItem = line.part ? line.part.kind === 'item' : BULLET.test(line.text) || NUMBER.test(line.text)
    const how = before ? howItGoesOn(before.block, before.line, line, isItem) : 'new'
    const block: Block = how === 'new' || !before
      ? { ...line, kind: line.part?.kind ?? (isItem ? 'item' : 'text'), lines: 0, rank: 0 } : before.block
    last = { block, line }
    if (!isSmall(line)) body = last
    block.lines++
    if (how === 'new') {
      blocks.push(block)
      continue
    }
    block.text = how === 'line' ? `${block.text}\n${line.text}` : join(block.text, line.text)
    block.bold &&= line.bold
    line.cells?.forEach((words, cell) => words && (block.cells![cell] = `${block.cells![cell] ?? ''} ${words}`.trim()))
  }
  return blocks
}

// Headings -------------------------------------------------------------------------

const nameOf = (text: string) => text.toLowerCase().replace(/^(?:\d+(?:\.\d+)*[.)]?|[ivxlc]+[.)]?|[a-z][.)])\s+/, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

function rankHeadings(blocks: Block[], bookmarks: Bookmark[], ordinary: number): void {
  const enough = (levels: number[]) => levels.filter(Boolean).length >= 2
  const set = (levels: number[]) => {
    const order = [...new Set(levels.filter(Boolean))].sort((a, b) => a - b)
    blocks.forEach((block, i) => (block.rank = levels[i] ? order.indexOf(levels[i]!) + 1 : 0))
  }

  const said = blocks.map(({ part }) => part?.level ?? 0)
  if (enough(said)) return set(said)

  // Otherwise we look at the letters. The bigger they are, the higher the heading.
  const looks = blocks.map(({ kind, text, size, bold, lines }, i) => {
    const isShort = text.length <= 120 && lines <= 3 && /\p{L}{2}/u.test(text) && !/[.,;]$|\n/.test(text)
    if (kind === 'row' || !isShort || BULLET.test(text) || !blocks[i + 1]) return 0
    if (size >= ordinary * 1.12) return size * 2 + (bold ? 1 : 0)
    return bold && size >= ordinary * 0.95 ? 1 : 0
  })

  // The PDF's own list of chapters is better, but often not complete. A line that looks like a chapter is one too.
  const chapters = new Map(bookmarks.map(({ title, level }) => [nameOf(title), level]))
  const listed = blocks.map(({ kind, text }) => (kind === 'row' ? 0 : chapters.get(nameOf(text)) ?? 0))
  if (!enough(listed) || listed.filter(Boolean).length < chapters.size / 2) return set(looks.map((look) => look && 1000 - look))
  const levels = new Map<number, number>()
  listed.forEach((level, i) => level && looks[i] && levels.set(looks[i]!, Math.min(level, levels.get(looks[i]!) ?? level)))
  const biggest = Math.max(...levels.keys())
  set(looks.map((look, i) => listed[i] || (look && (levels.get(look) ?? (look > biggest ? 0.5 : 1000 - look)))))
}

/** Nobody reads the list of contents, and we make our own from the headings. So it goes, together with its name. */
function withoutContents(blocks: Block[]): Block[] {
  const names = new Set(blocks.filter(({ rank }) => rank).map(({ text }) => nameOf(text)))
  const isListed = (line: string) => LISTED.test(line) || (/\s\d+$/.test(line) && names.has(nameOf(line.replace(/\s\d+$/, ''))))
  const gone = new Set<Block>()
  let list: Block[] = []
  let above: Block | undefined
  for (const block of [...blocks, undefined]) {
    if (block?.text.split('\n').every(isListed)) {
      list.push(block)
      continue
    }
    // Its lines stand together. "Phase 2" after a section called "Phase" isn't one of them.
    if (list.reduce((sum, { text }) => sum + text.split('\n').length, 0) >= 3) {
      list.forEach((line) => gone.add(line))
      if (above?.rank) gone.add(above)
    }
    list = []
    above = block
  }
  return blocks.filter((block) => !gone.has(block))
}

/**
 * Which rank is a section? The highest one that really divides the text. Two big lines
 * on the cover are headings too, but then everything would be in the last section.
 */
function sectionRank(blocks: Block[]): number {
  const words = blocks.map(({ text }) => countWords(text))
  const all = words.reduce((a, b) => a + b, 0)
  let best = { rank: 0, share: 1.01 }
  for (let rank = 1; rank <= Math.max(0, ...blocks.map((block) => block.rank)); rank++) {
    let sections = 0, here = 0, longest = 0
    blocks.forEach((block, i) => {
      if (block.rank && block.rank <= rank) {
        if (here || !sections) sections++
        here = 0
      } else here += words[i]!
      longest = Math.max(longest, here)
    })
    const share = longest / all
    if (sections >= 2 && share <= 0.5) return rank
    if (sections >= 2 && share < best.share) best = { rank, share }
  }
  return best.rank
}

// Writing it down ----------------------------------------------------------------------

function writeBlock(block: Block, before: Block | undefined): string {
  const { kind, text, cells = [], part } = block
  const goesOn = before?.kind === kind
  if (kind === 'item') return `${goesOn ? '\n' : '\n\n'}${BULLET.test(text) ? text.replace(BULLET, '- ') : NUMBER.test(text) ? text : `- ${text}`}`
  if (kind === 'row') {
    const row = `| ${Array.from(cells, (words = '') => words.replaceAll('|', '/')).join(' | ')} |`
    // A table that goes on at the next page is still the same table.
    const sameTable = goesOn && (before.part?.table === part?.table || before.cells?.length === cells.length)
    return sameTable ? `\n${row}` : `\n\n${row}\n|${' --- |'.repeat(cells.length)}`
  }
  // A line that starts with "# " is a heading for us, so ordinary text must not look like one.
  return `\n\n${text.replace(/^(#+)\s+/gm, '$1')}`
}

const write = (blocks: Block[], mark: (block: Block) => string = () => '') =>
  blocks.map((block, i) => (mark(block) ? `\n\n${mark(block)} ${block.text}` : writeBlock(block, blocks[i - 1]))).join('').trim()

/** Every slide is a section, called after its biggest line. */
function writeSlides(blocks: Block[]): string {
  const slides = [...new Set(blocks.map(({ page }) => page))].map((page) => {
    const here = blocks.filter((block) => block.page === page)
    const most = Math.max(...here.map(({ size }) => size))
    const ordinary = usual(here.map(({ size, text }) => [size, text.length]))
    const names = here.filter(({ text }) => text.length <= 120 && /\p{L}{2}/u.test(text))
    const title = names.find(({ part }) => part?.level)
      ?? names.filter(({ size }) => size >= most * 0.45 && size >= ordinary * 1.15).sort((a, b) => a.y - b.y)[0]
    const name = title?.text.replaceAll('\n', ' ')
    return { name, text: `## Page ${page + 1}${name ? `: ${name}` : ''}\n\n${write(here.filter((block) => block !== title))}` }
  })
  return [...(slides[0]?.name ? [`# ${slides[0].name}`] : []), ...slides.map(({ text }) => text)].join('\n\n')
}

function writeText(blocks: Block[], ordinary: number): string {
  const section = sectionRank(blocks)
  const start = blocks.findIndex(({ rank }) => section && rank === section)

  // The title stands above everything else: it is bigger, or it is a heading with another one right after it.
  const [top, second] = blocks
  const isHigher = ({ rank, page }: Block) => page === 0 && rank > 0 && rank < section
  const isAbove = section && top?.rank === section ? second?.rank === section : top && top.size >= ordinary * 1.12
  const title = blocks.slice(0, 4).find(isHigher)
    ?? (isAbove && top?.page === 0 && top.kind === 'text' && top.text.length <= 300 ? top : undefined)

  // A subtitle on the cover is big too, but it isn't a section.
  const isOnCover = (block: Block) => isHigher(block) && blocks.indexOf(block) < start && !blocks.some(({ rank }, i) => i > start && rank === block.rank)
  const mark = (block: Block) =>
    block === title ? '#' : !section || !block.rank || isOnCover(block) ? '' : block.rank <= section ? '##' : '###'
  return write(title ? [title, ...blocks.filter((block) => block !== title)] : blocks, mark)
}

export function pagesToText(pages: PdfPage[], bookmarks: Bookmark[] = []): string {
  const lines = pages.map(linesOf)
  const ordinary = usual(lines.flat().map(({ size, text }) => [size, text.length]))
  const blocks = blocksOf(withTables(withoutEdges(lines, ordinary)), ordinary)
  const words = blocks.reduce((sum, { text }) => sum + countWords(text), 0)
  const wide = pages.filter(({ width, height }) => width > height * 1.1)
  if (wide.length > pages.length / 2 && words < pages.length * WORDS_ON_A_SLIDE) return writeSlides(blocks)
  rankHeadings(blocks, bookmarks, ordinary)
  return writeText(withoutContents(blocks), ordinary)
}
