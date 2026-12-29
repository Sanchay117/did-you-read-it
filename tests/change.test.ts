/** Reading a code change. The changes here come from real git, and git's own counts are the answer sheet. */
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { hasChangeInside, linesIn, MOST_FILES, patchOf, readChange, shortName, type Change, type Trouble, type Why } from '../src/change.ts'
import { showHidden, visible } from '../src/hidden.ts'
import { splitDocument } from '../src/split.ts'

// Nobody's own git settings may change the result.
const env = {
  ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@example.com',
}
const gitIn = (folder: string) => (...args: string[]) =>
  execFileSync('git', args, { cwd: folder, env, encoding: 'utf8', maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'pipe'] })

const folder = mkdtempSync(join(tmpdir(), 'a-change-'))
const git = gitIn(folder)
const put = (path: string, text: string | Buffer) => {
  mkdirSync(dirname(join(folder, path)), { recursive: true })
  writeFileSync(join(folder, path), text)
}
const numbered = (from: number, to: number, end = '\n') =>
  Array.from({ length: to - from + 1 }, (_, i) => `line ${from + i}${end}`).join('')
const picture = (last: number) => Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3, last])

const ODD_NAMES = ['with space.ts', 'two  spaces b/x.ts', 'quote"s.ts', 'tab\there.ts', 'back\\slash.ts', 'café.ts', '計画.ts', '🙂.ts', 'a/b/a/b.ts', '-- .ts', ' starts with a space.ts']

beforeAll(() => {
  git('init', '-q', '-b', 'main')
  put('src/pay.ts', 'function pay(amount) {\n\tif (amount) {\n\t\treturn amount\n\t}\n}\n')
  put('windows.txt', numbered(1, 30, '\r\n'))
  put('ends.txt', numbered(1, 12))
  put('long.ts', numbered(1, 300))
  put('gone.ts', numbered(1, 7))
  put('moved.ts', numbered(1, 40))
  put('moved-and-changed.ts', numbered(100, 160))
  put('moved.png', picture(1))
  put('logo.png', picture(1))
  put('icon.svg', '<svg/>\n')
  put('run.sh', 'echo hi\n')
  put('run-and-change.sh', 'echo hi\n')
  put('link-soon.ts', numbered(1, 5))
  put('looks-like-headers.sql', '-- a comment\n-- b/x\n++ not a header\nselect 1;\n@@ -1,2 +1,2 @@\ndiff --git a/x b/x\n')
  put('no-newline.txt', 'one\ntwo')
  put('package-lock.json', '{ "a": 1 }\n')
  put('dist/app.js', 'x\n')
  for (const name of ODD_NAMES) put(`odd/${name}`, 'before\n')
  git('add', '-A')
  git('commit', '-q', '-m', 'Start')
  git('switch', '-q', '-c', 'work')

  put('src/pay.ts', 'function pay(amount) {\n\tif (amount) {\n\t\tlog("café, ₹%s", amount)   \n\t\treturn amount\n\t}\n\treturn 0\n}\n')
  put('windows.txt', numbered(1, 30, '\r\n').replace('line 7\r', 'line seven\r'))
  put('ends.txt', numbered(1, 12, '\r\n'))
  put('long.ts', numbered(1, 300).replace('line 3\n', '').replace('line 150\n', 'line 150\nnew\nnew\n').replace('line 299\n', ''))
  put('new.ts', numbered(1, 25))
  put('new-one-line.ts', 'only one')
  put('new-empty.ts', '')
  put('blank-lines-at-the-end.ts', 'text\n\n\n\n')
  git('rm', '-q', 'gone.ts')
  mkdirSync(join(folder, 'deep down'))
  git('mv', 'moved.ts', 'deep down/moved here.ts')
  git('mv', 'moved.png', 'moved too.png')
  git('mv', 'moved-and-changed.ts', 'changed.ts')
  put('changed.ts', numbered(100, 160).replace('line 130\n', 'line one hundred and thirty\n'))
  put('logo.png', picture(2))
  put('letters.woff2', picture(3))
  put('icon.svg', '<svg><path/></svg>\n')
  chmodSync(join(folder, 'run.sh'), 0o755)
  chmodSync(join(folder, 'run-and-change.sh'), 0o755)
  put('run-and-change.sh', 'echo hello\n')
  rmSync(join(folder, 'link-soon.ts'))
  symlinkSync('long.ts', join(folder, 'link-soon.ts'))
  put('looks-like-headers.sql', '++ b/x\n++ not a header\nselect 2;\n@@ -9,9 +9,9 @@\ndiff --git a/y b/y\n')
  put('no-newline.txt', 'one\ntwo\nthree')
  put('package-lock.json', '{ "a": 2 }\n')
  put('dist/app.js', 'y\n')
  for (const name of ODD_NAMES) put(`odd/${name}`, 'after\nand more\n')
  git('add', '-A')
})
afterAll(() => rmSync(folder, { recursive: true, force: true }))

