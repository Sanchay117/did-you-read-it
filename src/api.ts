/**
 * The four things we ever ask our database on Amplify.
 *
 * Who may do what is not decided here. It is decided by the rules in migrations/,
 * so changing this file, or skipping it, gets nobody any further.
 */
import type { BackendClient } from '@aws-amplifygen3/backend-client-js'

export interface SentDocument {
  opened_at: string
  sent_at: string
  prints: string[]
  kept: number[]
  timed: boolean
  seconds: number[] | null
  body: string
}

export interface ToSend {
  id: string
  secret: string
  body: string
  kept: number[]
  timed: boolean
  seconds: number[] | null
}

/**
 * - unreachable: no answer. Nothing was wrong with the request, so trying again can help.
 * - clock: more time was claimed than has passed on our server.
 * - gone: it was sent already, or deleted.
 */
export type Trouble = 'unreachable' | 'clock' | 'gone'

export class ServerTrouble extends Error {
  constructor(readonly kind: Trouble, details = '') {
    super(`${kind} ${details}`.trim())
  }
}

/** The database sleeps when nobody uses it, and needs a moment to wake up. */
const LONGEST_WAIT = 25_000

/**
 * Before every call, Amplify's client asks the server who is signed in. Nobody ever
 * is, so we give that answer here and send half as many requests.
 */
const withoutSignIn: typeof fetch = (input, init) => {
  const { pathname } = new URL(input instanceof Request ? input.url : input)
  return pathname.endsWith('/auth/get-session') ? Promise.resolve(Response.json(null)) : fetch(input, init)
}

let client: Promise<BackendClient> | undefined

/** Amplify's client is only fetched when it is needed, so the first screen stays light. */
function backend(): Promise<BackendClient> {
  client ??= import('@aws-amplifygen3/backend-client-js')
    .then(({ createClient }) =>
      createClient(import.meta.env.AMPLIFY_BACKEND_URL, import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY, {
        auth: { crossTabSync: false },
        global: { fetch: withoutSignIn },
      }),
    )
    .catch((error: unknown) => {
      client = undefined
      throw error
    })
  return client
}

async function ask<T>(name: string, args: Record<string, unknown>): Promise<T> {
  let answer
  try {
    answer = await (await backend()).rpc(name, args).abortSignal(AbortSignal.timeout(LONGEST_WAIT))
  } catch (error) {
    throw new ServerTrouble('unreachable', String(error))
  }
  const { data, error, status } = answer
  if (!error) return data as T
  if (error.message.includes('time_fits_our_clock')) throw new ServerTrouble('clock')
  if (status === 409) throw new ServerTrouble('gone')
  throw new ServerTrouble('unreachable', `${status} ${error.code}`)
}

/** Tells our server that reading starts now. It answers with the id that goes in the link. */
export async function startReading(secret: string, prints: string[]): Promise<string> {
  const [row] = await ask<{ id: string }[]>('start_reading', { secret, prints })
  if (!row) throw new ServerTrouble('unreachable', 'no id')
  return row.id
}

export const sendDocument = (document: ToSend) => ask<string>('send_document', { ...document })

/** What is behind a link, or null when it was never sent or is deleted. */
export async function openLink(id: string): Promise<SentDocument | null> {
  const [row] = await ask<SentDocument[]>('open_link', { id })
  return row ?? null
}

export const deleteDocument = (id: string, secret: string) => ask<boolean>('delete_document', { id, secret })
