/**
 * Reads the text of a PDF, in this browser. The file itself never leaves the computer.
 *
 * The reading is done by pdf.js, Mozilla's PDF reader from Firefox. It is big, so it is
 * only loaded when someone picks a PDF. We never draw a page or load a picture.
 */
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { pagesToText, type Bookmark, type Part, type PdfPage, type Piece } from './pages.ts'
import { MOST_CHARACTERS } from './split.ts'

type Library = typeof import('pdfjs-dist/legacy/build/pdf.mjs')

export interface PdfText {
  text: string
  /** Pages without any text, for example scans. They are missing here. */
  emptyPages: number[]
  pages: number
  /** The PDF doesn't say what some of its letters are, so they are missing here. */
  hasGaps: boolean
}

export class PdfTrouble extends Error {
  readonly kind: 'locked' | 'broken' | 'only pictures' | 'too long'
  readonly pages: number
  constructor(kind: PdfTrouble['kind'], pages = 0) {
    super(kind)
    this.kind = kind
    this.pages = pages
  }
}

/** What the PDF says about its own text: which bits are a heading, a list item, a table. */
type Tree = Awaited<ReturnType<PDFPageProxy['getStructTree']>>

function partsOf(tree: Tree | null, nextId: () => number): Map<string, Part> {
  const parts = new Map<string, Part>()
  const walk = (node: any, part: Part | undefined, table: number) => {
    if (node.type === 'content') {
      if (part) parts.set(node.id, part)
      return
    }
    const role: string = node.role ?? ''
    const heading = /^H([1-6])?$/.exec(role)
    const inRow = part?.kind === 'row'
    let inside = part
    if (role === 'Table') table = nextId()
    if (role === 'TR') inside = { id: nextId(), kind: 'row', table }
    else if (inRow) { /* whatever is in a cell belongs to the row */ }
    else if (heading) inside = { id: nextId(), kind: 'heading', level: Number(heading[1] ?? 1) }
    else if (role === 'Title') inside = { id: nextId(), kind: 'text' }
    else if (role === 'LI') inside = { id: nextId(), kind: 'item' }
    else if (part?.kind !== 'item' && /^(P|Caption|BlockQuote|Note|FENote|TOCI|Code|Formula)$/.test(role)) inside = { id: nextId(), kind: 'text' }
    let cell = 0
    for (const child of node.children ?? []) {
      const isCell = role === 'TR' && /^T[DH]$/.test(child.role ?? '')
      walk(child, isCell ? { ...inside!, cell: cell++ } : inside, table)
    }
  }
  if (tree) walk(tree, undefined, 0)
  return parts
}

type Item = Awaited<ReturnType<PDFPageProxy['getTextContent']>>['items'][number]
type TextItem = Extract<Item, { str: string }>

/** Which way a piece of text runs: 0 is the usual way, 1 is upwards, 2 is upside down, 3 is downwards. */
const quarterOf = ({ transform }: TextItem) => (Math.round(Math.atan2(transform[1], transform[0]) / (Math.PI / 2)) + 4) % 4

/** Some pages are stored sideways. Most of the text on a page runs the way it should be read. */
function turnOf(items: Item[]): number {
  const letters = [0, 0, 0, 0]
  for (const item of items) if ('str' in item) letters[quarterOf(item)]! += item.str.trim().length
  return letters.indexOf(Math.max(...letters))
}

/** How far something is from the left and from the top, the way the page is read. */
const placeOf = (across: number, up: number, turned: number) =>
  ([[across, -up], [up, across], [-across, up], [-up, -across]] as const)[turned]!

/** pdf.js gives these when a PDF doesn't say which letter a shape is. */
const UNKNOWN = /[\u0000-\u0008\u000e-\u001f\ufffd]/g

/** LaTeX calls its bold letters "BX" and "Medi". */
const BOLD = /bold|black|heavy|demi|medi|CMBX|SFBX|CMSSBX/i