const read = (text: string): Change => {
  const change = readChange(text)
  if (!change || 'trouble' in change) throw new Error(`not a change we can take: ${JSON.stringify(change)}`)
  return change
}
const troubleIn = (text: string) => (readChange(text) as Trouble | null)?.trouble

/** Lines added and removed for each name. */
type Counts = Record<string, [added: number, removed: number]>
function ours({ sections, aside }: Change): Counts {
  const counts: Counts = {}
  for (const { path, added, removed } of [...aside, ...sections.map(patchOf)]) {
    // A file that was deleted and made again is one line in git's list.
    const [a, r] = counts[path] ?? [0, 0]
    counts[path] = [a + added, r + removed]
  }
  return counts
}

/** `git diff --numstat -z`: added, removed and name, or two more parts with the names when it was renamed. */
function gitCounts(output: string): Counts {
  const parts = output.split('\0')
  const counts: Counts = {}
  for (let i = 0; i < parts.length - 1; i++) {
    const [, added, removed, path] = /^(\S+)\t(\S+)\t([^]*)$/.exec(parts[i]!)!
    counts[path || parts[(i += 2)]!] = [Number(added) || 0, Number(removed) || 0]
  }
  return counts
}

describe('the same files and the same counts as git', () => {
  const settings: Record<string, string[]> = {
    'as it comes': [],
    'without the a/ and b/': ['-c', 'diff.noprefix=true'],
    'with other letters instead of a/ and b/': ['-c', 'diff.mnemonicPrefix=true'],
    'with accents written out': ['-c', 'core.quotePath=false'],
    'with much more around each change': ['-c', 'diff.context=25'],
    'with nothing around each change': ['-c', 'diff.context=0'],
    'without spaces on empty lines': ['-c', 'diff.suppressBlankEmpty=true'],
    'with whole files as letters': ['-c', 'diff.renames=copies'],
  }
  test.each(Object.entries(settings))('%s', (name, setting) => {
    const options = name.includes('letters') && !name.includes('other') ? ['--binary'] : []
    const change = read(git(...setting, 'diff', ...options, 'main'))
    expect(ours(change)).toEqual(gitCounts(git(...setting, 'diff', '--numstat', '-z', 'main')))
  })

  test('every change this app itself was built with', () => {
    const here = gitIn('.')
    let commits: string[] = []
    try {
      commits = here('log', '--no-merges', '--format=%H %P').trim().split('\n').filter((line) => line.length > 41)
    } catch { /* downloaded without its history */ }
    for (const [commit = '', parent = ''] of commits.map((line) => line.split(' '))) {
      const change = readChange(here('diff', parent, commit))
      const files = change && 'trouble' in change ? null : change
      if (files) expect(ours(files)).toEqual(gitCounts(here('diff', '--numstat', '-z', parent, commit)))
      else expect(change).toMatchObject({ trouble: expect.stringMatching(/^(?:nothing|size|files)$/) })
    }
  })
})

