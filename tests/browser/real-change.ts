/** Small changes made with real git, with the odd things that a change can have. */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

// Nobody's own git settings may change the result.
const env = {
  ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@example.com',
}
const folder = mkdtempSync(join(tmpdir(), 'real-change-'))
const git = (...args: string[]) => execFileSync('git', args, { cwd: folder, env, encoding: 'utf8' })
const put = (path: string, text: string | Buffer) => {
  mkdirSync(dirname(join(folder, path)), { recursive: true })
  writeFileSync(join(folder, path), text)
}
const many = (n: number, line: (i: number) => string) => Array.from({ length: n }, (_, i) => line(i + 1)).join('')

git('init', '-q', '-b', 'main')
put('src/shop/payments.ts', 'export function pay(amount: number) {\n\tif (amount > 0) {\n\t\treturn charge(amount)\n\t}\n}\n')
put('src/auth.ts', many(300, (i) => `export const rule${i} = check(${i})\n`))
put('windows.txt', many(12, (i) => `line ${i}\r\n`))
put('old.ts', many(40, (i) => `old ${i}\n`))
put('before.ts', many(60, (i) => `same ${i}\n`))
put('package-lock.json', '{}\n')
put('logo.png', Buffer.from([137, 80, 78, 71, 0, 1]))
put('one.ts', 'one\n')
git('add', '-A')
git('commit', '-qm', 'Start')
git('switch', '-qc', 'work')

put('src/access level.ts', [
  'const accessLevel = "user"',
  'if (accessLevel !== "user\u202e \u2066// Check if admin\u2069 \u2066") {',
  '\tgrant(`<img src=x onerror="window.hacked=1">`)',
  '}',
  'const\u00a0total\u200b = 0',
  '',
].join('\n'))
put('src/shop/payments.ts', 'export function pay(amount: number) {\n\tif (amount > 0) {\n\t\tlog("café, ₹%s", amount)   \n\t\treturn charge(amount)\n\t}\n\treturn 0\n}\n')
put('src/auth.ts', many(300, (i) => `export const rule${i} = check(${i === 7 || i === 250 ? i + 1 : i})\n`))
put('windows.txt', many(12, (i) => (i === 5 ? 'line five\r\n' : `line ${i}\r\n`)))
git('rm', '-q', 'old.ts')
git('mv', 'before.ts', 'after.ts')
put('package-lock.json', '{ "a": 1 }\n')
put('logo.png', Buffer.from([137, 80, 78, 71, 0, 2]))
git('add', '-A')

/** Four files to read, 13 lines. Four more that aren't counted: a lock file, an image, a deleted file and one that was only renamed. */
export const CHANGE = git('diff', 'main')
export const ONLY_A_LOCK_FILE = git('diff', 'main', '--', 'package-lock.json')

put('one.ts', 'one\ntwo\n')
export const ONE_LINE = git('diff', '--', 'one.ts')
rmSync(folder, { recursive: true })

export const FILES = ['src/access level.ts', 'src/auth.ts', 'src/shop/payments.ts', 'windows.txt']

/** A new file that is as long as you like. */
export const newFile = (path: string, lines: number) => [
  `diff --git a/${path} b/${path}`, 'new file mode 100644', 'index 0000000..1234567', '--- /dev/null', `+++ b/${path}`,
  `@@ -0,0 +1,${lines} @@`, many(lines, (i) => `+export const line${i} = ${i} // a line of code, about as long as most\n`),
].join('\n')

/** A name and a line that are far too long for a phone. */
export const LONG = newFile('packages/customer-onboarding-service/src/components/registration-form/RegistrationFormValidationMessages.test.tsx', 2)
  .replace('line1 = 1', `address = "https://example.com/${'a1b2c3d4'.repeat(60)}"`)
