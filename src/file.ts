/** Reads a file that someone chose, dropped or pasted. It is read in this browser, and never uploaded. */
import type { PdfText, PdfTrouble } from './pdf.ts'
import { MOST_CHARACTERS } from './split.ts'

export interface FromFile {
  text: string
  /** True when it was a PDF, so the reader can be told that its pictures are missing. */
  pdf: boolean
  /** What we have to say about it. */
  note: string
}

/** What the file picker offers. */
export const KINDS = '.pdf,.txt,.md,.diff,.patch,application/pdf,text/plain'

const PASTE_IT = 'Open it, copy everything, and paste it here.'

const TROUBLE: Record<PdfTrouble['kind'], (pages: number) => string> = {
  locked: () => `This PDF needs a password, so we can’t read it. ${PASTE_IT}`,
  broken: () => `We can’t read this PDF. ${PASTE_IT}`,
  'only pictures': () => 'This PDF has no text in it, only pictures of its pages, like a scan. We can’t read those.',
  'too long': (pages) => `This PDF has ${pages} pages, and that is too long. We take up to ${MOST_CHARACTERS.toLocaleString('en')} characters, about 40 pages. Send it in parts.`,
}

export function notesFor({ emptyPages, pages, hasGaps }: Omit<PdfText, 'text'>): string {
  const notes = ['Only the words came out of your PDF, no pictures or charts.']
  if (emptyPages.length === 1) notes.push(`Page ${emptyPages[0]} has no text, so it is missing.`)
  else if (emptyPages.length > 4) notes.push(`${emptyPages.length} of its ${pages} pages have no text, so they are missing.`)
  else if (emptyPages.length) notes.push(`Pages ${new Intl.ListFormat('en').format(emptyPages.map(String))} have no text, so they are missing.`)
  if (hasGaps) notes.push('Some letters are missing too, because the PDF doesn’t say what they are.')
  notes.push('Headings start with ##, and you can still change them here.')
  return notes.join(' ')
}

/** The first bytes tell more than the name does. */
const startsLikePdf = async (file: File) => (await file.slice(0, 1024).text()).includes('%PDF-')

export const isPdf = ({ type, name }: File) => type === 'application/pdf' || /\.pdf$/i.test(name)

/** Gets the reader ready. It is big, so we start as soon as someone wants to choose a file. */
export const loadReader = () => import('./pdf.ts').then(({ prepare }) => prepare())

export async function readFile(file: File): Promise<FromFile | { trouble: string }> {
  if (await startsLikePdf(file)) {
    const reader = await loadReader().catch(() => null)
    if (!reader) return { trouble: 'We couldn’t load our PDF reader. Check your connection and try again.' }
    try {
      const read = await reader(await file.arrayBuffer())
      return { text: read.text, pdf: true, note: notesFor(read) }
    } catch (error) {
      const { kind, pages } = error as Partial<PdfTrouble>
      return { trouble: TROUBLE[kind ?? 'broken'](pages ?? 0) }
    }
  }
  if (isPdf(file)) return { trouble: TROUBLE.broken(0) }
  if (/\.(docx?|odt|rtf|pages)$/i.test(file.name)) return { trouble: `We can’t read Word files. ${PASTE_IT}` }
  const isText = file.type.startsWith('text/') || /\.(txt|md|markdown|diff|patch)$/i.test(file.name)
  if (!isText) return { trouble: 'We can only read PDF and text files.' }
  return { text: await file.text(), pdf: false, note: '' }
}
