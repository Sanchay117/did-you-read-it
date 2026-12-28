/**
 * Runs a command against the live preview database instead of the one on this computer:
 *
 *   node scripts/with-preview.mjs npx vitest run tests/rules.test.ts
 *
 * It needs your own AWS sign-in, only to look up two values. Neither is a secret:
 * the live site gives both to every visitor.
 */
import { execFileSync, spawnSync } from 'node:child_process'

const asked = ['amplifygen3', 'backend', 'info', '-e', 'preview', '--region', 'ap-south-1', '--output', 'json']
const { BackendUrl, PublishableKey } = JSON.parse(execFileSync('aws', asked, { encoding: 'utf8' }))

const [command, ...args] = process.argv.slice(2)
const { status } = spawnSync(command, args, {
  stdio: 'inherit',
  env: { ...process.env, AMPLIFY_BACKEND_URL: BackendUrl, AMPLIFY_BACKEND_PUBLISHABLE_KEY: PublishableKey },
})
process.exit(status ?? 1)