describe('nothing is lost or changed', () => {
  test('put back together, the sections are the text that went in', () => {
    const all = git('diff', 'main')
    const { sections, aside } = read(all)
    const first = (path: string) => all.split('\n').findIndex((line) => line.startsWith('diff --git ') && line.includes(path))
    expect(first('package-lock.json')).toBeGreaterThan(0)
    let rest = all
    for (const { text } of sections) {
      expect(rest).toContain(text)
      rest = rest.replace(text, '')
    }
    // What is left belongs to the files in the separate list.
    expect(rest.match(/^diff --git /gm)).toHaveLength(aside.length)
  })

  test('tabs, spaces at the end of a line and Windows line ends are still there', () => {
    const { sections } = read(git('diff', 'main'))
    const file = (path: string) => sections.find(({ heading }) => heading === path)!
    expect(file('src/pay.ts').text).toContain('+\t\tlog("café, ₹%s", amount)   \n')
    expect(file('windows.txt').text).toContain('+line seven\r\n')
    expect(patchOf(file('src/pay.ts')).pieces[0]!.runs.find((run) => run.kind === 'added')!.lines).toEqual(['\t\tlog("café, ₹%s", amount)   '])
  })

  test('from a Windows clipboard, where every line has a carriage return added', () => {
    const text = git('diff', 'main')
    expect(readChange(text.replaceAll('\n', '\r\n'))).toEqual(readChange(text))
  })

  test('a file that only changed its line ends shows it', () => {
    const ends = read(git('diff', 'main')).sections.find(({ heading }) => heading === 'ends.txt')!
    const [removed, added] = patchOf(ends).pieces[0]!.runs
    expect(removed!.lines[0]).toBe('line 1')
    expect(added!.lines[0]).toBe('line 1\r')
  })
})

describe('the end is missing', () => {
  test('cut after any line, we notice it, unless it was the end of a file', () => {
    const lines = git('diff', 'main').slice(0, -1).split('\n')
    const missed: string[] = []
    for (let end = 2; end < lines.length; end++) {
      if (troubleIn(lines.slice(0, end).join('\n')) === 'broken') continue
      // A piece can end right before git's remark about the last line, or a file right after its permissions.
      if (/^(?:diff --git |@@ |\\ |index )/.test(lines[end]!)) continue
      missed.push(`${end}: ${lines[end - 1]}`)
    }
    expect(missed).toEqual([])
  })

  test('a line that got lost in the middle is noticed, and we say in which file', () => {
    const lines = git('diff', 'main', '--', 'long.ts').split('\n')
    expect(readChange(lines.filter((line) => line !== '+new' ).join('\n'))).toEqual({ trouble: 'broken', path: 'long.ts' })
    expect(troubleIn(lines.map((line) => (line === ' line 6' ? 'line 6' : line)).join('\n'))).toBe('broken')
  })

  test('the last line break may be gone, and blank lines may have lost their space', () => {
    const text = 'diff --git a/x b/x\nindex 1234567..89abcde 100644\n--- a/x\n+++ b/x\n@@ -1,5 +1,6 @@\n one\n+two\n three\n \n \n \n'
    for (const pasted of [text, text.slice(0, -1), text.replace(/ +$/gm, '')]) {
      const { sections } = read(pasted)
      expect(linesIn(sections[0]!)).toBe(1)
      expect(patchOf(sections[0]!).pieces[0]!.runs.at(-1)!.lines).toEqual(['three', '', '', ''])
    }
  })
})