/** The middle of a small shape, from the left and from the top, and how big it is. */
interface Dot { x: number; y: number; size: number }

/** Every shape on a page that is about as wide as it is high. The dots of a list are among them. */
function dotsIn({ fnArray, argsArray }: Awaited<ReturnType<PDFPageProxy['getOperatorList']>>, turned: number, { OPS, Util }: Library): Dot[] {
  const dots: Dot[] = []
  // Each step can move or stretch what comes after it, until the page goes back to how it was.
  const before: number[][] = []
  let now = [1, 0, 0, 1, 0, 0]
  fnArray.forEach((step, i) => {
    const args = argsArray[i]
    if (step === OPS.save || step === OPS.paintFormXObjectBegin) before.push(now)
    else if (step === OPS.restore || step === OPS.paintFormXObjectEnd) now = before.pop() ?? now
    const change = step === OPS.transform ? args : step === OPS.paintFormXObjectBegin ? args[0] : undefined
    if (change) now = Util.transform(now, change)
    if (step !== OPS.constructPath || args[0] === OPS.endPath || !args[2]) return
    const [left, bottom, right, top] = args[2]
    const [a, b, c, d, e, f] = now as [number, number, number, number, number, number]
    const [x, y] = [(left + right) / 2, (bottom + top) / 2]
    const wide = Math.abs(a * (right - left)) + Math.abs(c * (top - bottom))
    const high = Math.abs(b * (right - left)) + Math.abs(d * (top - bottom))
    if (Math.abs(wide - high) > Math.max(wide, high) * 0.25) return
    const [fromLeft, fromTop] = placeOf(a * x + c * y + e, b * x + d * y + f, turned)
    dots.push({ x: fromLeft, y: fromTop, size: Math.max(wide, high) })
  })
  return dots
}

/** Writes a dot in front of every line that has one drawn there. The marks in a chart are bigger, and further from their text. */
function writeDots(pieces: Piece[], dots: Dot[]): void {
  for (let i = pieces.length - 1; i >= 0; i--) {
    const piece = pieces[i]!
    const before = pieces[i - 1]
    if (!piece.text.trim() || piece.part || (before && !before.ends)) continue
    const dot = dots.find(({ x, y, size }) => {
      const [width, up, gap] = [size, piece.y - y, piece.x - x - size / 2].map((points) => points / piece.size) as [number, number, number]
      return width > 0.15 && width < 0.5 && up > 0.15 && up < 0.5 && gap > 0.15 && gap < 1.3
    })
    if (dot) pieces.splice(i, 0, { ...piece, text: '\u2022 ', x: dot.x - dot.size / 2, width: dot.size, ends: false })
  }
}

/**
 * Two things only show when a page is prepared for drawing: what its fonts are called, and
 * the dots of a list, which Chrome draws instead of writing them. So we prepare the pages
 * where we need that, and don't draw them.
 */
async function lookCloser(pages: PDFPageProxy[], content: PdfPage[], turns: number[], library: Library): Promise<void> {
  const known = new Map<string, boolean>()
  for (const [i, page] of pages.entries()) {
    const words = content[i]!.pieces.filter(({ text }) => text.trim())
    const saysItsParts = words.every(({ part }) => part)
    if (saysItsParts && words.every(({ font }) => known.has(font))) continue
    const steps = await page.getOperatorList().catch(() => undefined)
    await new Promise((done) => setTimeout(done))
    for (const { font } of words) {
      if (known.has(font)) continue
      const { name = '', bold = false, black = false } = page.commonObjs.has(font) ? page.commonObjs.get(font) : {}
      known.set(font, bold || black || BOLD.test(name))
    }
    if (steps && !saysItsParts) writeDots(content[i]!.pieces, dotsIn(steps, turns[i]!, library))
  }
  for (const { pieces } of content) for (const piece of pieces) piece.bold = known.get(piece.font) ?? false
}

