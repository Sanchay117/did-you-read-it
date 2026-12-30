/** Writes a small PDF by hand, so a test knows exactly what is in it. */

export interface Words {
  text: string
  /** In points, from the left and from the top. */
  x?: number
  y: number
  size?: number
  bold?: boolean
}

/** A round dot that is drawn, not written. Chrome does that for lists. Its middle, and how wide it is. */
export interface Dot {
  dot: number
  x: number
  y: number
}

/** Lines under each other, the first one at y. */
export const lines = (y: number, texts: string[], look: Omit<Words, 'text' | 'y'> = {}): Words[] =>
  texts.map((text, i) => ({ text, y: y + i * 14, ...look }))

interface Kind {
  wide?: boolean
  /** The page is stored on its side, and a viewer turns it back. */
  turned?: boolean
  locked?: boolean
  /** The PDF doesn't say which letter "~" is. */
  gaps?: boolean
}

export function makePdf(pages: (Words | Dot)[][], { wide = false, turned = false, locked = false, gaps = false }: Kind = {}): ArrayBuffer {
  const [width, height] = wide ? [960, 540] : [595, 842]
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}] >>`,
    `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding${gaps ? ` /ToUnicode ${5 + pages.length * 2} 0 R` : ''} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
  ]
  for (const things of pages) {
    const drawn = things.map((thing) => {
      const { x = 72, y } = thing
      const place = turned ? `0 1 -1 0 ${y} ${x}` : `1 0 0 1 ${x} ${height - y}`
      if ('dot' in thing) {
        const [r, k] = [thing.dot / 2, thing.dot * 0.276]
        return `q ${place} cm ${r} 0 m ${r} ${k} ${k} ${r} 0 ${r} c ${-k} ${r} ${-r} ${k} ${-r} 0 c ${-r} ${-k} ${-k} ${-r} 0 ${-r} c ${k} ${-r} ${r} ${-k} ${r} 0 c f Q`
      }
      const { text, size = 11, bold = false } = thing
      return `BT /${bold ? 'B' : 'R'} ${size} Tf ${place} Tm (${text.replace(/[\\()]/g, '\\$&')}) Tj ET`
    }).join('\n')
    const box = turned ? `[0 0 ${height} ${width}] /Rotate 90` : `[0 0 ${width} ${height}]`
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox ${box} /Contents ${objects.length + 2} 0 R /Resources << /Font << /R 3 0 R /B 4 0 R >> >> >>`,
      `<< /Length ${drawn.length} >>\nstream\n${drawn}\nendstream`,
    )
  }
  const letters = 'begincmap 1 begincodespacerange <00> <ff> endcodespacerange 1 beginbfchar <7e> <0001> endbfchar endcmap'
  if (gaps) objects.push(`<< /Length ${letters.length} >>\nstream\n${letters}\nendstream`)
  // Nobody has the password for this one, not even us.
  if (locked) objects.push(`<< /Filter /Standard /V 1 /R 2 /P -4 /O <${'5a'.repeat(32)}> /U <${'a5'.repeat(32)}> >>`)

  let file = '%PDF-1.7\n'
  const places = objects.map((object, i) => {
    const place = file.length
    file += `${i + 1} 0 obj\n${object}\nendobj\n`
    return place
  })
  const end = file.length
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${places.map((place) => `${String(place).padStart(10, '0')} 00000 n \n`).join('')}`
  file += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R${locked ? ` /Encrypt ${objects.length} 0 R /ID [<00> <00>]` : ''} >>\nstartxref\n${end}\n%%EOF`
  return new TextEncoder().encode(file).buffer as ArrayBuffer
}
