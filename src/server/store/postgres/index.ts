import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lt, max, or, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-postgres'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { Effect, Layer, Schema } from 'effect'
import { Pool } from 'pg'

import { aliasForMerge, mergedFields, mergedStatus } from '~/domain/duplicates'
import { UNKNOWN_ROLE } from '~/domain/emailPlan'
import type { AgentToken, Mailbox, User } from '~/domain/models'
import { nextStatusForEmail } from '~/domain/status'
import type { ApplicationStatus } from '~/domain/types'

import { ApplicationNotFound, DatabaseError, InterviewNotFound } from '../../errors'
import { Store } from '../Store'
import type { ApplyEmailResult, StatusChange, StoreShape } from '../Store'
import {
  agentTokens,
  applications,
  companyAliases,
  emails,
  interviews,
  mailboxes,
  schema,
  sessions,
  statusEvents,
  users,
} from './schema'

type Db = NodePgDatabase<typeof schema>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

/** Owner of rows created before sign-in existed (see migration 0001). */
const LEGACY_OWNER_ID = '00000000-0000-0000-0000-000000000000'

/** Bridges a Drizzle promise into Effect: any thrown error becomes a typed DatabaseError. */
const query = <A>(run: () => Promise<A>) =>
  Effect.tryPromise({ try: run, catch: (cause) => new DatabaseError({ cause }) })

/**
 * Same, for transactions that may throw ApplicationNotFound on purpose
 * (throwing is how you abort a Drizzle transaction); that one stays typed.
 */
const txQuery = <A>(run: () => Promise<A>) =>
  Effect.tryPromise({
    try: run,
    catch: (cause) => (Schema.is(ApplicationNotFound)(cause) ? cause : new DatabaseError({ cause })),
  })

/** `INSERT … RETURNING` yields one row; make that explicit instead of `rows[0]!`. */
function single<T>(rows: Array<T>): T {
  const [row] = rows
  if (row === undefined) {
    throw new Error('Expected a row to be returned')
  }
  return row
}

const ownApplication = (userId: string, id: string) => and(eq(applications.id, id), eq(applications.userId, userId))

/** Interviews have no user_id of their own; they belong to whoever owns the application. */
const ownInterview = (db: Db, userId: string, id: string) =>
  and(
    eq(interviews.id, id),
    inArray(
      interviews.applicationId,
      db.select({ id: applications.id }).from(applications).where(eq(applications.userId, userId)),
    ),
  )

async function lockApplication(tx: Tx, userId: string, applicationId: string) {
  // FOR UPDATE locks the row so two concurrent changes (you click
  // "Rejected" while email sync processes a rejection) can't both read the
  // old status and log duplicate events.
  const [row] = await tx
    .select({ status: applications.status, appliedAt: applications.appliedAt, role: applications.role })
    .from(applications)
    .where(ownApplication(userId, applicationId))
    .for('update')
  return row ?? null
}

async function changeStatusIn(tx: Tx, userId: string, change: StatusChange & { emailId?: string | null; at?: Date }) {
  const current = await lockApplication(tx, userId, change.applicationId)
  if (!current) {
    throw new ApplicationNotFound({ id: change.applicationId })
  }
  if (current.status === change.to) {
    return null
  }
  const at = change.at ?? new Date()
  await tx
    .update(applications)
    .set({ status: change.to, lastActivityAt: sql`greatest(${applications.lastActivityAt}, ${at})` })
    .where(eq(applications.id, change.applicationId))
  // Events are dated by the email that caused them, so a backfill rebuilds
  // a real timeline. But never earlier than the latest event: the history
  // must still read in the order the statuses were applied, or an old email
  // found today would sort below the status it replaced.
  const [latest] = await tx
    .select({ at: max(statusEvents.createdAt) })
    .from(statusEvents)
    .where(eq(statusEvents.applicationId, change.applicationId))
  await tx.insert(statusEvents).values({
    applicationId: change.applicationId,
    fromStatus: current.status,
    toStatus: change.to,
    source: change.source,
    emailId: change.emailId ?? null,
    createdAt: latest?.at && latest.at >= at ? new Date(latest.at.getTime() + 1) : at,
  })
  return { from: current.status }
}

