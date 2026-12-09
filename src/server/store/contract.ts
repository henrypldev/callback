import { Effect } from 'effect'
import type { Layer } from 'effect'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import type { EmailPlan } from '~/domain/emailPlan'

import { Store } from './Store'
import type { NewEmail, StoreShape } from './Store'

type Setup = { layer: Layer.Layer<Store>; reset: () => Promise<void>; close: () => Promise<void> }
type RecordPlan = Extract<EmailPlan, { kind: 'record' }>

const profile = (who: string) => ({
  subject: `test:${who}`,
  email: `${who}@example.com`,
  name: who,
  avatarUrl: null,
})

const base = {
  company: 'Acme',
  role: 'Mobile Engineer',
  status: 'applied' as const,
  appliedAt: new Date('2026-11-20T12:00:00Z'),
}

const email = (id: string, overrides: Partial<NewEmail> = {}): NewEmail => ({
  provider: 'gmail',
  providerMessageId: id,
  threadId: null,
  fromAddress: 'talent@acme.com',
  fromName: null,
  subject: 'Update',
  snippet: null,
  receivedAt: new Date('2026-11-25T12:00:00Z'),
  intent: 'rejection',
  intentConfidence: 0.95,
  classifiedBy: 'test',
  classifiedAt: new Date(),
  ...overrides,
})

const plan = (overrides: Partial<RecordPlan>): RecordPlan => ({
  kind: 'record',
  target: { kind: 'none' },
  statusIntent: null,
  interviewKind: null,
  ...overrides,
})

/**
 * Behaviour every storage adapter must have. A new adapter (SQLite, MySQL,
 * …) gets correctness for free by calling this from its own test file with
 * a factory that returns a clean, empty store. Pass `enabled: false` to skip
 * (e.g. when no database URL is configured); setup then never runs.
 */
