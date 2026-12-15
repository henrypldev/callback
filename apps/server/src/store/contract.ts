import { UNDO_WINDOW_MS } from '@job-tracker/contracts/types'
import { UNKNOWN_ROLE } from '@job-tracker/domain/emailPlan'
import type { EmailPlan } from '@job-tracker/domain/emailPlan'
import { DEFAULT_PREFERENCES } from '@job-tracker/domain/policy'
import { Effect } from 'effect'
import type { Layer } from 'effect'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { Store } from './Store'
import type { By, NewEmail, NewQuestion, StoreShape } from './Store'

type Setup = { layer: Layer.Layer<Store>; reset: () => Promise<void>; close: () => void | Promise<void> }
type RecordPlan = Extract<EmailPlan, { kind: 'record' }>

const profile = (who: string) => ({ email: `${who}@example.com`, name: who })

const you: By = { actor: { kind: 'you', via: null } }
const claude: By = {
  actor: { kind: 'agent', name: 'Claude', client: 'claude', tokenId: null },
  confidence: 0.95,
  evidence: { emailId: null, from: null, before: '', hit: 'Confirmed for Thursday', after: '' },
}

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
  question: null,
  evidence: null,
  ...overrides,
})

const manual = (applicationId: string | null) =>
  ({ job: 'prep_notes', applicationId, trigger: 'manual', subjectKey: null }) as const

/**
 * Behaviour every storage adapter must have. A new adapter (Postgres, MySQL,
 * …) gets correctness for free by calling this from its own test file with
 * a factory that returns a clean, empty store.
 */