describe('files nobody reads are in a separate list', () => {
  test('with the reason, and never in the sections', () => {
    const { aside } = read(git('diff', 'main'))
    const why = Object.fromEntries(aside.map((file) => [file.path, file.why]))
    expect(why).toEqual({
      'gone.ts': 'deleted', 'link-soon.ts': 'deleted',
      'deep down/moved here.ts': 'renamed', 'moved too.png': 'renamed',
      'new-empty.ts': 'empty', 'run.sh': 'mode',
      'package-lock.json': 'lock', 'dist/app.js': 'built',
      'logo.png': 'image', 'icon.svg': 'image', 'letters.woff2': 'binary',
    })
    expect(aside.find(({ path }) => path === 'deep down/moved here.ts')).toMatchObject({ from: 'moved.ts', added: 0, removed: 0 })
    expect(aside.find(({ path }) => path === 'gone.ts')).toMatchObject({ added: 0, removed: 7 })
  })

  test('a renamed file with changes is one to read, and says its old name', () => {
    const { sections } = read(git('diff', 'main'))
    const patch = patchOf(sections.find(({ heading }) => heading === 'changed.ts')!)
    expect(patch).toMatchObject({ how: 'renamed', from: 'moved-and-changed.ts', added: 1, removed: 1 })
    expect(patchOf(sections.find(({ heading }) => heading === 'run-and-change.sh')!).mode).toBe('100644 to 100755')
  })

  const whyFor = (path: string): Why | null => {
    const text = `diff --git a/${path} b/${path}\nindex 1234567..89abcde 100644\n--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n-a\n+b`
    const change = readChange(text)
    return change && 'trouble' in change && change.trouble === 'nothing' ? change.aside[0]!.why : null
  }
  test.each([
    ['lock', 'yarn.lock shop/pnpm-lock.yaml Cargo.lock go.sum uv.lock Podfile.lock Package.resolved gradle.lockfile .terraform.lock.hcl npm-shrinkwrap.json flake.lock'],
    ['built', 'dist/a.js node_modules/x/index.js site/jquery.min.js style-min.css app.js.map api.pb.go api_pb2.py models.g.dart Form.Designer.cs types.generated.ts src/__generated__/q.ts'],
    ['image', 'a.png b/c.JPG icon.svg favicon.ico'],
    [null, 'package.json src/lock.ts block.go src/distance.ts minify.js admin.js build/tasks.js vendor/pay.go map.ts treasure.map.md src/images.ts tests/__snapshots__/a.snap CHANGELOG.md generated.ts'],
  ] as const)('%s', (why, paths) => {
    for (const path of paths.split(' ')) expect([path, whyFor(path)]).toEqual([path, why])
  })

  test('saying "generated" inside a file changes nothing', () => {
    const text = 'diff --git a/pay.ts b/pay.ts\nindex 1234567..89abcde 100644\n--- a/pay.ts\n+++ b/pay.ts\n@@ -1 +1 @@\n-a\n+// Code generated by a tool. DO NOT EDIT. @generated'
    expect(read(text).sections).toHaveLength(1)
  })

  test('with only a lock file there is nothing to go through, and we say so', () => {
    expect(readChange(git('diff', 'main', '--', 'package-lock.json'))).toEqual({
      trouble: 'nothing', aside: [{ path: 'package-lock.json', why: 'lock', added: 1, removed: 1 }],
    })
  })
})

describe('other ways to get one', () => {
  test('a .patch file and `git show`: the message becomes the title, and the author stays out', () => {
    git('commit', '-q', '-m', 'Charge the right amount\n\nBecause it was wrong.\n\n- one\n- two')
    for (const text of [git('show'), git('show', '--stat', '-p', '--format=fuller'), git('format-patch', '-1', '--stdout')]) {
      const change = read(text)
      expect(change.title).toBe('Charge the right amount')
      expect(ours(change)).toEqual(gitCounts(git('diff', '--numstat', '-z', 'main')))
      expect(JSON.stringify(change)).not.toContain('example.com')
    }
  })

  test('a .patch file with the same file in two commits is refused, because it would count twice', () => {
    put('src/pay.ts', 'changed again\n')
    git('commit', '-qam', 'Again')
    expect(readChange(git('format-patch', '-2', '--stdout'))).toEqual({ trouble: 'twice', path: 'src/pay.ts' })
    expect(troubleIn(git('diff', 'main'))).toBeUndefined()
  })

  test('from other tools, without git’s own lines', () => {
    const change = read('--- old/pay.ts\t2026-12-01 10:00:00\n+++ new/pay.ts\t2026-12-28 10:00:00\n@@ -1,2 +1,2 @@\n one\n-two\n+2\n--- a/x.ts\n+++ b/x.ts\n@@ -0,0 +1 @@\n+x\n')
    expect(ours(change)).toEqual({ 'new/pay.ts': [1, 1], 'x.ts': [1, 0] })
    expect(read('Index: pay.ts\n===================================================================\n--- pay.ts\t(revision 1)\n+++ pay.ts\t(working copy)\n@@ -1 +1 @@\n-a\n+b').sections[0]!.heading).toBe('pay.ts')
  })

  test('in the middle of a merge, or with colours in it, we say what to do instead', () => {
    expect(troubleIn('diff --cc pay.ts\nindex 1234567,2345678..0000000\n--- a/pay.ts\n+++ b/pay.ts\n@@@ -1,1 -1,1 +1,5 @@@\n++<<<<<<< HEAD\n +a')).toBe('merge')
    expect(troubleIn(git('-c', 'color.ui=always', 'diff', 'main'))).toBe('colours')
  })
})

