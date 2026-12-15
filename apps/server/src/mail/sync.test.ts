import { EMAIL_INTENTS, isOneOf } from '@job-tracker/contracts/types'
import { Effect, Layer } from 'effect'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { EmailClassifier } from '../classifier/EmailClassifier'
import { imapAddress, savedImapConfig } from '../config'
import { MailAuthError } from '../errors'
import { testDatabase } from '../store/sqlite/testing'
import { Store } from '../store/Store'
import { syncStep } from './sync'
import { MailProvider } from './types'
import type { RawMessage } from './types'

// The whole pipeline (lease → IMAP folder → parse → classify → plan →
// SQLite) against a real database, with a fake folder of raw emails and a
// classifier that reads the intent from the subject, so each case says
// exactly what it tests.

const day = (d: string) => new Date(`${d}T12:00:00Z`)

const mail = (uid: number, date: string, subject: string, h: { from?: string; refs?: string } = {}): RawMessage => ({
  uid,
  internalDate: day(date),
  source: new TextEncoder().encode(
    [
      `From: ${h.from ?? 'Acme Hiring Team <no-reply@ashbyhq.com>'}`,
      'To: me@x.com',
      `Subject: ${subject}`,
      `Date: ${day(date).toUTCString()}`,
      `Message-ID: <m${uid}@example.com>`,
      ...(h.refs ? [`References: <${h.refs}>`] : []),
      'Content-Type: text/plain; charset=utf-8',
      '',
      subject,
    ].join('\r\n'),
  ),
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

const LOGIN = { host: 'imap.example.com', username: 'me@x.com', password: 'app-password' }
const ADDRESS = imapAddress(savedImapConfig(LOGIN))

/** A folder that behaves like an IMAP server: UID search after a UID, or since a (day-granular) date. */
function fakeFolder(messages: Array<RawMessage>, opts: { uidValidity?: string; loginFails?: boolean } = {}) {
  const calls = { fetched: [] as Array<number>, logins: [] as Array<string> }
  const layer = Layer.succeed(
    MailProvider,
    MailProvider.of({
      open: (config) =>
        Effect.sync(() => calls.logins.push(`${config.user}:${config.password}@${config.host}`)).pipe(
          Effect.andThen(() =>
            opts.loginFails
              ? Effect.fail(new MailAuthError({ cause: 'AUTHENTICATIONFAILED' }))
              : Effect.succeed({
                  uidValidity: opts.uidValidity ?? '1',
                  uidNext: Math.max(0, ...messages.map((m) => m.uid)) + 1,
                  listUids: ({ afterUid, since }) =>
                    Effect.sync(() => {
                      const sinceDay = new Date(since.toISOString().slice(0, 10))
                      return messages
                        .flatMap((m) =>
                          (afterUid === null ? m.internalDate >= sinceDay : m.uid > afterUid) ? [m.uid] : [],
                        )
                        .toSorted((a, b) => a - b)
                    }),
                  fetch: (uids) =>
                    Effect.sync(() => {
                      calls.fetched.push(...uids)
                      return messages.filter((m) => uids.includes(m.uid))
                    }),
                }),
          ),
        ),
    }),
  )
  return { layer, calls }
}

describe('mailbox sync', () => {
  let database: Awaited<ReturnType<typeof testDatabase>>
  let userId: string

  const run = <A, E>(
    eff: Effect.Effect<A, E, Store | EmailClassifier | MailProvider>,
    folder: Layer.Layer<MailProvider>,
  ) => Effect.runPromise(eff.pipe(Effect.provide(Layer.mergeAll(database.layer, SubjectClassifier, folder))))
  const store = <A, E>(f: (s: typeof Store.Service) => Effect.Effect<A, E>) =>
    Effect.runPromise(Effect.flatMap(Store, f).pipe(Effect.provide(database.layer)))

  beforeAll(async () => {
    database = await testDatabase()
  })
  beforeEach(async () => {
    await database.reset()
    userId = (await store((s) => s.upsertUser({ email: 'me@x.com', name: null }))).id
    await store((s) => s.saveImapLogin(userId, LOGIN))
    await store((s) => s.connectMailbox({ userId, provider: 'imap', address: ADDRESS }))
    await store((s) => s.startMailboxSync(userId, day('2026-09-01')))
  })
  afterAll(() => database.close())

  const now = day('2026-12-09')

  it('reads the folder oldest-first: finds the application, then rejects it', async () => {
    const folder = fakeFolder([
      mail(1, '2026-08-20', '[application_confirmation] Thank you for applying to Initech'), // before the start date
      mail(2, '2026-09-10', 'Your weekly newsletter', { from: 'News <news@example.com>' }),
      mail(3, '2026-09-15', '[application_confirmation] Thank you for applying to Acme'),
      mail(4, '2026-10-01', '[interview_invite] Interview with Acme: recruiter call'),
      mail(5, '2026-10-20', '[rejection] Your application to Acme', { refs: 'm3@example.com' }),
    ])
    const result = await run(syncStep(userId, { now }), folder.layer)
    expect(result).toMatchObject({ kind: 'ran', caughtUp: true, fetched: 4, matched: 3 })
    expect(folder.calls.fetched).toEqual([2, 3, 4, 5])
    expect(folder.calls.logins).toEqual(['me@x.com:app-password@imap.example.com'])

    const [app, ...others] = await store((s) => s.listApplications(userId))
    expect(others).toEqual([])
    expect(app).toMatchObject({ company: 'Acme', status: 'rejected', source: 'email' })
    expect(app?.appliedAt.toISOString()).toBe(day('2026-09-15').toISOString())
    const detail = await store((s) => s.getApplication(userId, app?.id ?? ''))
    expect(detail.activity.map((e) => [e.change.kind, e.actor.kind])).toEqual([
      ['status', 'inbox'],
      ['interview_added', 'inbox'],
      ['status', 'inbox'],
      ['created', 'inbox'],
    ])
    expect(detail.activity[0]?.change).toEqual({ kind: 'status', from: 'interviewing', to: 'rejected' })
    expect(detail.interviews).toMatchObject([{ round: 1, kind: 'recruiter_screen' }])

    expect(await store((s) => s.getMailbox(userId))).toMatchObject({
      lastUid: 5,
      uidValidity: '1',
      remaining: 0,
      scanned: 4,
      matched: 3,
      cursor: day('2026-10-20'),
    })
  })

  it('resumes after the last UID, in batches, and only fetches new mail', async () => {
    const messages = Array.from({ length: 7 }, (_, i) =>
      mail(i + 10, '2026-10-01', `[application_confirmation] Thank you for applying to Company${i}`, {
        from: `Company${i} Recruiting <jobs@company${i}.com>`,
      }),
    )
    const folder = fakeFolder(messages)
    expect(await run(syncStep(userId, { now, batchSize: 3 }), folder.layer)).toMatchObject({ caughtUp: false })
    expect(await store((s) => s.getMailbox(userId))).toMatchObject({ lastUid: 12, remaining: 4 })
    expect(await run(syncStep(userId, { now, batchSize: 3 }), folder.layer)).toMatchObject({ caughtUp: false })
    expect(await run(syncStep(userId, { now, batchSize: 3 }), folder.layer)).toMatchObject({ caughtUp: true })
    expect(await store((s) => s.listApplications(userId))).toHaveLength(7)
    expect(folder.calls.fetched).toEqual([10, 11, 12, 13, 14, 15, 16]) // each fetched exactly once

    // New mail arrives: the next check reads just that.
    messages.push(mail(20, '2026-12-01', '[rejection] Your application to Company0', { from: 'jobs@company0.com' }))
    expect(await run(syncStep(userId, { now }), folder.layer)).toMatchObject({ kind: 'ran', fetched: 1 })
    expect(folder.calls.fetched.at(-1)).toBe(20)
  })

  it('records an empty first scan, so the next check only asks for new mail', async () => {
    const folder = fakeFolder([mail(8, '2026-08-01', 'old')])
    expect(await run(syncStep(userId, { now }), folder.layer)).toMatchObject({ caughtUp: true, fetched: 0 })
    expect(await store((s) => s.getMailbox(userId))).toMatchObject({ lastUid: 8, uidValidity: '1' })
  })

  it('rescans safely when the server renumbers the folder', async () => {
    const messages = [mail(1, '2026-09-15', '[application_confirmation] Thank you for applying to Acme')]
    await run(syncStep(userId, { now }), fakeFolder(messages).layer)
    // Same email, new UID under a new UIDVALIDITY: read again, stored once.
    const renumbered = fakeFolder([{ ...mail(1, '2026-09-15', ''), source: messages[0]!.source, uid: 900 }], {
      uidValidity: '2',
    })
    expect(await run(syncStep(userId, { now }), renumbered.layer)).toMatchObject({ fetched: 1, matched: 0 })
    expect(renumbered.calls.fetched).toEqual([900])
    expect(await store((s) => s.listApplications(userId))).toHaveLength(1)
    expect(await store((s) => s.getMailbox(userId))).toMatchObject({ uidValidity: '2', lastUid: 900 })
  })

  it('stops when the server refuses the login, until the app reconnects the mailbox', async () => {
    const result = await run(syncStep(userId, { now }), fakeFolder([], { loginFails: true }).layer)
    expect(result).toEqual({ kind: 'login_failed' })
    expect(await store((s) => s.getMailbox(userId))).toMatchObject({ status: 'login_failed' })
    expect(await run(syncStep(userId, { now }), fakeFolder([]).layer)).toEqual({ kind: 'skipped' })
  })

  it('skips while another run holds the lease', async () => {
    await store((s) => s.claimMailbox(userId, now, new Date(now.getTime() + 60_000)))
    expect(await run(syncStep(userId, { now }), fakeFolder([]).layer)).toEqual({ kind: 'skipped' })
  })
})