async function nextRound(tx: Tx, applicationId: string) {
  const [row] = await tx
    .select({ maxRound: max(interviews.round) })
    .from(interviews)
    .where(eq(interviews.applicationId, applicationId))
  return (row?.maxRound ?? 0) + 1
}

/** Store implementation over a Drizzle Postgres handle. Exported for tests. */
export function makePostgresStore(db: Db): StoreShape {
  return {
    // Accounts

    upsertUser: (profile) =>
      query(() =>
        db.transaction(async (tx) => {
          const [found] = await tx.select().from(users).where(eq(users.email, profile.email))
          if (found) {
            return single(await tx.update(users).set({ name: profile.name }).where(eq(users.id, found.id)).returning())
          }
          const user = single(await tx.insert(users).values(profile).returning())
          // Whoever comes first inherits data entered before accounts existed.
          const [legacy] = await tx.delete(users).where(eq(users.id, LEGACY_OWNER_ID)).returning({ id: users.id })
          if (legacy) {
            await tx.update(applications).set({ userId: user.id }).where(eq(applications.userId, LEGACY_OWNER_ID))
            await tx.update(emails).set({ userId: user.id }).where(eq(emails.userId, LEGACY_OWNER_ID))
          }
          return user
        }),
      ).pipe(Effect.map(toUser)),

    createSession: (session) => query(() => db.insert(sessions).values(session)).pipe(Effect.asVoid),

    findSession: (tokenHash, now) =>
      query(() =>
        db
          .select({ user: users, expiresAt: sessions.expiresAt })
          .from(sessions)
          .innerJoin(users, eq(users.id, sessions.userId))
          .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now))),
      ).pipe(
        Effect.map(([row]) =>
          row
            ? {
                user: toUser(row.user),
                expiresAt: row.expiresAt,
              }
            : null,
        ),
      ),

    extendSession: (tokenHash, expiresAt) =>
      query(() => db.update(sessions).set({ expiresAt }).where(eq(sessions.tokenHash, tokenHash))).pipe(Effect.asVoid),

    deleteSession: (tokenHash) =>
      query(() => db.delete(sessions).where(eq(sessions.tokenHash, tokenHash))).pipe(Effect.asVoid),

    // Agent tokens

    createAgentToken: (token) =>
      query(() => db.insert(agentTokens).values(token).returning()).pipe(
        Effect.map((rows) => toAgentToken(single(rows))),
      ),

    listAgentTokens: (userId) =>
      query(() =>
        db.select().from(agentTokens).where(eq(agentTokens.userId, userId)).orderBy(desc(agentTokens.createdAt)),
      ).pipe(Effect.map((rows) => rows.map(toAgentToken))),

    useAgentToken: (tokenHash, now) =>
      query(async () => {
        const [row] = await db
          .update(agentTokens)
          .set({ lastUsedAt: now })
          .where(eq(agentTokens.tokenHash, tokenHash))
          .returning({ id: agentTokens.id, userId: agentTokens.userId })
        if (!row) {
          return null
        }
        const [user] = await db.select().from(users).where(eq(users.id, row.userId))
        return user ? { user: toUser(user), tokenId: row.id } : null
      }),

    deleteAgentToken: (userId, id) =>
      query(() => db.delete(agentTokens).where(and(eq(agentTokens.id, id), eq(agentTokens.userId, userId)))).pipe(
        Effect.asVoid,
      ),

    markOnboarded: (userId, at) =>
      query(() =>
        db
          .update(users)
          .set({ onboardedAt: sql`coalesce(${users.onboardedAt}, ${at})` })
          .where(eq(users.id, userId)),
      ).pipe(Effect.asVoid),

    // Mailboxes

    getMailbox: (userId) =>
      query(() => db.select().from(mailboxes).where(eq(mailboxes.userId, userId))).pipe(
        Effect.map(([row]) => (row ? toMailbox(row) : null)),
      ),

    connectMailbox: (c) =>
      query(() =>
        db.transaction(async (tx) => {
          const [existing] = await tx.select().from(mailboxes).where(eq(mailboxes.userId, c.userId)).for('update')
          if (existing && existing.address === c.address && existing.provider === c.provider) {
            return single(
              await tx
                .update(mailboxes)
                .set({ status: 'active', lastError: null })
                .where(eq(mailboxes.id, existing.id))
                .returning(),
            )
          }
          if (existing) {
            await tx.delete(mailboxes).where(eq(mailboxes.id, existing.id))
          }
          // Keep the start date you picked: another folder or account still
          // means "job mail since then", and the new folder is read from it.
          return single(
            await tx
              .insert(mailboxes)
              .values({ ...c, startDate: existing?.startDate ?? null })
              .returning(),
          )
        }),
      ).pipe(Effect.map(toMailbox)),

    startMailboxSync: (userId, startDate) =>
      query(() =>
        db
          .update(mailboxes)
          .set({
            startDate,
            uidValidity: null,
            lastUid: null,
            cursor: null,
            remaining: 0,
            scanned: 0,
            matched: 0,
            lastError: null,
          })
          .where(eq(mailboxes.userId, userId)),
      ).pipe(Effect.asVoid),

    claimMailbox: (userId, now, leaseUntil) =>
      query(() =>
        db
          .update(mailboxes)
          .set({ leaseUntil })
          .where(
            and(
              eq(mailboxes.userId, userId),
              eq(mailboxes.status, 'active'),
              isNotNull(mailboxes.startDate),
              or(isNull(mailboxes.leaseUntil), lt(mailboxes.leaseUntil, now)),
            ),
          )
          .returning(),
      ).pipe(Effect.map(([row]) => (row ? toMailbox(row) : null))),

    recordSyncProgress: (mailboxId, p) =>
      query(() =>
        db
          .update(mailboxes)
          .set({
            uidValidity: p.uidValidity,
            lastUid: p.lastUid,
            cursor: p.cursor ? sql`greatest(${mailboxes.cursor}, ${p.cursor})` : sql`${mailboxes.cursor}`,
            remaining: p.remaining,
            scanned: sql`${mailboxes.scanned} + ${p.scannedDelta}`,
            matched: sql`${mailboxes.matched} + ${p.matchedDelta}`,
          })
          .where(eq(mailboxes.id, mailboxId)),
      ).pipe(Effect.asVoid),

    releaseMailbox: (mailboxId, outcome) =>
      query(() =>
        db
          .update(mailboxes)
          .set({
            leaseUntil: null,
            lastSyncedAt: outcome.syncedAt,
            lastError: outcome.error,
            status: outcome.status ?? sql`${mailboxes.status}`,
          })
          .where(eq(mailboxes.id, mailboxId)),
      ).pipe(Effect.asVoid),

    rescanMailbox: (userId, now) =>
      query(() =>
        db.transaction(async (tx) => {
          const [mailbox] = await tx.select().from(mailboxes).where(eq(mailboxes.userId, userId)).for('update')
          if (!mailbox?.startDate) {
            return 'no_mailbox' as const
          }
          if (mailbox.leaseUntil && mailbox.leaseUntil > now) {
            return 'busy' as const
          }
          await tx.delete(emails).where(eq(emails.userId, userId))
          // Interviews and status events go with them (on delete cascade).
          await tx.delete(applications).where(and(eq(applications.userId, userId), eq(applications.source, 'email')))
          await tx
            .update(mailboxes)
            .set({
              uidValidity: null,
              lastUid: null,
              cursor: null,
              remaining: 0,
              scanned: 0,
              matched: 0,
              lastError: null,
            })
            .where(eq(mailboxes.id, mailbox.id))
          return 'started' as const
        }),
      ),

    // Applications

    listApplications: (userId) =>
      query(() =>
        db.query.applications.findMany({
          where: eq(applications.userId, userId),
          orderBy: [desc(applications.lastActivityAt)],
          with: { interviews: { columns: { id: true, round: true, kind: true, outcome: true, scheduledAt: true } } },
        }),
      ),

    listApplicationsForMatching: (userId) =>
      query(() =>
        db
          .select({
            id: applications.id,
            company: applications.company,
            role: applications.role,
            companyDomain: applications.companyDomain,
            status: applications.status,
          })
          .from(applications)
          .where(eq(applications.userId, userId)),
      ),

    getApplication: (userId, id) =>
      query(() =>
        db.query.applications.findFirst({
          where: ownApplication(userId, id),
          with: {
            interviews: { orderBy: [asc(interviews.round)] },
            emails: { orderBy: [desc(emails.receivedAt)] },
            statusEvents: { orderBy: [desc(statusEvents.createdAt)] },
          },
        }),
      ).pipe(Effect.flatMap((app) => (app ? Effect.succeed(app) : Effect.fail(new ApplicationNotFound({ id }))))),

    createApplication: (userId, input) =>
      query(() =>
        db.transaction(async (tx) => {
          const app = single(
            await tx
              .insert(applications)
              .values({ ...input, userId })
              .returning(),
          )
          await tx.insert(statusEvents).values({
            applicationId: app.id,
            fromStatus: null,
            toStatus: app.status,
            source: 'manual',
          })
          return app
        }),
      ),

    updateApplication: (userId, id, patch) =>
      query(() =>
        db
          .update(applications)
          .set({ ...patch, lastActivityAt: new Date() })
          .where(ownApplication(userId, id))
          .returning({ id: applications.id }),
      ).pipe(Effect.flatMap((rows) => (rows.length ? Effect.void : Effect.fail(new ApplicationNotFound({ id }))))),

    deleteApplication: (userId, id) =>
      query(() => db.delete(applications).where(ownApplication(userId, id))).pipe(Effect.asVoid),

    changeStatus: (userId, change) => txQuery(() => db.transaction((tx) => changeStatusIn(tx, userId, change))),

    mergeApplications: (userId, sourceId, targetId) =>
      txQuery(() =>
        db.transaction(async (tx) => {
          if (sourceId === targetId) {
            return
          }
          // Lock both rows, in id order so two opposite merges can't deadlock.
          const rows = await tx
            .select()
            .from(applications)
            .where(and(eq(applications.userId, userId), inArray(applications.id, [sourceId, targetId])))
            .orderBy(asc(applications.id))
            .for('update')
          const source = rows.find((r) => r.id === sourceId)
          const target = rows.find((r) => r.id === targetId)
          if (!source) {
            throw new ApplicationNotFound({ id: sourceId })
          }
          if (!target) {
            throw new ApplicationNotFound({ id: targetId })
          }

          for (const table of [emails, interviews, statusEvents]) {
            await tx.update(table).set({ applicationId: targetId }).where(eq(table.applicationId, sourceId))
          }
          // Rounds from both, renumbered in the order they happened.
          await tx.execute(sql`
            update ${interviews} set round = ordered.n
            from (
              select id, row_number() over (order by coalesce(scheduled_at, created_at), round, created_at) as n
              from ${interviews} where application_id = ${targetId}
            ) as ordered
            where ${interviews.id} = ordered.id`)
          await tx.update(applications).set(mergedFields(target, source)).where(eq(applications.id, targetId))
          await tx.delete(applications).where(eq(applications.id, sourceId))
          // Logged as an event of its own, so the history says why the status changed.
          await changeStatusIn(tx, userId, {
            applicationId: targetId,
            to: mergedStatus(target.status, source.status),
            source: 'manual',
          })

          // Links that pointed at the source's company now point at the target's.
          await tx
            .update(companyAliases)
            .set({ company: target.company })
            .where(and(eq(companyAliases.userId, userId), eq(companyAliases.company, source.company)))
          const alias = aliasForMerge(source, target)
          if (alias) {
            await tx
              .insert(companyAliases)
              .values({ ...alias, userId })
              .onConflictDoUpdate({
                target: [companyAliases.userId, companyAliases.key],
                set: { company: alias.company },
              })
          }
        }),
      ),

    listCompanyAliases: (userId) =>
      query(() =>
        db
          .select({
            key: companyAliases.key,
            label: companyAliases.label,
            company: companyAliases.company,
          })
          .from(companyAliases)
          .where(eq(companyAliases.userId, userId)),
      ),

    addInterview: (userId, input) =>
      txQuery(() =>
        db.transaction(async (tx) => {
          // Lock the parent so two "add round" clicks can't both get round N.
          if (!(await lockApplication(tx, userId, input.applicationId))) {
            throw new ApplicationNotFound({ id: input.applicationId })
          }
          const interview = single(
            await tx
              .insert(interviews)
              .values({ ...input, round: await nextRound(tx, input.applicationId) })
              .returning(),
          )
          await tx
            .update(applications)
            .set({ lastActivityAt: new Date() })
            .where(eq(applications.id, input.applicationId))
          return interview
        }),
      ),

    updateInterview: (userId, id, patch) =>
      query(() =>
        db
          .update(interviews)
          .set(patch)
          .where(ownInterview(db, userId, id))
          .returning({ id: interviews.id }),
      ).pipe(Effect.flatMap((rows) => (rows.length ? Effect.void : Effect.fail(new InterviewNotFound({ id }))))),

    deleteInterview: (userId, id) =>
      query(() => db.delete(interviews).where(ownInterview(db, userId, id))).pipe(Effect.asVoid),

    // Emails

    knownMessageIds: (userId, provider, ids) =>
      ids.length === 0
        ? Effect.succeed(new Set<string>())
        : query(() =>
            db
              .select({ id: emails.providerMessageId })
              .from(emails)
              .where(
                and(
                  eq(emails.userId, userId),
                  eq(emails.provider, provider),
                  inArray(emails.providerMessageId, [...ids]),
                ),
              ),
          ).pipe(Effect.map((rows) => new Set(rows.map((r) => r.id)))),

    findThreadApplication: (userId, provider, threadId) =>
      query(() =>
        db
          .select({ applicationId: emails.applicationId })
          .from(emails)
          .where(
            and(
              eq(emails.userId, userId),
              eq(emails.provider, provider),
              eq(emails.threadId, threadId),
              isNotNull(emails.applicationId),
            ),
          )
          .orderBy(desc(emails.receivedAt))
          .limit(1),
      ).pipe(Effect.map(([row]) => row?.applicationId ?? null)),

    applyEmail: (userId, email, plan) =>
      query(() =>
        db.transaction(async (tx): Promise<ApplyEmailResult> => {
          // The unique index on (user, provider, message id) makes this the
          // idempotency check: a second run inserts nothing and stops here.
          const [row] = await tx
            .insert(emails)
            .values({ ...email, userId })
            .onConflictDoNothing({ target: [emails.userId, emails.provider, emails.providerMessageId] })
            .returning({ id: emails.id })
          if (!row) {
            return { kind: 'duplicate' }
          }
          const at = email.receivedAt
          let applicationId: string | null = null
          let createdApplication = false
          let newStatus: ApplicationStatus | null = null

          if (plan.target.kind === 'create') {
            const app = single(
              await tx
                .insert(applications)
                .values({
                  userId,
                  company: plan.target.company,
                  role: plan.target.role,
                  companyDomain: plan.target.companyDomain,
                  status: plan.target.status,
                  source: 'email',
                  appliedAt: at,
                  lastActivityAt: at,
                })
                .returning(),
            )
            await tx.insert(statusEvents).values({
              applicationId: app.id,
              fromStatus: null,
              toStatus: app.status,
              source: 'email',
              emailId: row.id,
              createdAt: at,
            })
            applicationId = app.id
            createdApplication = true
            newStatus = app.status
          } else if (plan.target.kind === 'existing') {
            const current = await lockApplication(tx, userId, plan.target.applicationId)
            // Deleted since we planned (or not theirs): keep the email, unattached.
            if (current) {
              applicationId = plan.target.applicationId
              const next = plan.statusIntent ? nextStatusForEmail(current.status, plan.statusIntent) : null
              if (next) {
                await changeStatusIn(tx, userId, {
                  applicationId,
                  to: next,
                  source: 'email',
                  emailId: row.id,
                  at,
                })
                newStatus = next
              }
              // An older confirmation tells us when you really applied.
              const appliedAt =
                plan.statusIntent === 'application_confirmation' && at < current.appliedAt ? at : current.appliedAt
              // Created from an email that didn't name the role; a later one might.
              const role = current.role === UNKNOWN_ROLE && plan.target.role ? plan.target.role : current.role
              await tx
                .update(applications)
                .set({ appliedAt, role, lastActivityAt: sql`greatest(${applications.lastActivityAt}, ${at})` })
                .where(eq(applications.id, applicationId))
            }
          }

          let interviewAdded = false
          if (applicationId) {
            await tx.update(emails).set({ applicationId }).where(eq(emails.id, row.id))
            if (plan.interviewKind) {
              // A scheduling thread ("pick a time" → "confirmed") is one round, not three.
              const [sameThread] = email.threadId
                ? await tx
                    .select({ id: interviews.id })
                    .from(interviews)
                    .innerJoin(emails, eq(emails.id, interviews.sourceEmailId))
                    .where(and(eq(interviews.applicationId, applicationId), eq(emails.threadId, email.threadId)))
                    .limit(1)
                : []
              if (!sameThread) {
                await tx.insert(interviews).values({
                  applicationId,
                  round: await nextRound(tx, applicationId),
                  kind: plan.interviewKind,
                  outcome: 'scheduled',
                  sourceEmailId: row.id,
                })
                interviewAdded = true
              }
            }
          }

          return { kind: 'recorded', emailId: row.id, applicationId, createdApplication, newStatus, interviewAdded }
        }),
      ),
  }
}

