/**
 * Tries to break the database rules of a live site:
 *
 *   npm run test:rules:live https://the-address-of-the-site
 *
 * It needs no AWS account. It takes the database's address and the public key out of
 * the page, because that is all a cheater has too. It deletes what it makes.
 */
import { spawnSync } from 'node:child_process'

const site = process.argv[2]
if (!site) throw new Error('Which site? For example: npm run test:rules:live https://example.com')

const PAIR = /["'`](https:\/\/[\w.-]+\.backend\.amplify\.app)["'`],\s*["'`]([\w.-]+)["'`]/
const files = new Set(['/'])
let pair
for (const file of files) {
  const answer = await fetch(new URL(file, site))
  if (!answer.ok) continue
  const text = await answer.text()
  if ((pair = PAIR.exec(text))) break
  for (const [, name] of text.matchAll(/["'`/]([\w.-]+\.js)["'`]/g)) files.add(`/assets/${name}`)
}
if (!pair) throw new Error(`No database found in the page at ${site}`)

const { status } = spawnSync('npm run test:rules -- --reporter=verbose', {
  shell: true,
  stdio: 'inherit',
  env: { ...process.env, AMPLIFY_BACKEND_URL: pair[1], AMPLIFY_BACKEND_PUBLISHABLE_KEY: pair[2] },
})
process.exit(status ?? 1)
