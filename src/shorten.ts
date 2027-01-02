/** Cuts a text short between two words, for a list or a quote. */

export const beginning = (text: string, most: number) => (text.length <= most ? text : `${text.slice(0, most).replace(/[\s,;:(]+\S*$/, '')}…`)
export const ending = (text: string, most: number) => (text.length <= most ? text : `…${text.slice(-most).replace(/^\S*\s/, '')}`)

/**
 * Shows the beginning of a text, or if the words from..to are further on, those words and
 * a few in front of them. A reader who can't see them doesn't know why we show the text at all.
 */
export function around(text: string, [from, to]: [from: number, to: number], most: number): string {
  const short = beginning(text, most)
  if (short === text || to < short.length) return short
  const before = ending(text.slice(0, from), Math.round(most / 3))
  return before + beginning(text.slice(from), most - before.length)
}
