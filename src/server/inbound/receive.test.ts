import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-postgres'
import { Effect, Layer } from 'effect'
import { Client } from 'pg'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { newInboxToken } from '~/domain/inbound'
import { EMAIL_INTENTS, isOneOf } from '~/domain/types'
import { parseMessage } from '~/lib/mime'

import { EmailClassifier } from '../classifier/EmailClassifier'
import { makePostgresStore } from '../store/postgres'
import { schema } from '../store/postgres/schema'
import { Store } from '../store/Store'
import { receiveInboundEmail } from './receive'

// Forwarded mail end to end: raw MIME → parse → address lookup → classify →
// plan → Postgres. The classifier reads the intent from a [tag] in the
// subject (as in mail/sync.test.ts), so each case says what it tests.

const url = process.env.TEST_DATABASE_URL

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
const DOMAIN = 'inbox.example.com'

const raw = (h: { id: string; subject: string; date: string; body: string; from?: string; refs?: string }) =>
  [
    `From: ${h.from ?? 'Acme Recruiting <no-reply@ashbyhq.com>'}`,
    'To: henry@gmail.com',
    `Subject: ${h.subject}`,
    `Date: ${h.date}`,
    `Message-ID: <${h.id}>`,
    ...(h.refs ? [`References: <${h.refs}>`, `In-Reply-To: <${h.refs}>`] : []),
    'Content-Type: text/plain; charset=utf-8',
    '',
    h.body,
  ].join('\r\n')

