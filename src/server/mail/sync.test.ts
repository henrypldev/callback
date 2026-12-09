import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-postgres'
import { Effect, Layer } from 'effect'
import { Client } from 'pg'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { EMAIL_INTENTS, isOneOf } from '~/domain/types'

import { TokenCipher, makeTokenCipher } from '../auth/crypto'
import { EmailClassifier } from '../classifier/EmailClassifier'
import { MailAuthError } from '../errors'
import { makePostgresStore } from '../store/postgres'
import { schema } from '../store/postgres/schema'
import { Store } from '../store/Store'
import { syncStep } from './sync'
import { MailProvider } from './types'
import type { IncomingEmail } from './types'

// The whole pipeline (lease → Gmail → classify → plan → Postgres) against a
// real database, with a fake inbox and a classifier that reads the intent
// from the subject so each case says exactly what it tests.

const url = process.env.TEST_DATABASE_URL

const day = (d: string) => new Date(`${d}T12:00:00Z`)

const mail = (id: string, receivedAt: string, subject: string, extra: Partial<IncomingEmail> = {}): IncomingEmail => ({
  provider: 'gmail',
  providerMessageId: id,
  threadId: id,
  fromAddress: 'no-reply@ashbyhq.com',
  fromName: 'Acme Hiring Team',
  subject,
  snippet: subject,
  text: subject,
  receivedAt: day(receivedAt),
  ...extra,
})

/** Intent comes from a [tag] in the subject: "[rejection] Your application to Acme". */
const SubjectClassifier = Layer.succeed(
  EmailClassifier,
  EmailClassifier.of({
    name: 'subject',
    classify: (email) => {
      const tag = /\[(\w+)\]/.exec(email.subject)?.[1] ?? 'other'
      return Effect.succeed({
        intent: isOneOf(EMAIL_INTENTS)(tag) ? tag : 'other',
        confidence: 0.95,
        applicationId: null,
        applicationConfidence: 0,
        classifier: 'subject',
      })
    },
  }),
)

function fakeInbox(messages: Array<IncomingEmail>, opts: { revoked?: boolean } = {}) {
  const calls = { list: 0, get: 0 }
  const layer = Layer.succeed(
    MailProvider,
    MailProvider.of({
      provider: 'gmail',
      open: (token) =>
        opts.revoked
          ? Effect.fail(new MailAuthError({ cause: 'invalid_grant' }))
          : Effect.sync(() => {
              expect(token).toBe('refresh-token')
              return {
                list: (w, max) =>
                  Effect.sync(() => {
                    calls.list++
                    const hits = messages
                      .filter((m) => m.receivedAt >= w.after && m.receivedAt < w.before)
                      .sort((a, b) => b.receivedAt.getTime() - a.receivedAt.getTime()) // Gmail: newest first
                    return { ids: hits.slice(0, max).map((m) => m.providerMessageId), more: hits.length > max }
                  }),
                get: (id) =>
                  Effect.sync(() => {
                    calls.get++
                    return messages.find((m) => m.providerMessageId === id)!
                  }),
              }
            }),
    }),
  )
  return { layer, calls }
}

