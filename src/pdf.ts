/**
 * Reads the text of a PDF, in this browser. The file itself never leaves the computer.
 *
 * The reading is done by pdf.js, Mozilla's PDF reader from Firefox. It is big, so it is
 * only loaded when someone picks a PDF. We never draw a page or load a picture.
 */
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { pagesToText, type Bookmark, type Part, type PdfPage, type Piece } from './pages.ts'
import { MOST_CHARACTERS } from './split.ts'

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

/** pdf.js gives these when a PDF doesn't say which letter a shape is. */
const UNKNOWN = /[\u0000-\u0008\u000e-\u001f\ufffd]/g

/** LaTeX calls its bold letters "BX" and "Medi". */
const BOLD = /bold|black|heavy|demi|medi|CMBX|SFBX|CMSSBX/i

/** Fonts only tell their name when a page is prepared for drawing, so we do that for one page with each font. */
async function boldFonts(pages: PDFPageProxy[], fontsOn: Set<string>[]): Promise<Set<string>> {
  const known = new Map<string, boolean>()
  for (const [i, page] of pages.entries()) {
    if ([...fontsOn[i]!].every((font) => known.has(font))) continue
    await page.getOperatorList().catch(() => {})
    await new Promise((done) => setTimeout(done))
    for (const font of fontsOn[i]!) {
      const { name = '', bold = false, black = false } = page.commonObjs.has(font) ? page.commonObjs.get(font) : {}
      known.set(font, bold || black || BOLD.test(name))
    }
  }
  return new Set([...known].filter(([, bold]) => bold).map(([font]) => font))
}

/** Loads pdf.js. That can fail without a connection, and then there is nothing wrong with the PDF. */
export async function prepare(): Promise<(data: ArrayBuffer) => Promise<PdfText>> {
  const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist/legacy/build/pdf.mjs')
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
      return await read(await loading.promise)
    } catch (error) {
      if (error instanceof PdfTrouble) throw error
      throw new PdfTrouble((error as Error).name === 'PasswordException' ? 'locked' : 'broken')
    } finally {
      void loading.destroy()
    }
  }
}

async function read(pdf: PDFDocumentProxy): Promise<PdfText> {
  const pages: PDFPageProxy[] = []
  const content: PdfPage[] = []
  const fontsOn: Set<string>[] = []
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
      const [x, y] = [[across, -up], [up, across], [-across, up], [-up, -across]][turned]!
      pieces.push({
        text, x: x!, y: y!, width: item.width, size: item.height, bold: false,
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
    fontsOn.push(new Set(pieces.filter(({ text }) => text.trim()).map(({ font }) => font)))
  }

  const bold = await boldFonts(pages, fontsOn)
  for (const { pieces } of content) for (const piece of pieces) piece.bold = bold.has(piece.font)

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
    emptyPages: fontsOn.flatMap((fonts, i) => (fonts.size ? [] : [i + 1])),
    pages: pdf.numPages,
    hasGaps: unknown > 5 && unknown > characters * 0.005,
  }
}