/** Loads pdf.js. That can fail without a connection, and then there is nothing wrong with the PDF. */
export async function prepare(): Promise<(data: ArrayBuffer) => Promise<PdfText>> {
  const library = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const { getDocument, GlobalWorkerOptions } = library
  if (typeof Worker !== 'undefined') {
    const { default: PdfWorker } = await import('pdfjs-dist/legacy/build/pdf.worker.mjs?worker')
    GlobalWorkerOptions.workerPort ??= new PdfWorker()
  }
  return async (data) => {
    const loading = getDocument({
      data: new Uint8Array(data), verbosity: 0,
      // Nothing from the file is drawn, run or put on our page. We only want its words and what its fonts are called.
      disableFontFace: true, useSystemFonts: false, useWasm: false, maxImageSize: 1, fontExtraProperties: true,
    })
    try {
      return await read(await loading.promise, library)
    } catch (error) {
      if (error instanceof PdfTrouble) throw error
      throw new PdfTrouble((error as Error).name === 'PasswordException' ? 'locked' : 'broken')
    } finally {
      void loading.destroy()
    }
  }
}

async function read(pdf: PDFDocumentProxy, library: Library): Promise<PdfText> {
  const pages: PDFPageProxy[] = []
  const content: PdfPage[] = []
  const turns: number[] = []
  let id = 0
  let characters = 0
  let unknown = 0

  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n)
    const [{ items }, tree] = await Promise.all([page.getTextContent({ includeMarkedContent: true }), page.getStructTree().catch(() => null)])
    const parts = partsOf(tree, () => ++id)
    const turned = turnOf(items)
    const pieces: Piece[] = []
    const marks: (Part | 'edge' | undefined)[] = []
    for (const item of items) {
      if ('type' in item) {
        if (item.type === 'endMarkedContent') marks.pop()
        // An "artifact" is what the PDF calls page numbers, headers and lines.
        else marks.push((item as { tag?: string }).tag === 'Artifact' ? 'edge' : parts.get(item.id) ?? marks.at(-1))
        continue
      }
      const mark = marks.at(-1)
      // What stands in another direction is a stamp at the side or a label of a chart.
      if (mark === 'edge' || (item.str.trim() && quarterOf(item) !== turned)) continue
      const text = item.str.replace(UNKNOWN, '')
      const [across, up] = item.transform.slice(4) as [number, number]
      const [x, y] = placeOf(across, up, turned)
      pieces.push({
        text, x, y, width: item.width, size: item.height, bold: false,
        font: item.fontName, ends: item.hasEOL, ...(mark && { part: mark }),
      })
      characters += item.str.length
      unknown += item.str.length - text.length
    }
    if (characters > MOST_CHARACTERS * 2) throw new PdfTrouble('too long', pdf.numPages)
    pages.push(page)
    const [left, bottom, right, top] = page.view as [number, number, number, number]
    const [width, height] = [right - left, top - bottom]
    content.push(turned % 2 ? { width: height, height: width, pieces } : { width, height, pieces })
    turns.push(turned)
  }
  await lookCloser(pages, content, turns, library)

  const bookmarks: Bookmark[] = []
  const list = (items: Awaited<ReturnType<PDFDocumentProxy['getOutline']>>, level: number) => {
    for (const { title, items: inside } of items ?? []) {
      bookmarks.push({ title, level })
      list(inside, level + 1)
    }
  }
  list(await pdf.getOutline().catch(() => null) ?? [], 1)

  const text = pagesToText(content, bookmarks)
  if (!text) throw new PdfTrouble('only pictures', pdf.numPages)
  return {
    text,
    emptyPages: content.flatMap(({ pieces }, i) => (pieces.some(({ text }) => text.trim()) ? [] : [i + 1])),
    pages: pdf.numPages,
    hasGaps: unknown > 5 && unknown > characters * 0.005,
  }
}