export function storeContract(name: string, setup: () => Promise<Setup>) {
  describe(`Store contract: ${name}`, () => {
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

    const entries = async (applicationId?: string) =>
      (await run((s) => s.listActivity(me, { limit: 50, applicationId }, new Date()))).entries
    const undo = (id: string, now = new Date()) => run((s) => s.undoActivity(me, id, you, now))
    const latest = async (applicationId: string) => {
      const [entry] = (await run((s) => s.listActivity(me, { limit: 1, applicationId }, new Date()))).entries
      if (!entry) {
        throw new Error('expected an activity entry')
      }
      return entry
    }
    const ask = (overrides: Partial<NewQuestion> = {}) =>
      run((s) =>
        s.askQuestion(me, {
          applicationId: null,
          company: 'Vercel',
          role: null,
          askedBy: claude.actor,
          text: 'Did you apply to Vercel?',
          yesLabel: 'Add it',
          noLabel: 'Ignore',
          proposal: { kind: 'none' },
          alsoInChat: true,
          confidence: 0.71,
          evidence: null,
          ...overrides,
        }),
      )

    it('creates an application and logs who added it', async () => {
      const app = await run((s) => s.createApplication(me, { ...base, companyDomain: 'acme.com' }, you))
      const detail = await run((s) => s.getApplication(me, app.id))
      expect(detail.company).toBe('Acme')
      expect(detail.companyDomain).toBe('acme.com')
      expect(detail.source).toBe('manual')
      expect(detail.activity).toMatchObject([
        { actor: { kind: 'you', via: null }, change: { kind: 'created', status: 'applied' }, company: 'Acme' },
      ])
    })

    it('changes status once and logs the transition', async () => {
      const app = await run((s) => s.createApplication(me, base, you))
      const reject = { applicationId: app.id, to: 'rejected' as const }
      expect(await run((s) => s.changeStatus(me, reject, you))).toEqual({ from: 'applied' })
      expect(await run((s) => s.changeStatus(me, reject, you))).toBeNull()
      const detail = await run((s) => s.getApplication(me, app.id))
      expect(detail.status).toBe('rejected')
      expect(detail.activity.map((e) => e.change)).toEqual([
        { kind: 'status', from: 'applied', to: 'rejected' },
        { kind: 'created', status: 'applied' },
      ])
    })

    it('numbers interview rounds sequentially', async () => {
      const app = await run((s) => s.createApplication(me, base, you))
      const r1 = await run((s) =>
        s.addInterview(me, { applicationId: app.id, kind: 'recruiter_screen', outcome: 'scheduled' }, you),
      )
      const r2 = await run((s) =>
        s.addInterview(me, { applicationId: app.id, kind: 'technical', outcome: 'scheduled' }, you),
      )
      expect([r1.round, r2.round]).toEqual([1, 2])
      await run((s) => s.updateInterview(me, r1.id, { outcome: 'completed' }, you))
      const detail = await run((s) => s.getApplication(me, app.id))
      expect(detail.interviews.map((i) => [i.round, i.outcome])).toEqual([
        [1, 'completed'],
        [2, 'scheduled'],
      ])
    })

    it('keeps each person’s data to themselves', async () => {
      const app = await run((s) => s.createApplication(me, base, you))
      const round = await run((s) =>
        s.addInterview(me, { applicationId: app.id, kind: 'other', outcome: 'scheduled' }, you),
      )
      const other = (await run((s) => s.upsertUser(profile('other')))).id

      expect(await run((s) => s.listApplications(other))).toHaveLength(0)
      await expect(run((s) => s.getApplication(other, app.id))).rejects.toMatchObject({ _tag: 'ApplicationNotFound' })
      await expect(run((s) => s.updateApplication(other, app.id, { role: 'x' }, you))).rejects.toMatchObject({
        _tag: 'ApplicationNotFound',
      })
      await expect(
        run((s) => s.changeStatus(other, { applicationId: app.id, to: 'rejected' }, you)),
      ).rejects.toMatchObject({ _tag: 'ApplicationNotFound' })
      await expect(run((s) => s.updateInterview(other, round.id, { outcome: 'cancelled' }, you))).rejects.toMatchObject(
        {
          _tag: 'InterviewNotFound',
        },
      )
      await run((s) => s.deleteInterview(other, round.id))
      await run((s) => s.deleteApplication(other, app.id, you))

      const detail = await run((s) => s.getApplication(me, app.id))
      expect(detail.role).toBe(base.role)
      expect(detail.status).toBe('applied')
      expect(detail.interviews).toMatchObject([{ id: round.id, outcome: 'scheduled' }])
    })

    it('merges a duplicate: history moves over, the status follows the email rules, the name is remembered', async () => {
      const kept = await run((s) => s.createApplication(me, { ...base, status: 'interviewing', notes: 'Kept' }, you))
      await run((s) => s.addInterview(me, { applicationId: kept.id, kind: 'technical', outcome: 'completed' }, you))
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
        s.addInterview(
          me,
          {
            applicationId: dupeId,
            kind: 'recruiter_screen',
            outcome: 'completed',
            scheduledAt: new Date('2026-11-21T12:00:00Z'),
          },
          you,
        ),
      )

      await run((s) => s.mergeApplications(me, dupeId, kept.id, you))

      await expect(run((s) => s.getApplication(me, dupeId))).rejects.toMatchObject({
        _tag: 'ApplicationNotFound',
      })
      const merged = await run((s) => s.getApplication(me, kept.id))
      // The rejection email is older than the hand-made row, and still decides the status.
      expect(merged).toMatchObject({ status: 'rejected', companyDomain: null, notes: 'Kept' })
      expect(merged.emails).toHaveLength(1)
      const statuses = merged.activity.filter((e) => e.change.kind === 'status' || e.change.kind === 'created')
      expect(statuses.map((e) => [e.change, e.actor.kind])).toEqual([
        [{ kind: 'status', from: 'interviewing', to: 'rejected' }, 'you'],
        [{ kind: 'created', status: 'interviewing' }, 'you'],
        [{ kind: 'created', status: 'rejected' }, 'inbox'],
      ])
      expect(merged.activity[1]?.change).toEqual({ kind: 'merged', company: 'Acme Robotics', role: 'Mobile Engineer' })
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
      const a = await run((s) => s.createApplication(me, { ...base, company: 'Acme Robotics' }, you))
      const b = await run((s) => s.createApplication(me, { ...base, company: 'Acme Inc' }, you))
      const c = await run((s) => s.createApplication(me, { ...base, company: 'Acme Corporation' }, you))
      await run((s) => s.mergeApplications(me, a.id, b.id, you))
      await run((s) => s.mergeApplications(me, b.id, c.id, you))
      const aliases = await run((s) => s.listCompanyAliases(me))
      // "Acme Inc" and "Acme Corporation" share a key, so only Robotics needs a link.
      expect(aliases).toEqual([{ key: 'acmerobotics', label: 'Acme Robotics', company: 'Acme Corporation' }])
    })

    it('won’t merge someone else’s application', async () => {
      const mine = await run((s) => s.createApplication(me, base, you))
      const other = (await run((s) => s.upsertUser(profile('other')))).id
      const theirs = await run((s) => s.createApplication(other, base, you))
      await expect(run((s) => s.mergeApplications(me, theirs.id, mine.id, you))).rejects.toMatchObject({
        _tag: 'ApplicationNotFound',
      })
      await expect(run((s) => s.mergeApplications(other, mine.id, theirs.id, you))).rejects.toMatchObject({
        _tag: 'ApplicationNotFound',
      })
      expect(await run((s) => s.listApplications(other))).toHaveLength(1)
    })

    it('lists applications of any status for matching', async () => {
      await run((s) => s.createApplication(me, base, you))
      await run((s) => s.createApplication(me, { ...base, company: 'Gone', status: 'rejected' }, you))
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
      expect(detail.activity[0]).toMatchObject({ actor: { kind: 'inbox' }, change: { kind: 'created' } })
    })

    it('applies status rules to an existing application inside the transaction', async () => {
      const app = await run((s) => s.createApplication(me, { ...base, status: 'interviewing' }, you))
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
      expect(detail.activity[0]).toMatchObject({
        actor: { kind: 'inbox' },
        change: { kind: 'status', from: 'interviewing', to: 'rejected' },
        confidence: 0.95,
      })
    })

    it('moves appliedAt back when an older confirmation turns up', async () => {
      const app = await run((s) => s.createApplication(me, base, you))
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
      const app = await run((s) => s.createApplication(me, base, you))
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

    it('keeps one IMAP login, the latest saved', async () => {
      expect(await run((s) => s.getImapLogin(me))).toBeNull()
      await run((s) => s.saveImapLogin(me, { host: 'imap.gmail.com', username: 'me@x.com', password: 'old' }))
      await run((s) => s.saveImapLogin(me, { host: 'imap.fastmail.com', username: 'me@y.com', password: 'new' }))
      expect(await run((s) => s.getImapLogin(me))).toEqual({
        host: 'imap.fastmail.com',
        username: 'me@y.com',
        password: 'new',
      })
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
      const unknown = await run((s) => s.createApplication(me, { ...base, role: UNKNOWN_ROLE }, you))
      const known = await run((s) => s.createApplication(me, { ...base, company: 'Other' }, you))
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
      const manual = await run((s) => s.createApplication(me, base, you))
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
      const app = await run((s) => s.createApplication(me, base, you))
      await run((s) => s.addInterview(me, { applicationId: app.id, kind: 'other', outcome: 'scheduled' }, you))
      await run((s) => s.deleteApplication(me, app.id, you))
      await expect(run((s) => s.getApplication(me, app.id))).rejects.toMatchObject({ _tag: 'ApplicationNotFound' })
      expect(await run((s) => s.listApplications(me))).toHaveLength(0)
    })

    it('finds agent tokens by hash until they are revoked', async () => {
      const token = await run((s) =>
        s.createAgentToken({
          userId: me,
          name: 'Claude Code',
          hint: 'abcd',
          access: 'full',
          client: 'other',
          tokenHash: 't1',
        }),
      )
      expect(token).toMatchObject({ name: 'Claude Code', hint: 'abcd', access: 'full', lastUsedAt: null })
      expect(await run((s) => s.useAgentToken('nope', new Date()))).toBeNull()

      const now = new Date('2026-12-10T12:00:00Z')
      expect(await run((s) => s.useAgentToken('t1', now))).toMatchObject({
        user: { id: me },
        token: { id: token.id, name: 'Claude Code', access: 'full', client: 'other' },
      })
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
    it('keeps the built-in agent’s token out of the list, revoke and erase, and rotates it in place', async () => {
      await run((s) => s.setBuiltinAgentToken(me, { tokenHash: 'b1', hint: 'aaaa' }))
      const first = await run((s) => s.useAgentToken('b1', new Date()))
      expect(first).toMatchObject({ token: { name: 'Callback', access: 'agent', client: 'callback' } })
      expect(await run((s) => s.listAgentTokens(me))).toHaveLength(0)

      await run((s) => s.setBuiltinAgentToken(me, { tokenHash: 'b2', hint: 'bbbb' }))
      expect(await run((s) => s.useAgentToken('b1', new Date()))).toBeNull()
      const second = await run((s) => s.useAgentToken('b2', new Date()))
      expect(second?.token.id).toBe(first?.token.id)

      await run((s) => s.deleteAgentToken(me, second?.token.id ?? ''))
      await run((s) => s.deleteEverything(me))
      expect(await run((s) => s.useAgentToken('b2', new Date()))).not.toBeNull()
    })

    describe('agent runs', () => {
      const now = new Date('2026-12-10T12:00:00Z')

      it('queues a job once while it waits or runs, then again once it’s done', async () => {
        const app = await run((s) => s.createApplication(me, base, you))
        const queued = await run((s) => s.queueAgentRun(me, manual(app.id), now))
        expect(queued).toMatchObject({ created: true, run: { status: 'queued', company: 'Acme', trigger: 'manual' } })
        const again = await run((s) => s.queueAgentRun(me, manual(app.id), now))
        expect(again).toEqual({ run: queued.run, created: false })

        const claimed = await run((s) => s.claimAgentRun(now))
        expect(claimed).toMatchObject({ userId: me, run: { id: queued.run.id, status: 'running', startedAt: now } })
        expect(await run((s) => s.claimAgentRun(now))).toBeNull()
        expect((await run((s) => s.queueAgentRun(me, manual(app.id), now))).created).toBe(false)

        await run((s) =>
          s.finishAgentRun(queued.run.id, {
            status: 'done',
            summary: 'Added prep notes.',
            error: null,
            costUsd: 0.12,
            finishedAt: now,
          }),
        )
        const [done] = await run((s) => s.listAgentRuns(me, { applicationId: app.id, limit: 5 }))
        expect(done).toMatchObject({ status: 'done', summary: 'Added prep notes.', costUsd: 0.12, finishedAt: now })
        expect((await run((s) => s.queueAgentRun(me, manual(app.id), now))).created).toBe(true)
      })

      it('never queues an automatic job twice for the same subject', async () => {
        const app = await run((s) => s.createApplication(me, base, you))
        const auto = { job: 'prep_notes', applicationId: app.id, trigger: 'auto', subjectKey: 'prep_notes:r1' } as const
        const first = await run((s) => s.queueAgentRun(me, auto, now))
        await run((s) => s.claimAgentRun(now))
        await run((s) =>
          s.finishAgentRun(first.run.id, {
            status: 'failed',
            summary: null,
            error: 'x',
            costUsd: null,
            finishedAt: now,
          }),
        )
        expect(await run((s) => s.queueAgentRun(me, auto, now))).toMatchObject({
          created: false,
          run: { id: first.run.id },
        })
        expect((await run((s) => s.queueAgentRun(me, { ...auto, subjectKey: 'prep_notes:r2' }, now))).created).toBe(
          true,
        )
      })

      it('refuses an application that isn’t yours, and claims the oldest first', async () => {
        const other = (await run((s) => s.upsertUser(profile('other')))).id
        const theirs = await run((s) => s.createApplication(other, base, you))
        await expect(run((s) => s.queueAgentRun(me, manual(theirs.id), now))).rejects.toMatchObject({
          _tag: 'ApplicationNotFound',
        })
        const tidy = await run((s) =>
          s.queueAgentRun(me, { job: 'tidy', applicationId: null, trigger: 'manual', subjectKey: null }, now),
        )
        await run((s) => s.queueAgentRun(other, manual(theirs.id), new Date(now.getTime() + 1000)))
        expect((await run((s) => s.claimAgentRun(now)))?.run.id).toBe(tidy.run.id)
        expect((await run((s) => s.claimAgentRun(now)))?.userId).toBe(other)
      })

      it('fails runs a stopped server left running', async () => {
        const app = await run((s) => s.createApplication(me, base, you))
        await run((s) => s.queueAgentRun(me, manual(app.id), now))
        await run((s) => s.claimAgentRun(now))
        await run((s) => s.failInterruptedAgentRuns(now))
        expect(await run((s) => s.listAgentRuns(me, { limit: 5 }))).toMatchObject([
          { status: 'failed', error: 'The server stopped while this ran.', finishedAt: now },
        ])
        expect(await run((s) => s.listAgentRuns(me, { status: 'running', limit: 5 }))).toEqual([])
      })
    })

    describe('activity', () => {
      it('logs each change with who made it, how sure and why, and skips edits that change nothing', async () => {
        const app = await run((s) => s.createApplication(me, base, you))
        await run((s) => s.updateApplication(me, app.id, { role: base.role, location: null }, you))
        await run((s) => s.updateApplication(me, app.id, { role: 'Staff Engineer', salary: '£130k' }, claude))
        const round = await run((s) =>
          s.addInterview(
            me,
            { applicationId: app.id, kind: 'technical', outcome: 'scheduled', scheduledAt: new Date('2026-12-15') },
            claude,
          ),
        )
        await run((s) => s.updateInterview(me, round.id, { notes: 'bring laptop' }, you))
        await run((s) => s.updateInterview(me, round.id, { outcome: 'completed' }, you))
        await run((s) => s.setFollowUp(me, app.id, { at: new Date('2026-12-20'), label: 'Send thank-you' }, claude))
        const note = await run((s) => s.addNote(me, app.id, { title: 'Prep', body: 'Read their blog' }, claude))
        await run((s) => s.addContact(me, app.id, { name: 'Priya', role: 'Recruiter', email: null }, claude))

        expect(note.author).toEqual(claude.actor)
        const log = await entries(app.id)
        expect(log.map((e) => [e.change.kind, e.actor.kind])).toEqual([
          ['contact_added', 'agent'],
          ['note_added', 'agent'],
          ['follow_up', 'agent'],
          ['interview_updated', 'you'],
          ['interview_added', 'agent'],
          ['edited', 'agent'],
          ['created', 'you'],
        ])
        expect(log.find((e) => e.change.kind === 'edited')).toMatchObject({
          confidence: 0.95,
          evidence: { hit: 'Confirmed for Thursday' },
          change: {
            fields: ['role', 'salary'],
            before: { role: 'Mobile Engineer', salary: null },
            after: { role: 'Staff Engineer', salary: '£130k' },
          },
        })
        const detail = await run((s) => s.getApplication(me, app.id))
        expect(detail).toMatchObject({
          followUpLabel: 'Send thank-you',
          contacts: [{ name: 'Priya' }],
          prepNotes: [{ title: 'Prep', author: { kind: 'agent', name: 'Claude' } }],
        })
      })

      it('keeps the entries of a deleted application, named', async () => {
        const app = await run((s) => s.createApplication(me, base, you))
        await run((s) => s.deleteApplication(me, app.id, you))
        expect((await entries()).map((e) => [e.change.kind, e.applicationId, e.company])).toEqual([
          ['deleted', null, 'Acme'],
          ['created', null, 'Acme'],
        ])
      })

      it('marks changes by others unread until you look', async () => {
        const app = await run((s) => s.createApplication(me, base, you))
        await run((s) => s.changeStatus(me, { applicationId: app.id, to: 'interviewing' }, claude))
        expect((await entries()).map((e) => e.unread)).toEqual([true, false])
        await run((s) => s.markActivitySeen(me, new Date(Date.now() + 1000)))
        expect((await entries()).map((e) => e.unread)).toEqual([false, false])
      })

      it('pages newest first', async () => {
        const app = await run((s) => s.createApplication(me, base, you))
        for (const to of ['interviewing', 'offer', 'rejected'] as const) {
          await run((s) => s.changeStatus(me, { applicationId: app.id, to }, you))
        }
        const first = await run((s) => s.listActivity(me, { limit: 2 }, new Date()))
        expect(first.entries).toHaveLength(2)
        const rest = await run((s) =>
          s.listActivity(me, { limit: 2, before: first.nextBefore ?? undefined }, new Date()),
        )
        expect(rest.nextBefore).toBeNull()
        expect([...first.entries, ...rest.entries].map((e) => e.change.kind)).toEqual([
          'status',
          'status',
          'status',
          'created',
        ])
      })
    })

    describe('undo', () => {
      it('puts an agent’s status change back, and logs the reversal as yours', async () => {
        const app = await run((s) => s.createApplication(me, base, you))
        await run((s) => s.changeStatus(me, { applicationId: app.id, to: 'rejected' }, claude))
        const entry = await latest(app.id)
        expect(entry).toMatchObject({ undoable: true })
        await undo(entry.id)
        const detail = await run((s) => s.getApplication(me, app.id))
        expect(detail.status).toBe('applied')
        expect(detail.activity.map((e) => [e.change.kind, e.actor.kind, e.undoneAt !== null, e.undoable])).toEqual([
          ['status', 'you', false, false],
          ['status', 'agent', true, false],
          ['created', 'you', false, false],
        ])
        await expect(undo(entry.id)).rejects.toMatchObject({ _tag: 'CannotUndo', reason: 'Already undone.' })
      })

      it('won’t undo what has changed again since, what you did, or what is too old', async () => {
        const app = await run((s) => s.createApplication(me, base, you))
        await run((s) => s.changeStatus(me, { applicationId: app.id, to: 'interviewing' }, claude))
        const agentEntry = await latest(app.id)
        await run((s) => s.changeStatus(me, { applicationId: app.id, to: 'offer' }, you))
        const yourEntry = await latest(app.id)
        await expect(undo(agentEntry.id)).rejects.toMatchObject({ reason: 'It has changed again since.' })
        await expect(undo(yourEntry.id)).rejects.toMatchObject({ _tag: 'CannotUndo' })
        const later = new Date(Date.now() + UNDO_WINDOW_MS + 60_000)
        await expect(undo(agentEntry.id, later)).rejects.toMatchObject({ reason: 'Too old to undo.' })
        await expect(undo('00000000-0000-4000-8000-000000000000')).rejects.toMatchObject({ _tag: 'ActivityNotFound' })
        const other = (await run((s) => s.upsertUser(profile('other')))).id
        await expect(run((s) => s.undoActivity(other, agentEntry.id, you, new Date()))).rejects.toMatchObject({
          _tag: 'ActivityNotFound',
        })
      })

      it('removes what an agent added: an application, a round, a note, a contact', async () => {
        const app = await run((s) => s.createApplication(me, base, claude))
        const created = await latest(app.id)
        const round = await run((s) =>
          s.addInterview(me, { applicationId: app.id, kind: 'other', outcome: 'scheduled' }, claude),
        )
        await undo((await latest(app.id)).id)
        await run((s) => s.addNote(me, app.id, { title: null, body: 'x' }, claude))
        await undo((await latest(app.id)).id)
        await run((s) => s.addContact(me, app.id, { name: 'Sam', role: null, email: null }, claude))
        await undo((await latest(app.id)).id)
        const detail = await run((s) => s.getApplication(me, app.id))
        expect(detail.interviews.map((i) => i.id)).not.toContain(round.id)
        expect([detail.prepNotes, detail.contacts]).toEqual([[], []])

        await undo(created.id)
        await expect(run((s) => s.getApplication(me, app.id))).rejects.toMatchObject({ _tag: 'ApplicationNotFound' })
      })

      it('restores edited fields and follow-ups, unless they were changed again', async () => {
        const app = await run((s) => s.createApplication(me, base, you))
        await run((s) =>
          s.updateApplication(me, app.id, { role: 'Lead', appliedAt: new Date('2026-11-01T12:00:00Z') }, claude),
        )
        await undo((await latest(app.id)).id)
        expect(await run((s) => s.getApplication(me, app.id))).toMatchObject({
          role: base.role,
          appliedAt: base.appliedAt,
        })

        await run((s) => s.setFollowUp(me, app.id, { at: new Date('2026-12-20'), label: 'Deadline' }, claude))
        const followUp = await latest(app.id)
        await run((s) => s.updateApplication(me, app.id, { location: 'Remote' }, claude))
        const edit = await latest(app.id)
        await run((s) => s.updateApplication(me, app.id, { location: 'Berlin' }, you))
        await expect(undo(edit.id)).rejects.toMatchObject({ reason: 'It has changed again since.' })
        await undo(followUp.id)
        expect(await run((s) => s.getApplication(me, app.id))).toMatchObject({ followUpAt: null, followUpLabel: null })
      })

      it('doesn’t undo an application the inbox found: a rescan would bring it back', async () => {
        const result = await run((s) =>
          s.applyEmail(
            me,
            email('m1'),
            plan({ target: { kind: 'create', company: 'Beta', role: 'x', companyDomain: null, status: 'applied' } }),
          ),
        )
        const id = result.kind === 'recorded' ? (result.applicationId ?? '') : ''
        const entry = await latest(id)
        expect(entry).toMatchObject({ undoable: false, actor: { kind: 'inbox' } })
        await expect(undo(entry.id)).rejects.toMatchObject({ _tag: 'CannotUndo' })
      })
    })

    describe('questions', () => {
      it('asks once, shows on the application, and applies a yes as you', async () => {
        const app = await run((s) => s.createApplication(me, base, you))
        const proposal = { kind: 'status' as const, to: 'interviewing' as const, interviewKind: 'technical' as const }
        const q = await ask({ applicationId: app.id, text: 'Is Acme’s email an interview invite?', proposal })
        expect(q).toMatchObject({ company: 'Acme', role: base.role, answer: null })
        expect(await ask({ applicationId: app.id, proposal })).toBeNull()
        expect((await run((s) => s.listApplications(me)))[0]).toMatchObject({
          question: { id: q?.id, text: 'Is Acme’s email an interview invite?' },
          lastChange: { actor: { kind: 'agent', name: 'Claude' } },
        })

        const answered = await run((s) => s.answerQuestion(me, q?.id ?? '', 'yes', you.actor))
        expect(answered).toMatchObject({ answer: 'yes', answeredBy: { kind: 'you' } })
        const detail = await run((s) => s.getApplication(me, app.id))
        expect(detail).toMatchObject({ status: 'interviewing', interviews: [{ kind: 'technical' }], questions: [] })
        expect(detail.activity.map((e) => [e.change.kind, e.actor.kind])).toEqual([
          ['answered', 'you'],
          ['interview_added', 'you'],
          ['status', 'you'],
          ['asked', 'agent'],
          ['created', 'you'],
        ])
        await expect(run((s) => s.answerQuestion(me, q?.id ?? '', 'no', you.actor))).rejects.toMatchObject({
          _tag: 'QuestionNotFound',
        })
      })

      it('shows the newest change on the list when two land in the same millisecond', async () => {
        vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-15T08:00:00Z') })
        try {
          const app = await run((s) => s.createApplication(me, base, you))
          await ask({ applicationId: app.id, proposal: { kind: 'status', to: 'offer', interviewKind: null } })
          expect((await run((s) => s.listApplications(me)))[0]).toMatchObject({
            lastChange: { at: new Date('2026-12-15T08:00:00Z'), actor: { kind: 'agent', name: 'Claude' } },
          })
        } finally {
          vi.useRealTimers()
        }
      })

      it('records a no and changes nothing; an agent can relay your answer', async () => {
        const app = await run((s) => s.createApplication(me, base, you))
        const q = await ask({ applicationId: app.id, proposal: { kind: 'status', to: 'offer', interviewKind: null } })
        await run((s) => s.answerQuestion(me, q?.id ?? '', 'no', claude.actor))
        expect((await run((s) => s.getApplication(me, app.id))).status).toBe('applied')
        expect(await run((s) => s.listQuestions(me))).toEqual([])
        expect(await run((s) => s.listQuestions(me, { answeredSince: new Date(0) }))).toMatchObject([
          { id: q?.id, answer: 'no', answeredBy: { kind: 'agent' } },
        ])
      })

      it('adds the application the inbox asked about, with its email', async () => {
        const result = await run((s) =>
          s.applyEmail(
            me,
            email('m1', { intent: 'application_confirmation', intentConfidence: 0.6, subject: 'Thanks for applying' }),
            plan({
              evidence: { before: '', hit: 'Thanks for applying', after: '' },
              question: {
                text: 'Did you apply to Vercel?',
                yesLabel: 'Add it',
                noLabel: 'Ignore',
                company: 'Vercel',
                proposal: {
                  kind: 'create',
                  company: 'Vercel',
                  role: 'Design Engineer',
                  companyDomain: 'vercel.com',
                  status: 'applied',
                },
              },
            }),
          ),
        )
        const questionId = result.kind === 'recorded' ? result.questionId : null
        const [open] = await run((s) => s.listQuestions(me))
        expect(open).toMatchObject({
          id: questionId,
          applicationId: null,
          company: 'Vercel',
          askedBy: { kind: 'inbox' },
          confidence: 0.6,
          evidence: { hit: 'Thanks for applying', from: 'talent@acme.com' },
        })
        const answered = await run((s) => s.answerQuestion(me, questionId ?? '', 'yes', you.actor))
        const detail = await run((s) => s.getApplication(me, answered.applicationId ?? ''))
        expect(detail).toMatchObject({
          company: 'Vercel',
          source: 'email',
          appliedAt: new Date('2026-11-25T12:00:00Z'),
          emails: [{ subject: 'Thanks for applying' }],
        })
      })
    })

    it('erases one person’s data and leaves everyone else’s', async () => {
      const other = (await run((s) => s.upsertUser(profile('other')))).id
      for (const who of [me, other]) {
        const app = await run((s) => s.createApplication(who, base, you))
        await run((s) => s.addNote(who, app.id, { title: null, body: 'x' }, claude))
        await run((s) => s.applyEmail(who, email('m1'), plan({})))
        await run((s) =>
          s.createAgentToken({
            userId: who,
            name: 't',
            hint: 'abcd',
            access: 'agent',
            client: 'claude',
            tokenHash: who,
          }),
        )
        await run((s) =>
          s.setPreferences(who, { ...DEFAULT_PREFERENCES, inbox: { ...DEFAULT_PREFERENCES.inbox, offers: false } }),
        )
        await run((s) => s.connectMailbox({ userId: who, provider: 'imap', address: 'imap/x' }))
        await run((s) => s.startMailboxSync(who, new Date('2026-09-01')))
        await run((s) => s.markOnboarded(who, new Date()))
      }
      await run((s) => s.deleteEverything(me))

      const state = (who: string) =>
        run((s) =>
          Effect.all({
            apps: s.listApplications(who),
            activity: s.listActivity(who, { limit: 10 }, new Date()),
            tokens: s.listAgentTokens(who),
            emails: s.knownMessageIds(who, 'inbound', ['m1']),
            preferences: s.getPreferences(who),
            mailbox: s.getMailbox(who),
          }),
        )
      expect(await state(me)).toMatchObject({
        apps: [],
        activity: { entries: [] },
        tokens: [],
        emails: new Set(),
        preferences: DEFAULT_PREFERENCES,
        mailbox: { startDate: null },
      })
      const theirs = await state(other)
      expect(theirs.apps).toHaveLength(1)
      expect(theirs.activity.entries.length).toBeGreaterThan(0)
      expect(theirs.tokens).toHaveLength(1)
      expect(theirs.emails).toEqual(new Set(['m1']))
      expect(theirs.preferences.inbox.offers).toBe(false)
      expect(theirs.mailbox?.startDate).not.toBeNull()
    })

    it('saves preferences, with defaults until then', async () => {
      expect(await run((s) => s.getPreferences(me))).toEqual(DEFAULT_PREFERENCES)
      const changed = { ...DEFAULT_PREFERENCES, agents: { ...DEFAULT_PREFERENCES.agents, minConfidence: 0.7 } }
      await run((s) => s.setPreferences(me, changed))
      expect(await run((s) => s.getPreferences(me))).toEqual(changed)
    })

    it('searches applications and emails, literally and only your own', async () => {
      await run((s) => s.createApplication(me, { ...base, company: 'Figma', location: 'London' }, you))
      await run((s) => s.createApplication(me, { ...base, company: '100% Remote Co' }, you))
      await run((s) => s.applyEmail(me, email('m1', { subject: 'Your Figma interview', fromName: 'Priya' }), plan({})))
      const other = (await run((s) => s.upsertUser(profile('other')))).id
      await run((s) => s.createApplication(other, { ...base, company: 'Figma' }, you))

      const found = await run((s) => s.search(me, 'figma'))
      expect(found.applications.map((a) => a.company)).toEqual(['Figma'])
      expect(found.emails.map((e) => e.subject)).toEqual(['Your Figma interview'])
      expect((await run((s) => s.search(me, 'london'))).applications).toHaveLength(1)
      expect((await run((s) => s.search(me, 'priya'))).emails).toHaveLength(1)
      expect((await run((s) => s.search(me, '%'))).applications.map((a) => a.company)).toEqual(['100% Remote Co'])
      expect(await run((s) => s.search(me, '  '))).toEqual({ applications: [], emails: [] })
    })

    it('pauses the sync until resumed, even across a restart', async () => {
      const now = new Date('2026-12-01T00:00:00Z')
      const lease = new Date(now.getTime() + 60_000)
      await run((s) => s.connectMailbox({ userId: me, provider: 'imap', address: 'imap/x' }))
      await run((s) => s.startMailboxSync(me, new Date('2026-09-01')))
      await run((s) => s.setMailboxPaused(me, true))
      expect(await run((s) => s.claimMailbox(me, now, lease))).toBeNull()
      // Startup reconnects the mailbox: it must stay paused.
      await run((s) => s.connectMailbox({ userId: me, provider: 'imap', address: 'imap/x' }))
      expect(await run((s) => s.getMailbox(me))).toMatchObject({ status: 'paused' })
      await run((s) => s.setMailboxPaused(me, false))
      expect(await run((s) => s.claimMailbox(me, now, lease))).not.toBeNull()
    })

    it('forgets what the inbox said and asked on a rescan, and keeps what you did', async () => {
      await run((s) => s.connectMailbox({ userId: me, provider: 'imap', address: 'imap/x' }))
      await run((s) => s.startMailboxSync(me, new Date('2026-09-01')))
      const app = await run((s) => s.createApplication(me, base, you))
      await run((s) =>
        s.applyEmail(
          me,
          email('m1'),
          plan({
            target: { kind: 'existing', applicationId: app.id, role: null },
            question: {
              text: 'Is it?',
              yesLabel: 'Yes',
              noLabel: 'No',
              company: 'Acme',
              proposal: { kind: 'status', to: 'rejected', interviewKind: null },
            },
          }),
        ),
      )
      expect(await run((s) => s.listQuestions(me))).toHaveLength(1)
      await run((s) => s.rescanMailbox(me, new Date()))
      expect(await run((s) => s.listQuestions(me))).toEqual([])
      const log = await run((s) => s.listActivity(me, { limit: 10 }, new Date()))
      expect(log.entries.map((e) => e.actor.kind)).toEqual(['you'])
    })
  })
}
