/**
 * Word, Google Docs and web pages also put a formatted copy on the clipboard. We
 * read it for one thing only: which lines are headings, lists and tables. What we
 * keep is plain text, with "## " in front of a heading and "- " in front of a list item.
 *
 * The formatted copy is read in a page that never runs or loads anything.
 */
import { clean } from './split.ts'

const SKIP = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT', 'SVG', 'HEAD', 'TITLE', 'BUTTON'])
const OWN_LINES = /^(P|DIV|SECTION|ARTICLE|HEADER|FOOTER|MAIN|ASIDE|BLOCKQUOTE|PRE|UL|OL|DL|DT|DD|FIGURE|FIGCAPTION|HR|TABLE)$/

const oneLine = (element: Element) => (element.textContent ?? '').replace(/\s+/g, ' ').trim()

function toText(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? '').replace(/\s+/g, ' ')
  if (!(node instanceof Element)) return ''
  const name = node.tagName.toUpperCase()
  if (SKIP.has(name)) return ''
  if (name === 'BR') return '\n'
  const heading = /^H([1-6])$/.exec(name)
  if (heading) return oneLine(node) ? `\n\n${'#'.repeat(Number(heading[1]))} ${oneLine(node)}\n\n` : ''
  if (name === 'PRE') return `\n\n\`\`\`\n${node.textContent ?? ''}\n\`\`\`\n\n`
  if (name === 'TABLE') {
    const rows = [...node.querySelectorAll('tr')].map((row) => `| ${[...row.children].map((cell) => oneLine(cell).replaceAll('|', '/')).join(' | ')} |`)
    const columns = node.querySelector('tr')?.children.length ?? 0
    return columns ? `\n\n${[rows[0], `|${' --- |'.repeat(columns)}`, ...rows.slice(1)].join('\n')}\n\n` : ''
  }
  const inside = [...node.childNodes].map(toText).join('')
  if (name === 'LI') {
    const list = node.parentElement
    const mark = list?.tagName === 'OL' ? `${[...list.children].indexOf(node) + 1}.` : '-'
    return `\n${mark} ${inside.trim().replace(/\n{2,}/g, '\n')}`
  }
  return OWN_LINES.test(name) ? `\n\n${inside.trim()}\n\n` : inside
}

/** Text with its headings marked, or null when the formatted copy tells us nothing new. */
export function readFormatted(html: string, plain: string): string | null {
  if (!html || /^#{1,6} /m.test(plain)) return null
  const page = new DOMParser().parseFromString(html, 'text/html')
  const headings = [...page.querySelectorAll('h1, h2, h3, h4, h5, h6')].filter((heading) => oneLine(heading))
  return headings.length >= 2 ? clean(toText(page.body)) : null
}