describe.skipIf(!url)('inbound email (postgres)', () => {
  const client = new Client({ connectionString: url })
  const db = drizzle(client, { schema })
  const layer = Layer.mergeAll(Layer.succeed(Store, Store.of(makePostgresStore(db))), SubjectClassifier)
  const run = <A, E>(eff: Effect.Effect<A, E, Store | EmailClassifier>) =>
    Effect.runPromise(eff.pipe(Effect.provide(layer)))
  let userId: string
  let address: string

  const opened: Array<string> = []
  const deliver = async (mime: string, to = address) =>
    run(
      receiveInboundEmail({
        confirm: (link) => Effect.sync(() => opened.push(link) > 0),
        recipient: to,
        envelopeFrom: 'henry@gmail.com',
        message: await parseMessage(mime),
        domain: DOMAIN,
        now: new Date('2026-12-09T12:00:00Z'),
      }),
    )

  beforeAll(() => client.connect())
  beforeEach(async () => {
    await db.execute(sql`truncate users, inboxes, applications, interviews, emails, status_events cascade`)
    const token = newInboxToken()
    await run(
      Effect.gen(function* () {
        const store = yield* Store
        userId = (yield* store.upsertUser({ subject: 'test:s', email: 'me@x.com', name: null, avatarUrl: null })).id
        yield* store.ensureInbox(userId, token)
      }),
    )
    address = `${token}@${DOMAIN}`
  })
  afterAll(() => client.end())

  const inbox = () => run(Effect.flatMap(Store, (s) => s.getInbox(userId)))
  const apps = () => run(Effect.flatMap(Store, (s) => s.listApplications(userId)))

  it('creates the application from a confirmation, then a rejection closes it', async () => {
    const confirm = raw({
      id: 'c1@ashbyhq.com',
      subject: '[application_confirmation] Thank you for applying to Acme',
      date: 'Mon, 1 Sep 2026 10:00:00 +0000',
      body: 'Thank you for applying to Acme. We have received your application.',
    })
    expect(await deliver(confirm)).toMatchObject({ kind: 'recorded', createdApplication: true })

    const reject = raw({
      id: 'r1@ashbyhq.com',
      refs: 'c1@ashbyhq.com',
      subject: '[rejection] Re: Thank you for applying to Acme',
      date: 'Mon, 6 Oct 2026 10:00:00 +0000',
      body: 'Unfortunately we have decided not to move forward with your application.',
    })
    expect(await deliver(reject)).toMatchObject({ kind: 'recorded', newStatus: 'rejected' })

    expect(await apps()).toMatchObject([{ company: 'Acme', status: 'rejected', source: 'email' }])
    expect(await inbox()).toMatchObject({ received: 2, matched: 2, lastForwardedBy: 'henry@gmail.com' })
  })

  it('is idempotent: a retried delivery changes nothing', async () => {
    const reject = raw({
      id: 'r2@acme.com',
      from: 'Acme Talent <talent@acme.com>',
      subject: '[rejection] Your application to Acme',
      date: 'Mon, 6 Oct 2026 10:00:00 +0000',
      body: 'Unfortunately we will not be moving forward.',
    })
    await deliver(reject)
    expect(await deliver(reject)).toEqual({ kind: 'duplicate' })
    expect(await inbox()).toMatchObject({ received: 1 })
    const [app] = await apps()
    const detail = await run(Effect.flatMap(Store, (s) => s.getApplication(userId, app?.id ?? '')))
    expect(detail.emails).toHaveLength(1)
    expect(detail.statusEvents).toHaveLength(1)
  })

  it('confirms Gmail forwarding by opening its link, and keeps the code as a fallback', async () => {
    const result = await deliver(
      raw({
        id: 'fwd@google.com',
        from: 'Gmail Team <forwarding-noreply@google.com>',
        subject: '(#612345678) Gmail Forwarding Confirmation - Receive Mail from henry@gmail.com',
        date: 'Tue, 9 Dec 2026 11:59:00 +0000',
        body: 'Confirmation code: 612345678\nhttps://mail-settings.google.com/mail/vf-abc',
      }),
    )
    expect(result).toEqual({ kind: 'forwarding_request' })
    expect((await inbox())?.forwardingRequest).toMatchObject({
      code: '612345678',
      url: 'https://mail-settings.google.com/mail/vf-abc',
      requestedBy: 'henry@gmail.com',
      confirmedAt: new Date('2026-12-09T12:00:00Z'),
    })
    expect(opened).toEqual(['https://mail-settings.google.com/mail/vf-abc'])
    expect(await apps()).toEqual([])
  })

  it('reads the real sender out of a manual forward', async () => {
    await deliver(
      raw({
        id: 'manual@gmail.com',
        from: 'Henry <henry@gmail.com>',
        subject: 'Fwd: Interview with Globex',
        date: 'Tue, 9 Dec 2026 11:00:00 +0000',
        body: [
          '---------- Forwarded message ---------',
          'From: Globex Recruiting <recruiting@globex.com>',
          'Date: Wed, Oct 1, 2026 at 9:00 AM',
          'Subject: [interview_invite] Interview with Globex',
          '',
          'We would like to schedule an interview. Please share your availability.',
        ].join('\r\n'),
      }),
    )
    const [app] = await apps()
    expect(app).toMatchObject({ company: 'Globex', status: 'interviewing', companyDomain: 'globex.com' })
  })

  it('refuses unknown and rotated addresses', async () => {
    expect(await deliver(raw({ id: 'x', subject: 'hi', date: '', body: '' }), `nobody@${DOMAIN}`)).toEqual({
      kind: 'unknown_recipient',
    })
    const old = address
    await run(Effect.flatMap(Store, (s) => s.rotateInbox(userId, newInboxToken())))
    expect(await deliver(raw({ id: 'y', subject: 'hi', date: '', body: '' }), old)).toEqual({
      kind: 'unknown_recipient',
    })
  })

  it('drops mail that isn’t about a job, but still counts it', async () => {
    const result = await deliver(
      raw({ id: 'n1', from: 'News <news@example.com>', subject: 'Weekly digest', date: '', body: 'Top stories' }),
    )
    expect(result).toEqual({ kind: 'ignored' })
    expect(await inbox()).toMatchObject({ received: 1, matched: 0 })
  })
})