describe('a document stays a document', () => {
  const small = 'diff --git a/x b/x\nindex 1234567..89abcde 100644\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b\n'
  test.each([
    ['with a bit of code in it', `# Fixing the slow report\n\nWe change one line:\n\n\`\`\`diff\n${small}\`\`\`\n\nThat makes it fast.`],
    ['that starts with a change and goes on in words', `${small}\nThis is what I would like to do. What do you think?`],
    ['that starts with a word like "commit"', 'commit to the plan by Friday\n\nThen we talk.'],
    ['about a commit', `commit f018f11\n\nThis one broke the page. The change was:\n\n${small}`],
    ['with settings at the top', '---\ntitle: Plan\n---\n\n# Plan\n\nText.'],
    ['about git itself', 'diff --git is the line that git prints first.\n\nAfter that come the names.'],
    ['with a list', '- one\n- two\n+ three'],
    ['with a line and signs', '--- Agenda ---\n+++ New +++\n\nText'],
    ['with nothing in it', '  \n\n '],
  ])('%s', (_, text) => {
    expect(readChange(text)).toBeNull()
  })

  test('we explain it only when nearly all of it is a change', () => {
    const all = git('diff', 'main')
    expect(hasChangeInside(`Here is my change:\n\n${all}`)).toBe(true)
    expect(hasChangeInside(`${all}\nme@laptop shop %`)).toBe(true)
    expect(hasChangeInside(`# Plan\n\n${'A line of ordinary text about the plan.\n'.repeat(30)}\n${small}`)).toBe(false)
    expect(hasChangeInside('- one\n- two\n- three')).toBe(false)
  })
})

describe('too big', () => {
  const file = (i: number, lines = 1) =>
    `diff --git a/f${i}.ts b/f${i}.ts\nnew file mode 100644\nindex 0000000..1234567\n--- /dev/null\n+++ b/f${i}.ts\n@@ -0,0 +1,${lines} @@\n${'+export const one = 1 // a line of code\n'.repeat(lines)}`

  test('80 files are fine, 81 are not, and files nobody reads don’t count', () => {
    const lock = file(0).replaceAll('f0.ts', 'yarn.lock')
    const many = Array.from({ length: MOST_FILES }, (_, i) => file(i)).join('')
    expect(read(many + lock).sections).toHaveLength(80)
    expect(readChange(many + lock + file(80))).toEqual({ trouble: 'files', count: 81 })
  })

  test('about 12,000 lines are fine, and 20,000 are not', () => {
    expect(read(file(1, 12_000)).sections).toHaveLength(1)
    expect(readChange(file(1, 20_000))).toMatchObject({ trouble: 'size', bytes: expect.any(Number) })
  })
})

