/**
 * Reads a code change: the text that `git diff` prints, or that GitHub shows when you
 * add .diff to a pull request's link.
 *
 * Every file becomes one section, and its text is that part of the change exactly as it
 * was pasted. Nothing here cleans it, shortens it, or joins two files.
 *
 * We never guess where a file ends. Each piece of a change starts with a line like
 * "@@ -10,6 +10,8 @@", which says how many lines follow, so we count them. That is also
 * how we notice that something is missing, or that this is a document after all.
 */
import { visible } from './hidden.ts'
import { clean, type Section } from './split.ts'

/** The database takes 80 fingerprints for each link, one per file. */
export const MOST_FILES = 80
/** The database takes 700,000 letters of locked text. This is what fits, with room for the sender's line. */
export const MOST_BYTES = 500_000

/** Lines next to each other that are all added, all removed or all unchanged, without the + or -. */
export interface Run {
  kind: 'added' | 'removed' | 'same' | 'remark'
  lines: string[]
}

/** One piece of a file: the line it starts at, and what git says it is part of. */
export interface Piece {
  line: number
  within: string
  runs: Run[]
}

export interface Patch {
  path: string
  /** The old name, when it was renamed or copied. */
  from: string
  how: 'changed' | 'new' | 'deleted' | 'renamed' | 'copied'
  /** For example "100644 to 100755", when its permissions changed. */
  mode: string
  binary: boolean
  added: number
  removed: number
  pieces: Piece[]
}

/** Why a file is in the separate list: nobody reads it line by line, or there is nothing in it to read. */
const WHYS = ['lock', 'built', 'image', 'binary', 'deleted', 'renamed', 'copied', 'mode', 'empty'] as const
export type Why = (typeof WHYS)[number]

/** A file in the separate list. We keep its name and size, not its text. */
export interface Aside {
  path: string
  why: Why
  added: number
  removed: number
  from?: string
}

export interface Change {
  title: string
  sections: Section[]
  aside: Aside[]
}

/** What makes a link a code change. It is locked together with the text, so even file names stay private. */
export interface CodeExtra {
  aside: Aside[]
  /** True when the sender wants a note at the top with the files they never opened. */
  tell: boolean
}

/** The list behind a link was made in someone else's browser, so we make sure that we can show it. */
export function checkAside(list: Aside[]): Aside[] {
  const isCount = (n: unknown) => Number.isInteger(n) && (n as number) >= 0
  if (!Array.isArray(list) || !list.every(({ path, why, added, removed, from = '' }) =>
    typeof path === 'string' && typeof from === 'string' && WHYS.includes(why) && isCount(added) && isCount(removed),
  )) throw new TypeError('not a list of files')
  return list
}

/** A code change we can't take, and what the sender needs to know about it. */
export type Trouble =
  | { trouble: 'broken' | 'twice'; path: string }
  | { trouble: 'merge' | 'colours' }
  | { trouble: 'nothing'; aside: Aside[] }
  | { trouble: 'files'; count: number }
  | { trouble: 'size'; bytes: number }

// Names --------------------------------------------------------------------------

/** Git puts a name with unusual letters in quotes, and writes each byte of them as \ and three digits. */
function unquote(name: string): string {
  if (!/^"[^]*"$/.test(name)) return name
  const known: Record<string, number> = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13 }
  const bytes = [...name.slice(1, -1).matchAll(/\\([0-7]{3})|\\(.)|([^\\]+)/g)].flatMap(([, digits, letter, plain]) =>
    digits ? [parseInt(digits, 8)] : letter ? [known[letter] ?? letter.charCodeAt(0)] : [...new TextEncoder().encode(plain)],
  )
  return new TextDecoder().decode(new Uint8Array(bytes))
}

const withoutFirstFolder = (path: string) => path.slice(path.indexOf('/') + 1)

/**
 * "diff --git a/my file.ts b/my file.ts" has the same name twice, and spaces in a name
 * are left as they are. So we look for the space that has the same name on both sides.
 */
function nameTwice(line: string): string {
  const names = line.slice('diff --git '.length)
  const quoted = /^("(?:[^"\\]|\\.)*") ("(?:[^"\\]|\\.)*")$/.exec(names)
  const pairs = quoted
    ? [[unquote(quoted[1]!), unquote(quoted[2]!)] as const]
    : [...names.matchAll(/ /g)].map(({ index }) => [names.slice(0, index), names.slice(index + 1)] as const)
  for (const [a, b] of pairs) {
    if (a === b) return a // some people tell git to leave out the a/ and b/
    if (withoutFirstFolder(a) === withoutFirstFolder(b)) return withoutFirstFolder(b)
  }
  return ''
}

