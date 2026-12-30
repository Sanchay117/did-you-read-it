/**
 * Locks a document in the browser, so what reaches our database is unreadable to us.
 *
 * The key is made here and only ever travels in the part of the link after the #,
 * which browsers don't send to any server. From that one key we make two: one that
 * locks the text, and one that makes a fingerprint of each section.
 */
import { checkAside, type Aside, type CodeExtra } from './change.ts'
import type { Section } from './split.ts'

export interface SealedDocument {
  title: string
  /** One line from the sender, in their own words. */
  note: string
  /** True when it is one of our own examples, so the reader is told. */
  sample: boolean
  sections: Section[]
  /** What the missing sections are called. Only in links from before 31 December 2026, when our page could still cut some. */
  cutNames?: string[]
  /** Only there when the sender asks the reader to check the sections, or the files, that they never opened. */
  tell?: true
  /** Only there when it is a code change. */
  code?: CodeExtra
  /** Only there when the text came out of a PDF, so the reader knows that its pictures are missing. */
  pdf?: true
}

const utf8 = new TextEncoder()

export function toText(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

export function fromText(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

const random = (length: number) => toText(crypto.getRandomValues(new Uint8Array(length)))

/** 128 random bits. Goes in the link. */
export const newKey = () => random(16)

/** 256 random bits. Stays in the sender's browser and proves they are the sender. */
export const newSecret = () => random(32)

async function derive(key: string, purpose: string): Promise<ArrayBuffer> {
  const base = await crypto.subtle.importKey('raw', fromText(key), 'HKDF', false, ['deriveBits'])
  return crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: utf8.encode(`did-you-read-it ${purpose}`) },
    base,
    256,
  )
}

/** The id is mixed in, so a locked text can't be moved to another document's row. */
const lockFor = (id: string, iv: Uint8Array<ArrayBuffer>) => ({ name: 'AES-GCM', iv, additionalData: utf8.encode(id) })

export async function lock(key: string, id: string, document: SealedDocument): Promise<string> {
  const lockKey = await crypto.subtle.importKey('raw', await derive(key, 'text'), 'AES-GCM', false, ['encrypt'])
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const plain = utf8.encode(JSON.stringify({ v: 1, ...document }))
  const locked = new Uint8Array(await crypto.subtle.encrypt(lockFor(id, iv), lockKey, plain))
  const all = new Uint8Array(iv.length + locked.length)
  all.set(iv)
  all.set(locked, iv.length)
  return toText(all)
}

/** Throws if the key is wrong, or if even one character was changed. */
export async function unlock(key: string, id: string, body: string): Promise<SealedDocument> {
  const lockKey = await crypto.subtle.importKey('raw', await derive(key, 'text'), 'AES-GCM', false, ['decrypt'])
  const all = fromText(body)
  const plain = await crypto.subtle.decrypt(lockFor(id, all.slice(0, 12)), lockKey, all.slice(12))
  const { title, note, sample, sections, cutNames, tell, code, pdf } = JSON.parse(new TextDecoder().decode(plain))
  // The list was made in someone else's browser, so we make sure that we can show it.
  const named = Array.isArray(cutNames) && cutNames.every((name) => typeof name === 'string')
  return {
    title, note, sample, sections,
    ...(named && { cutNames }),
    // Our first links kept this with the code.
    ...((tell === true || code?.tell === true) && { tell: true as const }),
    ...(code && { code: { aside: checkAside(code.aside) } }),
    ...(pdf === true && { pdf }),
  }
}

/**
 * One short fingerprint per section. The same text and key always give the same one.
 *
 * For a code change, the list of files that aren't counted is part of every fingerprint.
 * So a file can't be moved to that list after the reading has started.
 */
export async function fingerprints(key: string, sections: Section[], aside?: Aside[]): Promise<string[]> {
  const printKey = await crypto.subtle.importKey(
    'raw', await derive(key, 'sections'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  )
  return Promise.all(
    sections.map(async ({ heading, text }) => {
      const full = await crypto.subtle.sign('HMAC', printKey, utf8.encode(JSON.stringify([heading, text, ...(aside ? [aside] : [])])))
      return toText(new Uint8Array(full, 0, 16))
    }),
  )
}

// The link: https://.../r#<id>.<key>, 22 letters each.

export function linkPart(id: string, key: string): string {
  const bytes = id.replaceAll('-', '').match(/../g)!.map((pair) => parseInt(pair, 16))
  return `${toText(new Uint8Array(bytes))}.${key}`
}

export function readLinkPart(hash: string): { id: string; key: string } | null {
  const match = /^#?([\w-]{22})\.([\w-]{22})$/.exec(hash)
  if (!match) return null
  const hex = Array.from(fromText(match[1]!), (byte) => byte.toString(16).padStart(2, '0')).join('')
  return { id: hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5'), key: match[2]! }
}
