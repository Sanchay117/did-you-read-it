/**
 * The 24 ways to cheat that the video shows, in the same order and with the same names.
 *
 * Like rules.test.ts, this goes through the web with the key that every visitor has.
 * A try counts as refused when the database says no, or when nothing comes back. And
 * a document that was already sent has to be exactly what it was before.
 *
 *   npm run test:rules
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createClient } from '@aws-amplifygen3/backend-client-js'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { fingerprints, newKey, newSecret } from '../src/seal.ts'

type Doc = { id: string; secret: string }
type Answer = { data: unknown; error: unknown }

const local = () => JSON.parse(readFileSync('amplify.local.json', 'utf8')).local.endpoint as string
const backend = createClient(
  process.env.AMPLIFY_BACKEND_URL || local(),
  process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY || 'hpk_v1.local',
)

const prints = await fingerprints(newKey(), ['one', 'two', 'three'].map((n) => ({ heading: n, text: `The text of ${n}.` })))
const lastYear = '2026-01-01T00:00:00Z'
const made: Doc[] = []

async function start(): Promise<Doc> {
  const secret = newSecret()
  const { data, error } = await backend.rpc('start_reading', { secret, prints })
  const row = (data as { id: string }[] | null)?.[0]
  if (!row) throw new Error(error?.message ?? 'No document came back.')
  const doc = { id: row.id, secret }
  made.push(doc)
  return doc
}

const send = async (doc: Doc, change: Record<string, unknown> = {}): Promise<Answer> =>
  backend.rpc('send_document', {
    id: doc.id, secret: doc.secret, body: 'locked text', kept: [0, 2], timed: true, seconds: [1, 2], ...change,
  })

async function sent(): Promise<Doc> {
  const doc = await start()
  const { error } = await send(doc)
  expect(error).toBeNull()
  return doc
}

const remove = async (doc: Doc): Promise<Answer> => backend.rpc('delete_document', doc)
const open = async (id: string) => (await backend.rpc('open_link', { id })).data as unknown
const table = () => backend.from('documents')
const byHand = (id: string = randomUUID()) => ({ id, sender_hash: 'a'.repeat(64), prints })

/** Does it to a document that was sent, and checks that the document didn't change. */
async function without(change: (doc: Doc) => PromiseLike<Answer>): Promise<Answer> {
  const doc = await sent()
  const before = await open(doc.id)
  const answer = await change(doc)
  expect(await open(doc.id)).toEqual(before)
  return answer
}

const TRICKS: [string, () => Promise<Answer>][] = [
  ['Claim 22 minutes after 1 second', async () => send(await start(), { seconds: [660, 660] })],
  ['Send it again with a better time', () => without((doc) => send(doc, { seconds: [9, 9] }))],
  ['Send it again with another text', () => without((doc) => send(doc, { body: 'other text' }))],
  ['Delete it, then use the same link', async () => {
    const doc = await sent()
    await remove(doc)
    return backend.rpc('start_reading', { id: doc.id, secret: doc.secret, prints })
  }],
  ['Put it back into the table by hand', async () => {
    const doc = await sent()
    await remove(doc)
    return table().insert(byHand(doc.id))
  }],
  ['Write a better time into the table', () => without((doc) => table().update({ seconds: [900, 900] }).eq('id', doc.id).select('id'))],
  ['Set the start to last year', async () => table().update({ opened_at: lastYear }).eq('id', (await start()).id)],
  ['Change when it was sent', () => without((doc) => table().update({ sent_at: lastYear }).eq('id', doc.id))],
  ['Add one that started last year', async () => table().insert({ ...byHand(), opened_at: lastYear })],
  ['Send it twice at the same moment', async () => {
    const doc = await start()
    const refused = (await Promise.all([send(doc), send(doc, { seconds: [3, 3] })])).filter((answer) => answer.error)
    expect(refused).toHaveLength(1)
    return refused[0] as Answer
  }],
  ['Hide the time of one section', async () => send(await start(), { seconds: [1] })],
  ['Send an empty time', async () => send(await start(), { seconds: [1, null] })],
  ['Send a negative time', async () => send(await start(), { seconds: [-5, 6] })],
  ['Say it was timed, without a time', async () => send(await start(), { seconds: null })],
  ['Say it was not timed, with a time', async () => send(await start(), { timed: false })],
  ['Add a section that never existed', async () => send(await start(), { kept: [0, 3] })],
  ['Count one section twice', async () => send(await start(), { kept: [1, 1] })],
  ['Swap the sections', async () => send(await start(), { kept: [2, 0] })],
  ['Send it without any sections', async () => send(await start(), { kept: [], seconds: [] })],
  ['Send someone else’s document', async () => send({ ...(await start()), secret: newSecret() })],
  ['Delete someone else’s document', () => without((doc) => remove({ ...doc, secret: newSecret() }))],
  ['Use an empty password', async () => send({ ...(await start()), secret: '' })],
  ['Open a draft before it is sent', async () => ({ data: await open((await start()).id), error: null })],
  ['List everybody’s documents', async () => {
    await sent()
    return table().select('id')
  }],
]

// The live database sleeps when nobody uses it, and takes a moment to wake up.
beforeAll(() => open(randomUUID()), 30_000)

afterAll(async () => {
  await Promise.all(made.map(remove))
})

test.each(TRICKS)('refused: %s', async (_trick, cheat) => {
  const { data, error } = await cheat()
  const nothing = data === false || (Array.isArray(data) && data.length === 0)
  expect(Boolean(error) || nothing, `it worked, and answered ${JSON.stringify(data)}`).toBe(true)
})

test('an honest time is accepted, or "refused" would mean nothing', async () => {
  const doc = await start()
  await new Promise((done) => setTimeout(done, 2100))
  expect((await send(doc, { seconds: [1, 1] })).error).toBeNull()
})