/** The name in a line like "+++ b/pay.ts". Other tools put a date behind it, after a tab. */
const nameAfterSigns = (line: string) => unquote(line.slice(4).split('\t')[0]!)

/** "pay.ts", or "shop/pay.ts" when another file has the same name. */
export function shortName(path: string, all: string[]): string {
  const parts = path.split('/')
  for (let i = parts.length - 1; i > 0; i--) {
    const end = parts.slice(i).join('/')
    if (all.filter((other) => other === end || other.endsWith(`/${end}`)).length < 2) return end
  }
  return path
}

// One file -------------------------------------------------------------------------

const PIECE = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?([^]*)$/
const FACT = /^(?:(?:old|new) mode|(?:new|deleted) file mode|(?:rename|copy) (?:from|to)|(?:dis)?similarity index|index|Binary files|Files|GIT binary patch|={9,})(?: |$)/
const SIGNS: Record<string, Run['kind']> = { '+': 'added', '-': 'removed', ' ': 'same', '\\': 'remark' }

interface Reading {
  patch: Patch
  /** The line after this file. */
  end: number
  /** Fewer or other lines than the change itself says there are. */
  broken: boolean
}

function readFile(lines: string[], start: number): Reading | null {
  let i = start
  const first = /^(?:diff -|Index: )/.test(lines[i] ?? '') ? lines[i++]! : ''
  const facts: string[] = []
  while (FACT.test(lines[i] ?? '')) facts.push(lines[i++]!)
  const fact = (name: string) => facts.find((line) => line.startsWith(`${name} `))?.slice(name.length + 1) ?? ''
  if (facts.includes('GIT binary patch')) {
    // The file itself, written as letters. It comes in parts, each with an empty line behind it.
    while (/^(?:literal|delta) \d+$/.test(lines[i] ?? '')) {
      while (lines[i]) i++
      i++
    }
  }
  let [before, after] = ['', '']
  if (lines[i]?.startsWith('--- ') && lines[i + 1]?.startsWith('+++ ') && (first || PIECE.test(lines[i + 2] ?? ''))) {
    [before, after] = [nameAfterSigns(lines[i]!), nameAfterSigns(lines[i + 1]!)]
    i += 2
  }
  if (!facts.length && !after) return null

  const patch: Patch = {
    path: '', from: unquote(fact('rename from') || fact('copy from')), how: 'changed',
    mode: fact('old mode') && fact('new mode') && `${fact('old mode')} to ${fact('new mode')}`,
    binary: facts.some((line) => /^(?:Binary files|Files|GIT binary)/.test(line)),
    added: 0, removed: 0, pieces: [],
  }
  if (fact('rename from')) patch.how = 'renamed'
  else if (fact('copy from')) patch.how = 'copied'
  else if (fact('new file mode') || before === '/dev/null') patch.how = 'new'
  else if (fact('deleted file mode') || after === '/dev/null') patch.how = 'deleted'
  const named = (patch.how === 'deleted' ? before : after).replace(before.startsWith('a/') || after.startsWith('b/') ? /^[ab]\// : '', '')
  patch.path = unquote(fact('rename to') || fact('copy to')) || (first.startsWith('diff --git ') && nameTwice(first)) || named

  // A file without any changed lines is fine when git says why. Otherwise the rest of it is missing.
  const nothingToShow =
    patch.binary
    || (patch.path !== '' && fact('similarity index') === '100%')
    || (patch.mode !== '' && !fact('index'))
    || /(?:^|\.\.)(?:e69d|473a)/.test(fact('index')) // git's number for an empty file
  let broken = !PIECE.test(lines[i] ?? '') && (after !== '' || !nothingToShow)
  for (let match; !broken && (match = PIECE.exec(lines[i] ?? '')); ) {
    const piece: Piece = { line: Number(match[2]), within: match[4]!, runs: [] }
    patch.pieces.push(piece)
    let [old, now] = [Number(match[1] ?? 1), Number(match[3] ?? 1)]
    const add = (kind: Run['kind'], line: string) => {
      const last = piece.runs.at(-1)
      if (last?.kind === kind) last.lines.push(line)
      else piece.runs.push({ kind, lines: [line] })
    }
    i++
    while (old > 0 || now > 0) {
      const line = lines[i]
      // Some editors take the space off an unchanged line that is blank.
      const kind = line === '' || line === '\r' ? 'same' : SIGNS[line?.[0] ?? '']
      if (line === undefined || !kind || (kind === 'added' && !now) || (kind === 'removed' && !old) || (kind === 'same' && !(old && now))) {
        broken = true
        break
      }
      add(kind, line.slice(line === '\r' ? 0 : 1))
      if (kind === 'added' || kind === 'same') now--
      if (kind === 'removed' || kind === 'same') old--
      if (kind === 'added') patch.added++
      if (kind === 'removed') patch.removed++
      i++
    }
    while (lines[i]?.startsWith('\\')) add('remark', lines[i++]!.slice(1))
  }
  return { patch, end: Math.min(i, lines.length), broken }
}

const patches = new WeakMap<Section, Patch>()

/** The file behind a section. Its text came from someone's browser, so if it isn't a change we just show it. */
export function patchOf(section: Section): Patch {
  let patch = patches.get(section)
  if (!patch) {
    const lines = section.text.split('\n')
    const read = readFile(lines, 0)
    const whole = read && !read.broken && read.patch.path === section.heading && !lines.slice(read.end).some((line) => line.trim())
    patch = whole
      ? read.patch
      : {
          path: section.heading, from: '', how: 'changed', mode: '', binary: false, added: 0, removed: 0,
          pieces: [{ line: 0, within: '', runs: [{ kind: 'same', lines }] }],
        }
    patches.set(section, patch)
  }
  return patch
}

/** Lines added plus lines removed. */
export const linesIn = (section: Section) => patchOf(section).added + patchOf(section).removed

// Files nobody reads -----------------------------------------------------------------

/*
 * Only the name decides, and what git says about the file. Never what is written inside:
 * a sender could add "this file is generated" to anything.
 *
 * Folders like build/ and vendor/ are not here, because people keep their own code there too.
 */
const LOCK = /(?:^|\/)(?:package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|bun\.lockb|go\.(?:work\.)?sum|(?:Package|Cartfile)\.resolved|packages\.lock\.json|\.terraform\.lock\.hcl|gems\.locked|[^/]+\.lock(?:file)?)$/
const BUILT = /(?:^|\/)(?:node_modules|bower_components|dist|\.next|\.nuxt|__generated__|__pycache__)\/|[.-]min\.(?:js|mjs|css)$|\.(?:js|mjs|cjs|css|ts)\.map$|\.generated\.[^/]+$|\.pb\.(?:go|cc|h)$|_pb2(?:_grpc)?\.pyi?$|\.g\.(?:dart|cs)$|\.freezed\.dart$|\.designer\.cs$/i
const IMAGE = /\.(?:png|jpe?g|gif|webp|avif|svg|ico|icns|bmp|tiff?|heic)$/i

function whyAside({ path, how, mode, binary, added, removed }: Patch): Why | null {
  if (how === 'deleted') return how
  if (!binary && !added && !removed) return how === 'renamed' || how === 'copied' ? how : mode ? 'mode' : 'empty'
  return LOCK.test(path) ? 'lock' : BUILT.test(path) ? 'built' : IMAGE.test(path) ? 'image' : binary ? 'binary' : null
}

// The whole change ---------------------------------------------------------------------

/** What `git show` puts above a change, and what a .patch file does. */
const SHOWN = /^commit [0-9a-f]{7,64}(?: |$)/
const MAILED = /^From [0-9a-f]{40,64} /

/** The author, the date and the message above a change. Null when there is something else: then it is a document. */
function readCommit(lines: string[], start: number): { subject: string; end: number } | null {
  const mailed = MAILED.test(lines[start]!)
  let end = start + 1
  while (end < lines.length && !/^diff -/.test(lines[end]!) && !SHOWN.test(lines[end]!) && !MAILED.test(lines[end]!)) {
    if (!mailed && !/^(?:$| |---$|[A-Z]\w+: )/.test(lines[end]!)) return null
    end++
  }
  const head = lines.slice(start + 1, end)
  const at = head.findIndex((line) => /^(?:Subject: | {4}\S)/.test(line))
  let words = head[at] ?? ''
  if (mailed) for (let i = at + 1; at >= 0 && head[i]?.startsWith(' '); i++) words += head[i]
  const subject = clean(words.replace(/^Subject: (?:\[PATCH[^\]]*\] )?/, ''))
  return { subject: subject.includes('=?') ? '' : subject.slice(0, 120), end }
}

