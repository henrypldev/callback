import { Effect } from 'effect'
import type { Layer } from 'effect'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { UNKNOWN_ROLE } from '~/domain/emailPlan'
import type { EmailPlan } from '~/domain/emailPlan'

import { Store } from './Store'
import type { NewEmail, StoreShape } from './Store'

type Setup = { layer: Layer.Layer<Store>; reset: () => Promise<void>; close: () => Promise<void> }
type RecordPlan = Extract<EmailPlan, { kind: 'record' }>

const profile = (who: string) => ({ email: `${who}@example.com`, name: who })

const base = {
  company: 'Acme',
  role: 'Mobile Engineer',
  status: 'applied' as const,
  appliedAt: new Date('2026-11-20T12:00:00Z'),
}

const email = (id: string, overrides: Partial<NewEmail> = {}): NewEmail => ({
  provider: 'inbound',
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
      await expect(run((s) => s.updateInterview(other, round.id, { outcome: 'cancelled' }))).rejects.toMatchObject({
        _tag: 'InterviewNotFound',
      })
      await run((s) => s.deleteInterview(other, round.id))
      await run((s) => s.deleteApplication(other, app.id))

      const detail = await run((s) => s.getApplication(me, app.id))
      expect(detail.role).toBe(base.role)
      expect(detail.status).toBe('applied')
      expect(detail.interviews).toMatchObject([{ id: round.id, outcome: 'scheduled' }])
    })

    it('merges a duplicate: history moves over, the status follows the email rules, the name is remembered', async () => {
      const kept = await run((s) => s.createApplication(me, { ...base, status: 'interviewing', notes: 'Kept' }))
      await run((s) => s.addInterview(me, { applicationId: kept.id, kind: 'technical', outcome: 'completed' }))
      const created = await run((s) =>
        s.applyEmail(
          me,
          email('m1'),
          plan({
            target: {
              kind: 'create',
              company: 'Acme Robotics',
              role: 'Mobile Engineer',
              companyDomain: 'acmerobotics.com',
              status: 'rejected',
            },
            statusIntent: 'rejection',
          }),
        ),
      )
      const dupeId = created.kind === 'recorded' ? created.applicationId : null
      if (!dupeId) {
        throw new Error('expected the email to create an application')
      }
      await run((s) =>
        s.addInterview(me, {
          applicationId: dupeId,
          kind: 'recruiter_screen',
          outcome: 'completed',
          scheduledAt: new Date('2026-11-21T12:00:00Z'),
        }),
      )

      await run((s) => s.mergeApplications(me, dupeId, kept.id))

      await expect(run((s) => s.getApplication(me, dupeId))).rejects.toMatchObject({
        _tag: 'ApplicationNotFound',
      })
      const merged = await run((s) => s.getApplication(me, kept.id))
      // The rejection email is older than the hand-made row, and still decides the status.
      expect(merged).toMatchObject({ status: 'rejected', companyDomain: null, notes: 'Kept' })
      expect(merged.emails).toHaveLength(1)
      expect(merged.statusEvents.map((e) => [e.toStatus, e.source])).toEqual([
        ['rejected', 'manual'],
        ['interviewing', 'manual'],
        ['rejected', 'email'],
      ])
      // The screen was scheduled before the round added today, so it's round 1.
      expect(merged.interviews.map((i) => [i.round, i.kind])).toEqual([
        [1, 'recruiter_screen'],
        [2, 'technical'],
      ])
      expect(await run((s) => s.listCompanyAliases(me))).toEqual([
        { key: 'acmerobotics', label: 'Acme Robotics', company: 'Acme' },
      ])
    })

    it('follows earlier links when the merged-into application is merged again', async () => {
      const a = await run((s) => s.createApplication(me, { ...base, company: 'Acme Robotics' }))
      const b = await run((s) => s.createApplication(me, { ...base, company: 'Acme Inc' }))
      const c = await run((s) => s.createApplication(me, { ...base, company: 'Acme Corporation' }))
      await run((s) => s.mergeApplications(me, a.id, b.id))
      await run((s) => s.mergeApplications(me, b.id, c.id))
      const aliases = await run((s) => s.listCompanyAliases(me))
      // "Acme Inc" and "Acme Corporation" share a key, so only Robotics needs a link.
      expect(aliases).toEqual([{ key: 'acmerobotics', label: 'Acme Robotics', company: 'Acme Corporation' }])
    })

    it('won’t merge someone else’s application', async () => {
      const mine = await run((s) => s.createApplication(me, base))
      const other = (await run((s) => s.upsertUser(profile('other')))).id
      const theirs = await run((s) => s.createApplication(other, base))
      await expect(run((s) => s.mergeApplications(me, theirs.id, mine.id))).rejects.toMatchObject({
        _tag: 'ApplicationNotFound',
      })
      await expect(run((s) => s.mergeApplications(other, mine.id, theirs.id))).rejects.toMatchObject({
        _tag: 'ApplicationNotFound',
      })
      expect(await run((s) => s.listApplications(other))).toHaveLength(1)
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
      const existing = { kind: 'existing' as const, applicationId: app.id, role: null }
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
          plan({
            target: { kind: 'existing', applicationId: app.id, role: null },
            statusIntent: 'application_confirmation',
          }),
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
              target: { kind: 'existing', applicationId: app.id, role: null },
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
      expect(await run((s) => s.findThreadApplication(me, 'inbound', 't1'))).toBe(app.id)
      expect(await run((s) => s.knownMessageIds(me, 'inbound', ['m1', 'm9']))).toEqual(new Set(['m1']))
    })

    it('stores unmatched job emails without an application', async () => {
      const result = await run((s) => s.applyEmail(me, email('m1'), plan({})))
      expect(result).toMatchObject({ kind: 'recorded', applicationId: null })
      expect(await run((s) => s.knownMessageIds(me, 'inbound', ['m1']))).toEqual(new Set(['m1']))
      // Message ids are per mailbox: someone else's m1 is a different email.
      const other = (await run((s) => s.upsertUser(profile('other')))).id
      expect(await run((s) => s.applyEmail(other, email('m1'), plan({})))).toMatchObject({ kind: 'recorded' })
    })

    it('finds users by email and keeps sessions until they expire', async () => {
      const again = await run((s) => s.upsertUser({ ...profile('me'), name: 'Renamed' }))
      expect(again.id).toBe(me)
      expect(again.name).toBe('Renamed')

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
      const connect = (address: string) => run((s) => s.connectMailbox({ userId: me, provider: 'imap', address }))
      await connect('imap.example.com/me/INBOX')
      // Not started yet: nothing to sync.
      expect(await run((s) => s.claimMailbox(me, now, later(60_000)))).toBeNull()

      await run((s) => s.startMailboxSync(me, new Date('2026-09-01T00:00:00Z')))
      const claimed = await run((s) => s.claimMailbox(me, now, later(60_000)))
      expect(claimed).toMatchObject({ startDate: new Date('2026-09-01T00:00:00Z'), lastUid: null })
      expect(await run((s) => s.claimMailbox(me, later(1000), later(61_000)))).toBeNull()

      const progress = { uidValidity: '7', remaining: 3, scannedDelta: 5, matchedDelta: 2 }
      await run((s) =>
        s.recordSyncProgress(claimed?.id ?? '', { ...progress, lastUid: 40, cursor: new Date('2026-10-01') }),
      )
      // An older message in a later batch never moves "scanned up to" back.
      await run((s) =>
        s.recordSyncProgress(claimed?.id ?? '', { ...progress, lastUid: 45, cursor: new Date('2026-09-15') }),
      )
      await run((s) => s.releaseMailbox(claimed?.id ?? '', { syncedAt: now, error: null }))
      expect(await run((s) => s.getMailbox(me))).toMatchObject({
        uidValidity: '7',
        lastUid: 45,
        cursor: new Date('2026-10-01'),
        remaining: 3,
        scanned: 10,
        matched: 4,
      })
      // An expired lease can be taken over, too.
      expect(await run((s) => s.claimMailbox(me, later(1000), later(2000)))).not.toBeNull()
      expect(await run((s) => s.claimMailbox(me, later(3000), later(4000)))).not.toBeNull()

      // A refused login parks it until the app reconnects it at startup.
      await run((s) => s.releaseMailbox(claimed?.id ?? '', { syncedAt: now, error: 'no', status: 'login_failed' }))
      expect(await run((s) => s.claimMailbox(me, later(10_000), later(11_000)))).toBeNull()
      await connect('imap.example.com/me/INBOX')
      expect(await run((s) => s.getMailbox(me))).toMatchObject({ status: 'active', lastError: null, scanned: 10 })

      // A new start date rescans; another folder or account starts over from the same date.
      await run((s) => s.startMailboxSync(me, new Date('2026-08-01T00:00:00Z')))
      expect(await run((s) => s.getMailbox(me))).toMatchObject({ lastUid: null, uidValidity: null, scanned: 0 })
      await run((s) => s.recordSyncProgress(claimed?.id ?? '', { ...progress, lastUid: 9, cursor: null }))
      await connect('imap.example.com/me/All')
      expect(await run((s) => s.getMailbox(me))).toMatchObject({
        address: 'imap.example.com/me/All',
        startDate: new Date('2026-08-01T00:00:00Z'),
        lastUid: null,
        scanned: 0,
      })
    })

    it('fills in a role the first email didn’t name, and never overwrites one', async () => {
      const unknown = await run((s) => s.createApplication(me, { ...base, role: UNKNOWN_ROLE }))
      const known = await run((s) => s.createApplication(me, { ...base, company: 'Other' }))
      for (const app of [unknown, known]) {
        await run((s) =>
          s.applyEmail(
            me,
            email(`m-${app.id}`),
            plan({ target: { kind: 'existing', applicationId: app.id, role: 'Staff Engineer' } }),
          ),
        )
      }
      expect((await run((s) => s.getApplication(me, unknown.id))).role).toBe('Staff Engineer')
      expect((await run((s) => s.getApplication(me, known.id))).role).toBe('Mobile Engineer')
    })

    it('rescans: forgets emails and the applications they created, keeps the ones added by hand', async () => {
      const now = new Date('2026-12-01T00:00:00Z')
      expect(await run((s) => s.rescanMailbox(me, now))).toBe('no_mailbox')
      await run((s) => s.connectMailbox({ userId: me, provider: 'imap', address: 'imap.example.com/me/All' }))
      await run((s) => s.startMailboxSync(me, new Date('2026-09-01T00:00:00Z')))
      const manual = await run((s) => s.createApplication(me, base))
      const target = {
        kind: 'create' as const,
        company: 'Beta',
        role: UNKNOWN_ROLE,
        companyDomain: null,
        status: 'applied' as const,
      }
      await run((s) => s.applyEmail(me, email('m1'), plan({ target })))
      await run((s) =>
        s.applyEmail(me, email('m2'), plan({ target: { kind: 'existing', applicationId: manual.id, role: null } })),
      )
      const claimed = await run((s) => s.claimMailbox(me, now, new Date(now.getTime() + 60_000)))
      await run((s) =>
        s.recordSyncProgress(claimed?.id ?? '', {
          uidValidity: '7',
          lastUid: 50,
          cursor: now,
          remaining: 0,
          scannedDelta: 50,
          matchedDelta: 2,
        }),
      )
      // Not while a sync run holds the lease.
      expect(await run((s) => s.rescanMailbox(me, now))).toBe('busy')
      await run((s) => s.releaseMailbox(claimed?.id ?? '', { syncedAt: now, error: null }))

      expect(await run((s) => s.rescanMailbox(me, now))).toBe('started')
      const apps = await run((s) => s.listApplications(me))
      expect(apps.map((a) => a.id)).toEqual([manual.id])
      expect(await run((s) => s.knownMessageIds(me, 'inbound', ['m1', 'm2']))).toEqual(new Set())
      expect(await run((s) => s.getMailbox(me))).toMatchObject({
        startDate: new Date('2026-09-01T00:00:00Z'),
        lastUid: null,
        uidValidity: null,
        scanned: 0,
        matched: 0,
      })
    })

    it('deletes an application with its interviews', async () => {
      const app = await run((s) => s.createApplication(me, base))
      await run((s) => s.addInterview(me, { applicationId: app.id, kind: 'other', outcome: 'scheduled' }))
      await run((s) => s.deleteApplication(me, app.id))
      await expect(run((s) => s.getApplication(me, app.id))).rejects.toMatchObject({ _tag: 'ApplicationNotFound' })
      expect(await run((s) => s.listApplications(me))).toHaveLength(0)
    })

    it('finds agent tokens by hash until they are revoked', async () => {
      const token = await run((s) =>
        s.createAgentToken({ userId: me, name: 'Claude Code', hint: 'abcd', tokenHash: 't1' }),
      )
      expect(token).toMatchObject({ name: 'Claude Code', hint: 'abcd', lastUsedAt: null })
      expect(await run((s) => s.useAgentToken('nope', new Date()))).toBeNull()

      const now = new Date('2026-12-10T12:00:00Z')
      expect(await run((s) => s.useAgentToken('t1', now))).toMatchObject({ user: { id: me }, tokenId: token.id })
      const [listed] = await run((s) => s.listAgentTokens(me))
      expect(listed?.lastUsedAt?.toISOString()).toBe(now.toISOString())

      // Someone else can neither see nor revoke it.
      const other = (await run((s) => s.upsertUser(profile('other')))).id
      expect(await run((s) => s.listAgentTokens(other))).toHaveLength(0)
      await run((s) => s.deleteAgentToken(other, token.id))
      expect(await run((s) => s.useAgentToken('t1', now))).not.toBeNull()

      await run((s) => s.deleteAgentToken(me, token.id))
      expect(await run((s) => s.useAgentToken('t1', now))).toBeNull()
      expect(await run((s) => s.listAgentTokens(me))).toHaveLength(0)
    })
  })
}
