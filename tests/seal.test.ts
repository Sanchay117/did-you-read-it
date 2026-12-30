import { randomUUID } from 'node:crypto'
import { expect, test } from 'vitest'
import { fingerprints, linkPart, lock, newKey, newSecret, readLinkPart, unlock } from '../src/seal.ts'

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