/** The usual names for tests. They are often the largest file, but they don't say what a change is about. */
const TEST = /(?:^|\/)(?:tests?|__tests__|specs?|e2e|fixtures|testdata)\/|(?:^|\/)test_|[._-](?:test|spec)s?\.|[a-z\d]Tests?\.\w+$/

function titleFor(sections: Section[], paths: string[]): string {
  const code = sections.filter(({ heading }) => !TEST.test(heading))
  const largest = (code.length ? code : sections).reduce((a, b) => (linesIn(b) > linesIn(a) ? b : a))
  const rest = sections.length - 1
  return `${visible(shortName(largest.heading, paths))}${rest ? ` and ${rest} more file${rest === 1 ? '' : 's'}` : ''}`
}

/** The change in this text, what is wrong with it, or null when the text is a document. */
export function readChange(raw: string): Change | Trouble | null {
  const lines = raw.split('\n')
  let i = lines.findIndex((line) => line.trim())
  if (i < 0) return null
  if (/^\u001b\[[\d;]*m(?:diff -|commit )/.test(lines[i]!)) return { trouble: 'colours' }
  // On its clipboard, Windows ends every line with a carriage return. Git never ends a line of its own with one.
  if (lines[i]!.endsWith('\r')) lines.forEach((line, at) => { lines[at] = line.replace(/\r$/, '') })

  const files: { patch: Patch; text: string }[] = []
  let subject = ''
  while (i < lines.length) {
    const line = lines[i]!
    if (!line.trim()) {
      i++
    } else if (SHOWN.test(line) || MAILED.test(line)) {
      const commit = readCommit(lines, i)
      if (!commit) return null
      subject ||= commit.subject
      i = commit.end
    } else if (/^(?:diff --(?:cc|combined) |\* Unmerged path )/.test(line)) {
      return { trouble: 'merge' }
    } else if (files.length && /^-- ?$/.test(line)) {
      i += 2 // a .patch file ends with "-- " and the version of git
    } else {
      const read = readFile(lines, i)
      if (!read) {
        // The first line of one more file and nothing after it: the end got lost. Anything else is prose, so this is a document.
        const lost = files.length > 0 && /^(?:diff --git |--- )/.test(line) && !lines.slice(i + 2).some((later) => later.trim())
        return lost ? { trouble: 'broken', path: nameTwice(line) } : null
      }
      if (read.broken) return { trouble: 'broken', path: read.patch.path }
      files.push({ patch: read.patch, text: lines.slice(i, read.end).join('\n') })
      i = read.end
    }
  }
  if (!files.length) return null

  const made = new Set<string>()
  for (const { patch: { path, how } } of files) {
    // One change can delete a file and make it again, for example as a link to another file.
    if (how === 'deleted') continue
    if (made.has(path)) return { trouble: 'twice', path }
    made.add(path)
  }
  const paths = files.map(({ patch }) => patch.path)

  const sections: Section[] = []
  const aside: Aside[] = []
  for (const { patch, text } of files) {
    const why = whyAside(patch)
    const { path, added, removed, from } = patch
    if (why) aside.push({ path, why, added, removed, ...(from && { from }) })
    else sections.push({ heading: path, text })
  }
  if (!sections.length) return { trouble: 'nothing', aside }
  if (sections.length > MOST_FILES) return { trouble: 'files', count: sections.length }
  const change = { title: subject || titleFor(sections, paths), sections, aside }
  const bytes = new TextEncoder().encode(JSON.stringify(change)).length
  return bytes > MOST_BYTES ? { trouble: 'size', bytes } : change
}

/** True when most of a text is a code change, with other words around it. It stays a document, and we say why. */
export function hasChangeInside(text: string): boolean {
  if (!/^diff --git /m.test(text) || !/^@@ -\d/m.test(text)) return false
  const lines = text.split('\n').filter((line) => line.trim())
  return lines.filter((line) => /^(?:[ +-]|@@ |diff --git |index )/.test(line)).length > lines.length * 0.6
}
