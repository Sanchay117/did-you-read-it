/**
 * Finds the characters in code that you can't see: spaces that aren't normal spaces,
 * characters with no width, and ones that make the text around them run backwards.
 *
 * We never remove them. We put their number there instead, like U+202E, because a line
 * can do something else than it seems to do.
 */

/** Scripts where an invisible joiner is part of writing a word correctly. */
const JOINED = ['Arabic', 'Syriac', 'Mongolian', 'Devanagari', 'Bengali', 'Gurmukhi', 'Gujarati', 'Oriya', 'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Sinhala', 'Khmer', 'Myanmar']
  .map((name) => `\\p{Script=${name}}`).join('')

/** The parts of an emoji are held together by hidden characters, and that is fine. */
const EMOJI = String.raw`\p{Extended_Pictographic}[\ufe0e\ufe0f]?\p{Emoji_Modifier}?`

const PARTS = new RegExp([
  String.raw`\u{1f3f4}[\u{e0030}-\u{e007a}]+\u{e007f}`, // the flags of England, Scotland and Wales
  String.raw`${EMOJI}(?:\u200d${EMOJI})*`,
  String.raw`[0-9#*]\ufe0f?\u20e3`,
  String.raw`(?<=[${JOINED}])[\u200c\u200d](?=[${JOINED}])`,
  String.raw`(?<hidden>(?![\t\n ])[\p{Cc}\p{Z}\p{Default_Ignorable_Code_Point}\u2800\ufff9-\ufffb])`,
].join('|'), 'gu')

/** Quick to rule out: nearly all code has none of these. */
const NONE = /^[\t\n\x20-\x7e]*$/

export interface Hidden {
  code: string
}

/** The text in parts, with each hidden character as its number. */
export function showHidden(text: string): (string | Hidden)[] {
  if (NONE.test(text)) return [text]
  const parts: (string | Hidden)[] = []
  let from = 0
  for (const match of text.matchAll(PARTS)) {
    if (!match.groups?.hidden) continue
    if (match.index > from) parts.push(text.slice(from, match.index))
    parts.push({ code: `U+${match[0].codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}` })
    from = match.index + match[0].length
  }
  if (from < text.length) parts.push(text.slice(from))
  return parts
}

/** The same as one plain text, for titles. */
export const visible = (text: string) => showHidden(text).map((part) => (typeof part === 'string' ? part : part.code)).join('')
