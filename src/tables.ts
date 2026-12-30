/**
 * Finds the tables in a PDF that doesn't say where they are.
 *
 * A table begins with a line that has wide gaps in it. What follows belongs to it as long
 * as it stands in the same columns. When we aren't sure, the lines stay as they are.
 */
import type { Line } from './pages.ts'

interface Span {
  x: number
  right: number
}

interface Row {
  first: Line
  /** The line after this row. */
  end: number
  cells: string[]
  /** The column we are in, and how far down it goes. */
  column: number
  y: number
  top: number
  bottom: number
}

const overlap = (a: Span, b: Span) => Math.min(a.right, b.right) - Math.max(a.x, b.x)

/** The next line of the same cell. */
const isBelow = (above: Line, line: Line) => line.y > above.y && line.y - above.y <= line.size * 1.5

/** A cell can have more than one line. Then the next cell starts at its right, as high as its first line. */
function startsRow(lines: Line[], start: number): boolean {
  const first = lines[start]!
  if (first.bits.length > 1) return true
  let right = first.right
  for (let i = start + 1; i < Math.min(lines.length, start + 10); i++) {
    const line = lines[i]!
    if (line.page !== first.page || line.part) return false
    if (line.x > right + first.size * 0.8 && Math.abs(line.y - first.y) < 2) return true
    if (line.bits.length > 1 || !isBelow(lines[i - 1]!, line) || overlap(line, first) <= 0) return false
    right = Math.max(right, line.right)
  }
  return false
}

function tableAt(lines: Line[], start: number): { rows: Row[]; columns: number; end: number } | undefined {
  const { page, size } = lines[start]!
  const columns: Span[] = []
  const rows: Row[] = []

  /** The column of each piece of a line. Undefined if it doesn't stand in our columns, like the paragraph after the table. */
  const place = (bits: Span[], mayAdd: boolean): number[] | undefined => {
    const places: number[] = []
    for (const bit of bits) {
      const hits = columns.flatMap((column, i) => (overlap(bit, column) > size * 0.5 ? [i] : []))
      if (hits.length > 1) return
      let at = hits[0] ?? columns.findIndex((column) => overlap(bit, column) > -size * 0.8)
      if (at < 0) {
        if (!mayAdd) return
        at = columns.filter(({ x }) => x < bit.x).length
        columns.splice(at, 0, { x: bit.x, right: bit.right })
        for (const row of rows) {
          row.cells.splice(at, 0, '')
          if (row.column >= at) row.column++
        }
      }
      if (at <= (places.at(-1) ?? -1)) return
      columns[at] = { x: Math.min(columns[at]!.x, bit.x), right: Math.max(columns[at]!.right, bit.right) }
      places.push(at)
    }
    return places
  }

  for (let i = start; i < lines.length; i++) {
    const line = lines[i]!
    const row = rows.at(-1)
    if (line.page !== page || line.part || line.size > size * 1.15 || line.size < size * 0.75) break
    if (row && line.y - row.bottom > size * 3.5) break
    const places = place(line.bits, line.bits.length > 1 || rows.length < 2)
    if (!places) break
    const column = places[0]!
    const isNextCell = row && column > row.column && line.y <= row.bottom + 2 && line.y >= row.top - size * 6
    const isSameCell = row && column === row.column && (line.bits.length === 1 || column > 0) && isBelow({ ...line, y: row.y }, line)
    if (row && (isNextCell || isSameCell)) {
      places.forEach((at, k) => (row.cells[at] = `${row.cells[at] ?? ''} ${line.bits[k]!.text}`.trim()))
      row.column = places.at(-1)!
      row.y = line.y
      row.top = Math.min(row.top, line.y)
      row.bottom = Math.max(row.bottom, line.y)
      row.end = i + 1
    } else {
      if (row && line.y <= row.bottom) break
      const cells: string[] = []
      places.forEach((at, k) => (cells[at] = line.bits[k]!.text))
      rows.push({ first: line, end: i + 1, cells, column: places.at(-1)!, y: line.y, top: line.y, bottom: line.y })
    }
  }

  // A short line after the table can look like one more row with only its first cell.
  const filled = ({ cells }: Row) => cells.filter(Boolean).length
  while (rows.length && filled(rows.at(-1)!) < 2) rows.pop()
  const full = rows.filter((row) => filled(row) > 1).length
  if (columns.length < 2 || full < (columns.length === 2 ? 3 : 2) || full < rows.length / 2) return
  return { rows, columns: columns.length, end: rows.at(-1)!.end }
}

export function withTables(lines: Line[]): Line[] {
  const result: Line[] = []
  // The PDF's own parts have numbers above 0, ours are below.
  let id = 0
  for (let i = 0; i < lines.length;) {
    const table = !lines[i]!.part && startsRow(lines, i) ? tableAt(lines, i) : undefined
    if (!table) {
      result.push(lines[i++]!)
      continue
    }
    const number = --id
    for (const { first, cells } of table.rows) {
      const all = Array.from({ length: table.columns }, (_, k) => cells[k] ?? '')
      result.push({ ...first, text: all.filter(Boolean).join(' '), cells: all, part: { id: --id, kind: 'row', table: number } })
    }
    i = table.end
  }
  return result
}