describe.skipIf(!url)('Gmail sync (postgres)', () => {
  const client = new Client({ connectionString: url })
  const db = drizzle(client, { schema })
  const storeLayer = Layer.succeed(Store, Store.of(makePostgresStore(db)))
  let cipherLayer: Layer.Layer<TokenCipher>
  let userId: string

  const run = <A, E>(
    eff: Effect.Effect<A, E, Store | EmailClassifier | TokenCipher | MailProvider>,
    inbox: Layer.Layer<MailProvider>,
  ) => Effect.runPromise(eff.pipe(Effect.provide(Layer.mergeAll(storeLayer, SubjectClassifier, cipherLayer, inbox))))
  const store = <A, E>(f: (s: typeof Store.Service) => Effect.Effect<A, E>) =>
    Effect.runPromise(Effect.flatMap(Store, f).pipe(Effect.provide(storeLayer)))

  beforeAll(async () => {
    await client.connect()
    const key = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
    cipherLayer = Layer.succeed(TokenCipher, await Effect.runPromise(makeTokenCipher(key)))
  })
  beforeEach(async () => {
    await db.execute(sql`truncate users, sessions, mailboxes, applications, interviews, emails, status_events cascade`)
    userId = (await store((s) => s.upsertUser({ subject: 'test:s', email: 'me@x.com', name: null, avatarUrl: null })))
      .id
    const sealed = await Effect.runPromise(
      Effect.flatMap(TokenCipher, (c) => c.encrypt('refresh-token', userId)).pipe(Effect.provide(cipherLayer)),
    )
    await store((s) => s.connectMailbox({ userId, provider: 'gmail', address: 'me@x.com', refreshTokenEnc: sealed }))
    await store((s) => s.startMailboxSync(userId, day('2026-09-01')))
  })
  afterAll(() => client.end())

  const now = day('2026-12-09')

  it('walks the inbox oldest-first: finds the application, then rejects it', async () => {
    const inbox = fakeInbox([
      // Newest first on purpose: the sync must still apply them in date order.
      mail('m3', '2026-10-20', '[rejection] Your application to Acme', { threadId: 't-acme' }),
      mail('m2', '2026-10-01', '[interview_invite] Interview with Acme: recruiter call', { threadId: 't-int' }),
      mail('m1', '2026-09-15', '[application_confirmation] Thank you for applying to Acme', { threadId: 't-acme' }),
      mail('m0', '2026-09-10', 'Your weekly newsletter'),
    ])
    const result = await run(syncStep(userId, { now }), inbox.layer)
    expect(result).toMatchObject({ kind: 'ran', caughtUp: true, fetched: 4, matched: 3 })

    const [app] = await store((s) => s.listApplications(userId))
    expect(app).toMatchObject({ company: 'Acme', status: 'rejected', source: 'email' })
    expect(app?.appliedAt.toISOString()).toBe(day('2026-09-15').toISOString())
    const detail = await store((s) => s.getApplication(userId, app?.id ?? ''))
    expect(detail.statusEvents.map((e) => e.toStatus)).toEqual(['rejected', 'interviewing', 'applied'])
    expect(detail.interviews).toMatchObject([{ round: 1, kind: 'recruiter_screen' }])
    // The newsletter was read and dropped, never stored.
    expect(detail.emails.map((e) => e.providerMessageId).sort()).toEqual(['m1', 'm2', 'm3'])

    const mailbox = await store((s) => s.getMailbox(userId))
    expect(mailbox).toMatchObject({ scanned: 4, matched: 3 })
    expect(mailbox?.cursor && mailbox.cursor > day('2026-12-08')).toBe(true)
  })

  it('is idempotent: a second pass over the same mail changes nothing', async () => {
    const messages = [
      mail('m1', '2026-09-15', '[application_confirmation] Thank you for applying to Acme'),
      mail('m2', '2026-10-20', '[rejection] Your application to Acme'),
    ]
    await run(syncStep(userId, { now }), fakeInbox(messages).layer)
    // Rewind the cursor as if the step crashed before saving progress.
    await store((s) => s.startMailboxSync(userId, day('2026-09-01')))
    const again = fakeInbox(messages)
    const result = await run(syncStep(userId, { now }), again.layer)
    expect(result).toMatchObject({ kind: 'ran', fetched: 0 })
    expect(again.calls.get).toBe(0) // known ids are skipped before fetching
    const apps = await store((s) => s.listApplications(userId))
    expect(apps).toHaveLength(1)
    expect((await store((s) => s.getApplication(userId, apps[0]?.id ?? ''))).statusEvents).toHaveLength(2)
  })

  it('splits a busy window and stops at the step budget, resuming next step', async () => {
    const busy = Array.from({ length: 30 }, (_, i) =>
      mail(`b${i}`, '2026-10-01', `[application_confirmation] Thank you for applying to Company${i}`, {
        receivedAt: new Date(day('2026-10-01').getTime() + i * 3_600_000),
        fromName: `Company${i} Recruiting`,
      }),
    )
    const inbox = fakeInbox(busy)
    const first = await run(syncStep(userId, { now, budget: { maxMessages: 10, maxLists: 20 } }), inbox.layer)
    expect(first).toMatchObject({ kind: 'ran', caughtUp: false })
    if (first.kind !== 'ran') {
      throw new Error('expected a run')
    }
    expect(first.fetched).toBeLessThanOrEqual(10)

    for (let i = 0; i < 10; i++) {
      const next = await run(syncStep(userId, { now, budget: { maxMessages: 10, maxLists: 20 } }), inbox.layer)
      if (next.kind === 'ran' && next.caughtUp) {
        break
      }
    }
    const apps = await store((s) => s.listApplications(userId))
    expect(apps).toHaveLength(30)
    expect(inbox.calls.get).toBe(30) // every message fetched exactly once
  })

  it('marks the mailbox for reconnection when Google rejects the token', async () => {
    const result = await run(syncStep(userId, { now }), fakeInbox([], { revoked: true }).layer)
    expect(result).toEqual({ kind: 'needs_reauth' })
    expect(await store((s) => s.getMailbox(userId))).toMatchObject({ status: 'needs_reauth' })
    // Needs-reauth mailboxes aren't picked up again until reconnected.
    expect(await run(syncStep(userId, { now }), fakeInbox([]).layer)).toEqual({ kind: 'skipped' })
  })

  it('skips while another run holds the lease', async () => {
    await store((s) => s.claimMailbox(userId, now, new Date(now.getTime() + 60_000)))
    expect(await run(syncStep(userId, { now }), fakeInbox([]).layer)).toEqual({ kind: 'skipped' })
  })
})
