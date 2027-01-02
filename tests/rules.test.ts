/**
 * Tries to break the two promises: a draft is private, and a sent result can't be
 * changed by anyone, its sender included.
 *
 * These go through the web, the way a cheater would, not through the database's
 * own console, which skips the rules.
 *
 *   npm run test:rules                     the backend on this computer
 *   npm run test:rules:live https://...    a site that is live, without an AWS account
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createClient } from '@aws-amplifygen3/backend-client-js'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { newKey, newSecret, fingerprints } from '../src/seal.ts'

const local = () => JSON.parse(readFileSync('amplify.local.json', 'utf8')).local.endpoint as string
const url = process.env.AMPLIFY_BACKEND_URL || local()
const key = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY || 'hpk_v1.local'
const backend = createClient(url, key)

const sections = ['one', 'two', 'three'].map((n) => ({ heading: `Section ${n}`, text: `The text of section ${n}.` }))
const prints = await fingerprints(newKey(), sections)
const made: { id: string; secret: string }[] = []

const wait = (seconds: number) => new Promise((done) => setTimeout(done, seconds * 1000))

async function start(secret = newSecret(), withPrints = prints) {
  const { data, error } = await backend.rpc('start_reading', { secret, prints: withPrints })
  const row = (data as { id: string; opened_at: string }[] | null)?.[0]
  if (row) made.push({ id: row.id, secret })
  return { id: row?.id ?? '', secret, openedAt: row?.opened_at, error }
}

const send = (doc: { id: string; secret: string }, change: Record<string, unknown> = {}) =>
  backend.rpc('send_document', {
    id: doc.id, secret: doc.secret, body: 'locked text', kept: [0, 2], timed: true, seconds: [1, 2], ...change,
  })

const openLink = async (id: string) => (await backend.rpc('open_link', { id })).data as Record<string, unknown>[]

// The live database sleeps when nobody uses it, and takes a moment to wake up.
beforeAll(() => openLink(randomUUID()), 30_000)

afterAll(async () => {
  await Promise.all(made.map((doc) => backend.rpc('delete_document', doc)))
})

describe('a draft is private', () => {
  test('its link opens nothing until it is sent', async () => {
    const doc = await start()
    expect(doc.error).toBeNull()
    expect(await openLink(doc.id)).toEqual([])
    expect((await send(doc)).error).toBeNull()
    expect(await openLink(doc.id)).toHaveLength(1)
  })

  test('nobody can list documents, sent or not', async () => {
    const doc = await start()
    await send(await start())
    expect((await backend.from('documents').select('id')).data).toEqual([])
    expect((await backend.from('documents').select('id').eq('id', doc.id)).data).toEqual([])
  })

  test('the fingerprint of the secret never leaves the database', async () => {
    const { error } = await backend.from('documents').select('sender_hash')
    expect(error?.code).toBe('42501')
  })
})

describe('the sender cannot edit their own result', () => {
  test('sending again is refused, and the first result stays', async () => {
    const doc = await start()
    await send(doc)
    const before = await openLink(doc.id)
    const again = await send(doc, { seconds: [9, 9], body: 'other text' })
    expect(again.status).toBe(409)
    expect(await openLink(doc.id)).toEqual(before)
  })

  test('going around the app and writing to the table does nothing', async () => {
    const doc = await start()
    await send(doc)
    const before = await openLink(doc.id)
    const direct = await backend.from('documents').update({ seconds: [900, 900] }).eq('id', doc.id).select('id')
    expect(direct.data ?? []).toEqual([])
    expect(await openLink(doc.id)).toEqual(before)
  })

  test('sending twice at the same moment only works once', async () => {
    const doc = await start()
    const both = await Promise.all([send(doc), send(doc, { seconds: [3, 3] })])
    expect(both.filter((answer) => answer.error === null)).toHaveLength(1)
  })

  test('deleting it does not free the link for a better time', async () => {
    const doc = await start()
    await send(doc)
    await backend.rpc('delete_document', { id: doc.id, secret: doc.secret })
    // The app can't ask for an id of its own choice, and the table refuses one.
    expect((await backend.rpc('start_reading', { id: doc.id, secret: doc.secret, prints })).error?.code).toBe('PGRST202')
    expect((await backend.from('documents').insert({ id: doc.id, sender_hash: 'a'.repeat(64), prints })).error).not.toBeNull()
    expect(await openLink(doc.id)).toEqual([])
  })
})

describe('the clock is ours', () => {
  test('nobody can claim 20 minutes after a moment', async () => {
    const doc = await start()
    const claim = await send(doc, { seconds: [600, 600] })
    expect(claim.error?.code).toBe('23514')
    expect(await openLink(doc.id)).toEqual([])
  })

  test('time that really passed is accepted', async () => {
    const doc = await start()
    await wait(3)
    expect((await send(doc, { seconds: [2, 1] })).error).toBeNull()
  })

  test('the start and send times cannot be written', async () => {
    const doc = await start()
    const longAgo = '2020-01-01T00:00:00Z'
    expect((await backend.from('documents').update({ opened_at: longAgo }).eq('id', doc.id)).error?.code).toBe('42501')
    expect((await backend.from('documents').update({ sent_at: longAgo }).eq('id', doc.id)).error?.code).toBe('42501')
    const planted = await backend.from('documents')
      .insert({ id: randomUUID(), sender_hash: 'a'.repeat(64), prints, opened_at: longAgo })
    expect(planted.error?.code).toBe('42501')
  })

  test('negative or missing times are refused', async () => {
    const doc = await start()
    expect((await send(doc, { seconds: [-5, 6] })).error).not.toBeNull()
    expect((await send(doc, { seconds: [1] })).error).not.toBeNull()
    expect((await send(doc, { seconds: [1, null] })).error).not.toBeNull()
    expect((await send(doc, { seconds: null })).error).not.toBeNull()
    expect((await send(doc)).error).toBeNull()
  })

  test('the sender may leave the time out, and then we store none', async () => {
    const doc = await start()
    expect((await send(doc, { timed: false, seconds: [1, 2] })).error).not.toBeNull()
    expect((await send(doc, { timed: false, seconds: null })).error).toBeNull()
    expect((await openLink(doc.id))[0]).toMatchObject({ timed: false, seconds: null })
  })
})

describe('only sections that were there at the start can be sent', () => {
  test.each([
    ['a section that never existed', [0, 3]],
    ['the same section twice', [1, 1]],
    ['sections in another order', [2, 0]],
    ['a negative section', [-1, 1]],
    ['no sections', []],
  ])('%s is refused', async (_, kept) => {
    const doc = await start()
    expect((await send(doc, { kept, seconds: kept.map(() => 1) })).error).not.toBeNull()
  })
})

describe('someone else', () => {
  test('cannot send or delete it without the secret', async () => {
    const doc = await start()
    const stranger = { id: doc.id, secret: newSecret() }
    expect((await send(stranger)).status).toBe(409)
    expect((await backend.rpc('delete_document', stranger)).data).toBe(false)
    expect((await send(doc)).error).toBeNull()
    expect((await backend.rpc('delete_document', stranger)).data).toBe(false)
    expect(await openLink(doc.id)).toHaveLength(1)
  })

  test('an empty secret is not a secret', async () => {
    expect((await start('')).error).not.toBeNull()
    const doc = await start()
    expect((await send({ id: doc.id, secret: '' })).error).not.toBeNull()
  })
})

describe('deleting', () => {
  test('the sender can delete it, and the link opens nothing', async () => {
    const doc = await start()
    await send(doc)
    expect((await backend.rpc('delete_document', { id: doc.id, secret: doc.secret })).data).toBe(true)
    expect(await openLink(doc.id)).toEqual([])
  })
})

describe('limits', () => {
  test('a huge document is refused', async () => {
    const doc = await start()
    expect((await send(doc, { body: 'x'.repeat(700_001) })).error).not.toBeNull()
  })
  test('a document with too many sections is refused', async () => {
    expect((await start(newSecret(), Array(81).fill('x'))).error).not.toBeNull()
    expect((await start(newSecret(), [])).error).not.toBeNull()
  })
})
