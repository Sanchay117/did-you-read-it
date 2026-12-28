/**
 * One small visit a day, sent by GitHub (.github/workflows/daily-visit.yml).
 *
 * On Amplify's free plan a database that nobody uses for 7 days is paused, and a
 * visitor can't wake it. So this does what a person does: it starts, sends, opens
 * and deletes one tiny document. If any of that fails, it fails loudly, and GitHub
 * sends an email. Nothing it needs is a secret: both values are in the live site.
 */
const { AMPLIFY_BACKEND_URL: backend, AMPLIFY_BACKEND_PUBLISHABLE_KEY: key, SITE: site } = process.env
if (!backend || !key || !site) throw new Error('Set AMPLIFY_BACKEND_URL, AMPLIFY_BACKEND_PUBLISHABLE_KEY and SITE.')

const began = Date.now()
const say = (what) => console.log(`${((Date.now() - began) / 1000).toFixed(1).padStart(5)} s  ${what}`)
const must = (ok, what) => {
  if (!ok) throw new Error(`Went wrong: ${what}`)
  say(what)
}

async function ask(name, args) {
  const answer = await fetch(`${backend}/rest/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: key, 'content-type': 'application/json' },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(60_000), // it may have to wake up first
  })
  const text = await answer.text()
  if (!answer.ok) throw new Error(`${name} answered ${answer.status}: ${text.slice(0, 300)}`)
  return JSON.parse(text)
}

for (const page of ['/', '/example', '/r']) {
  const answer = await fetch(new URL(page, site), { signal: AbortSignal.timeout(30_000) })
  must(answer.ok, `the page ${page} opens`)
}

const secret = crypto.randomUUID() + crypto.randomUUID()
const [started] = await ask('start_reading', { secret, prints: ['daily visit'] })
must(started?.id, 'the database is awake and took a new document')
const { id } = started

await ask('send_document', { id, secret, body: 'daily visit', kept: [0], timed: false, seconds: null })
const [opened] = await ask('open_link', { id })
must(opened?.body === 'daily visit', 'the document can be sent and opened')

must((await ask('delete_document', { id, secret })) === true, 'the document can be deleted')
must((await ask('open_link', { id })).length === 0, 'nothing is left behind')