describe('names', () => {
  test('a file is called by its last part, or by more when two would sound the same', () => {
    const all = ['shop/pay.ts', 'shop/index.ts', 'mail/index.ts', 'index.ts', 'a/shop/index.ts']
    expect(all.map((path) => shortName(path, all))).toEqual(['pay.ts', 'shop/index.ts', 'mail/index.ts', 'index.ts', 'a/shop/index.ts'])
  })

  test('without a message, the title is the largest file', () => {
    expect(read(git('diff', 'main', '--', 'long.ts', 'new.ts', 'src')).title).toBe('new.ts and 2 more files')
    expect(read(git('diff', 'main', '--', 'long.ts', 'new.ts')).title).toBe('new.ts and 1 more file')
    expect(read(git('diff', 'main', '--', 'long.ts')).title).toBe('long.ts')
  })

  test('a change isn’t named after its tests, unless there is nothing else in it', () => {
    const file = (path: string, lines: number) => `--- /dev/null\n+++ b/${path}\n@@ -0,0 +1,${lines} @@\n${'+x\n'.repeat(lines)}`
    const titleOf = (...files: [string, number][]) => read(files.map(([path, lines]) => file(path, lines)).join('')).title
    for (const tests of [
      'tests/pay.ts', 'src/__tests__/pay.tsx', 'spec/pay_spec.rb', 'src/pay.test.mjs', 'pay.spec.ts', 'pay-test.js',
      'pay_test.go', 'app/test_pay.py', 'src/test/java/PayTest.java', 'src/PayTests.cs', 'e2e/pay.ts', 'pay/testdata/a.json',
    ]) {
      expect(titleOf([tests, 90], ['src/charge.ts', 3])).toBe('charge.ts and 1 more file')
      expect(titleOf([tests, 90])).toBe(tests.split('/').at(-1))
    }
    // These only look a little like tests.
    for (const code of ['src/latest.ts', 'src/contest.ts', 'src/inspector.ts', 'greatest_hits.py', 'src/attestation/key.ts']) {
      expect(titleOf([code, 90], ['src/pay.ts', 3])).toBe(`${code.split('/').at(-1)} and 1 more file`)
    }
  })
})

test('a section that isn’t a change is shown as it is, and never breaks the page', () => {
  for (const text of ['', 'just words', 'diff --git a/x b/x\n@@ -1,9 +1,9 @@\n+x', '@@ -1 +1 @@\n-a\n+b\nand something hidden behind it']) {
    const patch = patchOf({ heading: 'x', text })
    expect(patch).toMatchObject({ path: 'x', added: 0, removed: 0 })
    expect(patch.pieces.flatMap((piece) => piece.runs.flatMap((run) => run.lines)).join('\n')).toBe(text)
  }
})

test('as a document, a change still opens', () => {
  expect(splitDocument(git('diff', 'main')).sections.length).toBeGreaterThan(0)
})

describe('hidden characters', () => {
  const codes = (text: string) => showHidden(text).filter((part) => typeof part !== 'string').map(({ code }) => code)
  test.each([
    ['text that runs backwards', 'if (isAdmin\u202e \u2066) {', ['U+202E', 'U+2066']],
    ['spaces with no width', 'pay\u200bment\u200d x\ufeff', ['U+200B', 'U+200D', 'U+FEFF']],
    ['spaces that aren’t normal', 'a\u00a0b\u2003c\u3000', ['U+00A0', 'U+2003', 'U+3000']],
    ['letters nobody can see', 'const \u3164 = 1, \u115f', ['U+3164', 'U+115F']],
    ['control characters', 'a\u001b[31m\u0007\r', ['U+001B', 'U+0007', 'U+000D']],
    ['hidden messages', 'hi\u{e0068}\u{e0069} a\ufe01', ['U+E0068', 'U+E0069', 'U+FE01']],
  ])('%s', (_, text, expected) => {
    expect(codes(text)).toEqual(expected)
  })

  test.each([
    ['ordinary code', '\tconst a = "b" // 100%\n'],
    ['other languages', 'naïve 計画 Übung योजना क्‍ष क्‌ष می‌خواهم ไทย'],
    ['emoji', '👩🏽‍💻 ❤️‍🔥 🏳️‍🌈 👁️‍🗨️ ✔️ 1️⃣ 🇮🇳 🏴󠁧󠁢󠁥󠁮󠁧󠁿 🧑🏽‍🦱 🏃‍➡️'],
  ])('%s has none', (_, text) => {
    expect(codes(text)).toEqual([])
    expect(showHidden(text).join('')).toBe(text)
  })

  test('nothing else about the text changes', () => {
    const text = 'x\u00a0\u00a0y 👩‍💻\u200b'
    const back = showHidden(text).map((part) => (typeof part === 'string' ? part : String.fromCodePoint(parseInt(part.code.slice(2), 16)))).join('')
    expect(back).toBe(text)
    expect(visible('isAdmin\u200b.ts')).toBe('isAdminU+200B.ts')
  })
})
