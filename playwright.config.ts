/**
 * Browser tests. Start the backend and the site first (`npm run local`), then
 * `npm run test:browser`. To test the live one: SITE=https://... npm run test:browser
 *
 * To test the finished build on this computer, keep `npm run local` running and then:
 *
 *   AMPLIFY_BACKEND_URL=http://localhost:3001 AMPLIFY_BACKEND_PUBLISHABLE_KEY=hpk_v1.local npm run build
 *   npm run preview
 *   BUILT=4173 npm run test:browser
 *
 * The first address is in amplify.local.json. The local backend trusts only port 5173,
 * so the browser is told to find that address at the build's own port.
 */
import { defineConfig } from '@playwright/test'

const { SITE = 'http://localhost:5173', BUILT } = process.env

export default defineConfig({
  testDir: 'tests/browser',
  outputDir: 'test-results',
  fullyParallel: true,
  workers: 4,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    baseURL: SITE,
    channel: 'chrome',
    actionTimeout: 8_000,
    launchOptions: { args: BUILT ? [`--host-resolver-rules=MAP localhost:5173 127.0.0.1:${BUILT}`] : [] },
  },
  projects: [
    { name: 'laptop', use: { viewport: { width: 1366, height: 768 } } },
    { name: 'phone', use: { viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } },
  ],
})
