import { randomUUID } from 'node:crypto'
import { describe, expect, test } from 'vitest'
import { MOST_BYTES, type Aside, type CodeExtra } from '../src/change.ts'
import { fingerprints, linkPart, lock, newKey, newSecret, readLinkPart, unlock } from '../src/seal.ts'
import { OLD_DOCUMENT, OLD_LINK } from './old-link.ts'

const document = {
  title: 'Q1 plan',
  note: 'I wrote this by hand',
  sample: false,
  sections: [
    { heading: 'Summary', text: 'Short. Übung, योजना, 计划, 🙂' },
    { heading: 'Budget', text: 'x'.repeat(100_000) },
  ],
}

test('what goes in comes out, in any language', async () => {
  const [id, key] = [randomUUID(), newKey()]
  expect(await unlock(key, id, await lock(key, id, document))).toEqual(document)
})

test('a link that was sent before code changes existed still opens, with the same fingerprints', async () => {
  const opened = await unlock(OLD_LINK.key, OLD_LINK.id, OLD_LINK.body)
  expect(opened).toEqual(OLD_DOCUMENT)
  expect(await fingerprints(OLD_LINK.key, opened.sections)).toEqual(OLD_LINK.prints)
})

describe('a code change', () => {
  const lock1: Aside = { path: 'package-lock.json', why: 'lock', added: 400, removed: 12 }
  const sections = [{ heading: 'src/pay.ts', text: '--- a/src/pay.ts\n+++ b/src/pay.ts\n@@ -1 +1 @@\n-a\n+b\r' }]
  const change = { ...document, sections, tell: true as const, code: { aside: [lock1] } }

  test('comes out exactly as it went in, and not even a file name can be read on the way', async () => {
    const [id, key] = [randomUUID(), newKey()]
    const body = await lock(key, id, change)
    expect(await unlock(key, id, body)).toEqual(change)
    const bytes = atob(body.replaceAll('-', '+').replaceAll('_', '/'))
    for (const name of ['pay', 'package', 'lock']) expect(bytes).not.toContain(name)
  })

  test('the first links kept the note in another place, and it is still there', async () => {
    const [id, key] = [randomUUID(), newKey()]
    const { tell, ...rest } = change
    const send = (note: unknown) => lock(key, id, { ...rest, code: { aside: [lock1], tell: note } as unknown as CodeExtra })
    expect(await unlock(key, id, await send(true))).toEqual(change)
    expect(await unlock(key, id, await send(false))).toEqual(rest)
  })

  test('the largest one still fits in the database', async () => {
    const text = 'é'.repeat(MOST_BYTES / 2 - 200)
    const body = await lock(newKey(), randomUUID(), { ...change, note: '计'.repeat(140), sections: [{ heading: 'a', text }] })
    expect(body.length).toBeLessThan(700_000)
  })

  test('moving a file to the list of files that aren’t counted changes the fingerprints', async () => {
    const key = newKey()
    const [before] = await fingerprints(key, sections, [lock1])
    expect(await fingerprints(key, sections, [{ ...lock1 }])).toEqual([before])
    expect(await fingerprints(key, sections, [lock1, { ...lock1, path: 'auth.lock' }])).not.toEqual([before])
    expect(await fingerprints(key, sections, [])).not.toEqual(await fingerprints(key, sections))
  })

  test('a list that someone made up opens nothing', async () => {
    const [id, key] = [randomUUID(), newKey()]
    for (const wrong of [{}, 'x', [null], [{ ...lock1, why: 'boring' }], [{ ...lock1, path: 1 }], [{ ...lock1, added: -1 }], [{ ...lock1, removed: '1' }]]) {
      const body = await lock(key, id, { ...change, code: { aside: wrong as Aside[] } })
      await expect(unlock(key, id, body)).rejects.toThrow()
    }
  })
})

test('the locked text gives nothing away', async () => {
  const [id, key] = [randomUUID(), newKey()]
  const body = await lock(key, id, document)
  expect(body).not.toContain('Budget')
  expect(atob(body.replaceAll('-', '+').replaceAll('_', '/'))).not.toContain('Budget')
  expect(await lock(key, id, document)).not.toBe(body)
})

test('the names of cut sections are locked like the text, and anything else in their place is left out', async () => {
  const [id, key] = [randomUUID(), newKey()]
  const cut = { ...document, cutNames: ['Risks', 'Next steps'] }
  const body = await lock(key, id, cut)
  expect(await unlock(key, id, body)).toEqual(cut)
  expect(atob(body.replaceAll('-', '+').replaceAll('_', '/'))).not.toContain('Risks')
  for (const wrong of ['Risks', [1], [null], { 0: 'Risks' }] as unknown as string[][]) {
    expect(await unlock(key, id, await lock(key, id, { ...document, cutNames: wrong }))).toEqual(document)
  }
})

test('the reader learns that it was a PDF, and only from a real yes', async () => {
  const [id, key] = [randomUUID(), newKey()]
  expect((await unlock(key, id, await lock(key, id, { ...document, pdf: true }))).pdf).toBe(true)
  expect(await unlock(key, id, await lock(key, id, { ...document, pdf: '<b>yes</b>' as unknown as true }))).toEqual(document)
})

test('the same for a note about what they didn’t open', async () => {
  const [id, key] = [randomUUID(), newKey()]
  expect((await unlock(key, id, await lock(key, id, { ...document, tell: true }))).tell).toBe(true)
  expect(await unlock(key, id, await lock(key, id, { ...document, tell: 'yes' as unknown as true }))).toEqual(document)
})

test('a wrong key, another row, or one changed letter opens nothing', async () => {
  const [id, key] = [randomUUID(), newKey()]
  const body = await lock(key, id, document)
  const changed = body.slice(0, 40) + (body[40] === 'A' ? 'B' : 'A') + body.slice(41)
  await expect(unlock(newKey(), id, body)).rejects.toThrow()
  await expect(unlock(key, randomUUID(), body)).rejects.toThrow()
  await expect(unlock(key, id, changed)).rejects.toThrow()
})

test('a fingerprint changes with the text, the heading and the key', async () => {
  const key = newKey()
  const [a] = await fingerprints(key, [{ heading: 'One', text: 'Same text' }])
  const [same, otherText, otherHeading] = await fingerprints(key, [
    { heading: 'One', text: 'Same text' }, { heading: 'One', text: 'Same text.' }, { heading: 'Two', text: 'Same text' },
  ])
  expect(same).toBe(a)
  expect(a).toMatch(/^[\w-]{22}$/)
  expect(new Set([a, otherText, otherHeading, ...(await fingerprints(newKey(), [{ heading: 'One', text: 'Same text' }]))]).size).toBe(4)
})

test('the link holds the id and the key, and nothing else is accepted', () => {
  const [id, key] = [randomUUID(), newKey()]
  const part = linkPart(id, key)
  expect(part).toHaveLength(45)
  expect(readLinkPart(`#${part}`)).toEqual({ id, key })
  for (const bad of ['', '#', '#abc', `#${part}x`, `#${part.slice(0, -1)}`, '#<script>']) expect(readLinkPart(bad)).toBeNull()
})

test('keys and secrets are long and never repeat', () => {
  expect(newKey()).toHaveLength(22)
  expect(newSecret()).toHaveLength(43)
  expect(new Set(Array.from({ length: 200 }, newKey)).size).toBe(200)
})