export function storeContract(name: string, enabled: boolean, setup: () => Promise<Setup>) {
  describe.skipIf(!enabled)(`Store contract: ${name}`, () => {
    let ctx: Setup
    let me: string
    beforeAll(async () => {
      ctx = await setup()
    })
    beforeEach(async () => {
      await ctx.reset()
      me = (await run((s) => s.upsertUser(profile('me')))).id
    })
    afterAll(() => ctx?.close())

    /** Runs one Store operation against the adapter under test. */
    const run = <A, E>(op: (store: StoreShape) => Effect.Effect<A, E>) =>
      Effect.runPromise(
        Effect.gen(function* () {
          return yield* op(yield* Store)
        }).pipe(Effect.provide(ctx.layer)),
      )

    it('creates an application with an initial status event', async () => {
      const app = await run((s) => s.createApplication(me, { ...base, companyDomain: 'acme.com' }))
      const detail = await run((s) => s.getApplication(me, app.id))
      expect(detail.company).toBe('Acme')
      expect(detail.companyDomain).toBe('acme.com')
      expect(detail.source).toBe('manual')
      expect(detail.statusEvents).toHaveLength(1)
      expect(detail.statusEvents[0]).toMatchObject({ fromStatus: null, toStatus: 'applied', source: 'manual' })
    })

    it('changes status once and logs the transition', async () => {
      const app = await run((s) => s.createApplication(me, base))
      const reject = { applicationId: app.id, to: 'rejected' as const, source: 'manual' as const }
      expect(await run((s) => s.changeStatus(me, reject))).toEqual({ from: 'applied' })
      expect(await run((s) => s.changeStatus(me, reject))).toBeNull()
      const detail = await run((s) => s.getApplication(me, app.id))
      expect(detail.status).toBe('rejected')
      expect(detail.statusEvents).toHaveLength(2)
    })

    it('numbers interview rounds sequentially', async () => {
      const app = await run((s) => s.createApplication(me, base))
      const r1 = await run((s) =>
        s.addInterview(me, { applicationId: app.id, kind: 'recruiter_screen', outcome: 'scheduled' }),
      )
      const r2 = await run((s) =>
        s.addInterview(me, { applicationId: app.id, kind: 'technical', outcome: 'scheduled' }),
      )
      expect([r1.round, r2.round]).toEqual([1, 2])
      await run((s) => s.updateInterview(me, r1.id, { outcome: 'completed' }))
      const detail = await run((s) => s.getApplication(me, app.id))
      expect(detail.interviews.map((i) => [i.round, i.outcome])).toEqual([
        [1, 'completed'],
        [2, 'scheduled'],
      ])
    })

    it('keeps each person’s data to themselves', async () => {
      const app = await run((s) => s.createApplication(me, base))
      const round = await run((s) => s.addInterview(me, { applicationId: app.id, kind: 'other', outcome: 'scheduled' }))
      const other = (await run((s) => s.upsertUser(profile('other')))).id

      expect(await run((s) => s.listApplications(other))).toHaveLength(0)
      await expect(run((s) => s.getApplication(other, app.id))).rejects.toMatchObject({ _tag: 'ApplicationNotFound' })
      await expect(run((s) => s.updateApplication(other, app.id, { role: 'x' }))).rejects.toMatchObject({
        _tag: 'ApplicationNotFound',
      })
      await expect(
        run((s) => s.changeStatus(other, { applicationId: app.id, to: 'rejected', source: 'manual' })),
      ).rejects.toMatchObject({ _tag: 'ApplicationNotFound' })
      await run((s) => s.updateInterview(other, round.id, { outcome: 'cancelled' }))
      await run((s) => s.deleteInterview(other, round.id))
      await run((s) => s.deleteApplication(other, app.id))

      const detail = await run((s) => s.getApplication(me, app.id))
      expect(detail.role).toBe(base.role)
      expect(detail.status).toBe('applied')
      expect(detail.interviews).toMatchObject([{ id: round.id, outcome: 'scheduled' }])
    })

    it('lists applications of any status for matching', async () => {
      await run((s) => s.createApplication(me, base))
      await run((s) => s.createApplication(me, { ...base, company: 'Gone', status: 'rejected' }))
      const all = await run((s) => s.listApplicationsForMatching(me))
      expect(all.map((a) => a.company).sort()).toEqual(['Acme', 'Gone'])
    })

    it('creates an application from an email, once', async () => {
      const target = {
        kind: 'create' as const,
        company: 'Acme',
        role: 'Mobile Engineer',
        companyDomain: 'acme.com',
        status: 'applied' as const,
      }
      const first = await run((s) =>
        s.applyEmail(
          me,
          email('m1', { intent: 'application_confirmation' }),
          plan({ target, statusIntent: 'application_confirmation' }),
        ),
      )
      expect(first).toMatchObject({ kind: 'recorded', createdApplication: true, newStatus: 'applied' })
      const again = await run((s) =>
        s.applyEmail(me, email('m1'), plan({ target, statusIntent: 'application_confirmation' })),
      )
      expect(again).toEqual({ kind: 'duplicate' })

      const [app] = await run((s) => s.listApplications(me))
      expect(app).toMatchObject({ company: 'Acme', source: 'email', status: 'applied' })
      // Dated by the email, not by when sync happened to run.
      expect(app?.appliedAt.toISOString()).toBe('2026-11-25T12:00:00.000Z')
      expect(app?.lastActivityAt.toISOString()).toBe('2026-11-25T12:00:00.000Z')
      const detail = await run((s) => s.getApplication(me, app?.id ?? ''))
      expect(detail.emails).toHaveLength(1)
      expect(detail.statusEvents[0]).toMatchObject({ source: 'email', toStatus: 'applied' })
    })

    it('applies status rules to an existing application inside the transaction', async () => {
      const app = await run((s) => s.createApplication(me, { ...base, status: 'interviewing' }))
      const existing = { kind: 'existing' as const, applicationId: app.id }
      const result = await run((s) =>
        s.applyEmail(me, email('m1'), plan({ target: existing, statusIntent: 'rejection' })),
      )
      expect(result).toMatchObject({ kind: 'recorded', applicationId: app.id, newStatus: 'rejected' })
      // A second rejection is stored but changes nothing.
      const second = await run((s) =>
        s.applyEmail(me, email('m2'), plan({ target: existing, statusIntent: 'rejection' })),
      )
      expect(second).toMatchObject({ kind: 'recorded', newStatus: null })

      const detail = await run((s) => s.getApplication(me, app.id))
      expect(detail.status).toBe('rejected')
      expect(detail.emails).toHaveLength(2)
      expect(detail.statusEvents[0]).toMatchObject({ source: 'email', fromStatus: 'interviewing' })
    })

    it('moves appliedAt back when an older confirmation turns up', async () => {
      const app = await run((s) => s.createApplication(me, base))
      await run((s) =>
        s.applyEmail(
          me,
          email('m1', { intent: 'application_confirmation', receivedAt: new Date('2026-11-01T09:00:00Z') }),
          plan({ target: { kind: 'existing', applicationId: app.id }, statusIntent: 'application_confirmation' }),
        ),
      )
      const detail = await run((s) => s.getApplication(me, app.id))
      expect(detail.appliedAt.toISOString()).toBe('2026-11-01T09:00:00.000Z')
    })

    it('adds one interview round per scheduling thread', async () => {
      const app = await run((s) => s.createApplication(me, base))
      const invite = (id: string, threadId: string) =>
        run((s) =>
          s.applyEmail(
            me,
            email(id, { threadId, intent: 'interview_invite' }),
            plan({
              target: { kind: 'existing', applicationId: app.id },
              statusIntent: 'interview_invite',
              interviewKind: 'recruiter_screen',
            }),
          ),
        )
      expect(await invite('m1', 't1')).toMatchObject({ interviewAdded: true, newStatus: 'interviewing' })
      expect(await invite('m2', 't1')).toMatchObject({ interviewAdded: false })
      expect(await invite('m3', 't2')).toMatchObject({ interviewAdded: true })
      const detail = await run((s) => s.getApplication(me, app.id))
      expect(detail.interviews.map((i) => i.round)).toEqual([1, 2])
      expect(await run((s) => s.findThreadApplication(me, 'gmail', 't1'))).toBe(app.id)
      expect(await run((s) => s.knownMessageIds(me, 'gmail', ['m1', 'm9']))).toEqual(new Set(['m1']))
    })

    it('stores unmatched job emails without an application', async () => {
      const result = await run((s) => s.applyEmail(me, email('m1'), plan({})))
      expect(result).toMatchObject({ kind: 'recorded', applicationId: null })
      expect(await run((s) => s.knownMessageIds(me, 'gmail', ['m1']))).toEqual(new Set(['m1']))
      // Message ids are per mailbox: someone else's m1 is a different email.
      const other = (await run((s) => s.upsertUser(profile('other')))).id
      expect(await run((s) => s.applyEmail(other, email('m1'), plan({})))).toMatchObject({ kind: 'recorded' })
    })

    it('finds users by sign-in subject, links a new provider by email, and keeps sessions until they expire', async () => {
      const again = await run((s) => s.upsertUser({ ...profile('me'), name: 'Renamed' }))
      expect(again.id).toBe(me)
      expect(again.name).toBe('Renamed')
      // Same verified email from another provider (Google → Clerk): same account, now found by the new subject.
      const moved = await run((s) => s.upsertUser({ ...profile('me'), subject: 'clerk:user_1' }))
      expect(moved.id).toBe(me)
      expect((await run((s) => s.findUserBySubject('clerk:user_1')))?.id).toBe(me)
      expect(await run((s) => s.findUserBySubject('clerk:nobody'))).toBeNull()

      const now = new Date('2026-12-01T00:00:00Z')
      await run((s) => s.createSession({ tokenHash: 'h1', userId: me, expiresAt: new Date('2026-12-02T00:00:00Z') }))
      expect((await run((s) => s.findSession('h1', now)))?.user.id).toBe(me)
      expect(await run((s) => s.findSession('h1', new Date('2026-12-03T00:00:00Z')))).toBeNull()
      await run((s) => s.extendSession('h1', new Date('2026-12-10T00:00:00Z')))
      expect(await run((s) => s.findSession('h1', new Date('2026-12-03T00:00:00Z')))).not.toBeNull()
      await run((s) => s.deleteSession('h1'))
      expect(await run((s) => s.findSession('h1', now))).toBeNull()

      await run((s) => s.markOnboarded(me, now))
      await run((s) => s.markOnboarded(me, new Date('2027-01-01T00:00:00Z')))
      await run((s) => s.createSession({ tokenHash: 'h2', userId: me, expiresAt: new Date('2027-02-01T00:00:00Z') }))
      expect((await run((s) => s.findSession('h2', now)))?.user.onboardedAt?.toISOString()).toBe(now.toISOString())
    })

    it('leases a mailbox to one sync run at a time', async () => {
      const now = new Date('2026-12-01T00:00:00Z')
      const later = (ms: number) => new Date(now.getTime() + ms)
      await run((s) =>
        s.connectMailbox({ userId: me, provider: 'gmail', address: 'me@gmail.com', refreshTokenEnc: 'enc1' }),
      )
      // Not started yet: nothing to sync.
      expect(await run((s) => s.claimMailbox(me, now, later(60_000)))).toBeNull()

      await run((s) => s.startMailboxSync(me, new Date('2026-09-01T00:00:00Z')))
      const when = { now, behindBefore: later(-600_000), idleBefore: later(-600_000) }
      expect(await run((s) => s.listMailboxesToSync(when, 10))).toEqual([me])

      const claimed = await run((s) => s.claimMailbox(me, now, later(60_000)))
      expect(claimed).toMatchObject({ refreshTokenEnc: 'enc1', cursor: new Date('2026-09-01T00:00:00Z') })
      expect(await run((s) => s.claimMailbox(me, later(1000), later(61_000)))).toBeNull()
      expect(await run((s) => s.listMailboxesToSync({ ...when, now: later(1000) }, 10))).toEqual([])

      await run((s) =>
        s.recordSyncProgress(claimed?.id ?? '', {
          cursor: new Date('2026-10-01T00:00:00Z'),
          windowSeconds: 3600,
          scannedDelta: 5,
          matchedDelta: 2,
        }),
      )
      await run((s) => s.releaseMailbox(claimed?.id ?? '', { syncedAt: now, error: null }))
      // An expired lease can be taken over, too.
      expect(await run((s) => s.claimMailbox(me, later(1000), later(2000)))).not.toBeNull()
      expect(await run((s) => s.claimMailbox(me, later(3000), later(4000)))).not.toBeNull()

      // Reconnecting the same address keeps progress; a different one starts over.
      await run((s) =>
        s.connectMailbox({ userId: me, provider: 'gmail', address: 'me@gmail.com', refreshTokenEnc: 'enc2' }),
      )
      expect(await run((s) => s.getMailbox(me))).toMatchObject({ scanned: 5, matched: 2, windowSeconds: 3600 })
      await run((s) =>
        s.connectMailbox({ userId: me, provider: 'gmail', address: 'new@gmail.com', refreshTokenEnc: 'enc3' }),
      )
      expect(await run((s) => s.getMailbox(me))).toMatchObject({ address: 'new@gmail.com', scanned: 0, cursor: null })

      expect(await run((s) => s.disconnectMailbox(me))).toBe('enc3')
      expect(await run((s) => s.getMailbox(me))).toBeNull()
    })

    it('keeps one forwarding inbox per person, found by token', async () => {
      const first = await run((s) => s.ensureInbox(me, 'tokenaaaaaaa'))
      // A second call (another tab, a retry) returns the same inbox and ignores the new token.
      expect(await run((s) => s.ensureInbox(me, 'tokenbbbbbbb'))).toMatchObject({ id: first.id, token: 'tokenaaaaaaa' })
      expect(await run((s) => s.findInboxByToken('tokenaaaaaaa'))).toMatchObject({ userId: me })
      expect(await run((s) => s.findInboxByToken('tokenbbbbbbb'))).toBeNull()

      const at = new Date('2026-12-01T00:00:00Z')
      await run((s) =>
        s.recordForwardingRequest(first.id, {
          code: '123',
          url: null,
          requestedBy: 'me@gmail.com',
          at,
          confirmedAt: at,
        }),
      )
      await run((s) => s.recordInboxDelivery(first.id, { at, forwardedBy: 'me@gmail.com', matched: true }))
      await run((s) =>
        s.recordInboxDelivery(first.id, { at: new Date('2026-11-01'), forwardedBy: null, matched: false }),
      )
      expect(await run((s) => s.getInbox(me))).toMatchObject({
        received: 2,
        matched: 1,
        lastReceivedAt: at, // an older delivery never moves it back
        lastForwardedBy: 'me@gmail.com',
        forwardingRequest: { code: '123', requestedBy: 'me@gmail.com', at, confirmedAt: at },
      })

      // Rotating: new token works, old one is gone, pending confirmation cleared, counts kept.
      expect(await run((s) => s.rotateInbox(me, 'tokenccccccc'))).toMatchObject({
        token: 'tokenccccccc',
        forwardingRequest: null,
        received: 2,
      })
      expect(await run((s) => s.findInboxByToken('tokenaaaaaaa'))).toBeNull()
    })

    it('deletes an application with its interviews', async () => {
      const app = await run((s) => s.createApplication(me, base))
      await run((s) => s.addInterview(me, { applicationId: app.id, kind: 'other', outcome: 'scheduled' }))
      await run((s) => s.deleteApplication(me, app.id))
      await expect(run((s) => s.getApplication(me, app.id))).rejects.toMatchObject({ _tag: 'ApplicationNotFound' })
      expect(await run((s) => s.listApplications(me))).toHaveLength(0)
    })
  })
}
