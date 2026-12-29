/**
 * "Ask someone to read it first": the person who will receive a document sends this link
 * to the person who is about to send it. The name is in the part after the #, which
 * browsers don't send to any server, so we never see who asked.
 */
const MARK = 'asked-by='
const LONGEST_NAME = 40

/** One short line. Anyone can type anything here, so nothing in it can hide or turn text around. */
export const cleanName = (name: string) =>
  [...name.replace(/[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '').replace(/[\p{Cc}\s]+/gu, ' ').trim()]
    .slice(0, LONGEST_NAME).join('').trim()

/** Chat apps leave out a dot at the end of a link, and turn * and _ into bold and italics. */
const encode = (name: string) =>
  encodeURIComponent(name).replace(/[!'()*._~-]/g, (sign) => `%${sign.charCodeAt(0).toString(16).toUpperCase()}`)

export const askPart = (name: string) => MARK + encode(cleanName(name))

/** Who asked, or null when this isn't such a link. */
export function readAskPart(part: string): string | null {
  if (!part.startsWith(MARK)) return null
  try {
    return cleanName(decodeURIComponent(part.slice(MARK.length))) || null
  } catch {
    return null
  }
}

export const sayAsked = (name: string) => `${name} asked you to read this here before you send it.`