function toAgentToken(row: typeof agentTokens.$inferSelect): AgentToken {
  return { id: row.id, name: row.name, hint: row.hint, lastUsedAt: row.lastUsedAt, createdAt: row.createdAt }
}

function toUser(row: typeof users.$inferSelect): User {
  return { id: row.id, email: row.email, name: row.name, onboardedAt: row.onboardedAt, createdAt: row.createdAt }
}

function toMailbox(row: typeof mailboxes.$inferSelect): Mailbox {
  return {
    id: row.id,
    userId: row.userId,
    provider: row.provider,
    address: row.address,
    status: row.status,
    startDate: row.startDate,
    uidValidity: row.uidValidity,
    lastUid: row.lastUid,
    cursor: row.cursor,
    remaining: row.remaining,
    scanned: row.scanned,
    matched: row.matched,
    lastSyncedAt: row.lastSyncedAt,
    lastError: row.lastError,
    createdAt: row.createdAt,
  }
}

/**
 * Layer that provides `Store` backed by any Postgres.
 *
 * The app is one long-running process, so the layer is built once (see
 * ../../runtime.ts) and holds a small connection pool for its lifetime.
 * `acquireRelease` closes the pool when the runtime is disposed (shutdown).
 */
export const PostgresStoreLayer = (connectionString: string) =>
  Layer.effect(
    Store,
    Effect.gen(function* () {
      const pool = yield* Effect.acquireRelease(
        Effect.sync(() => {
          const p = new Pool({ connectionString, max: 5 })
          // An idle connection dropping (Postgres restarted) emits 'error';
          // unhandled, that would crash the process. The pool reconnects on
          // the next query, so logging is enough.
          p.on('error', (error) => Effect.runFork(Effect.logWarning('Postgres pool error', error)))
          return p
        }),
        (p) => Effect.promise(() => p.end()).pipe(Effect.ignore),
      )
      return Store.of(makePostgresStore(drizzle(pool, { schema })))
    }),
  )
