import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

import { ApplicationNotFound, InterviewNotFound } from '@job-tracker/contracts/errors'
import type { AgentToken, Mailbox, User } from '@job-tracker/contracts/models'
import type { ApplicationStatus } from '@job-tracker/contracts/types'
import { aliasForMerge, mergedFields, mergedStatus } from '@job-tracker/domain/duplicates'
import { UNKNOWN_ROLE } from '@job-tracker/domain/emailPlan'
import { nextStatusForEmail } from '@job-tracker/domain/status'
import { createClient } from '@libsql/client'
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lt, max, or, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/libsql'
import type { LibSQLDatabase } from 'drizzle-orm/libsql'
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core'
import { Effect, Layer, Schema, Semaphore } from 'effect'

import { DatabaseError } from '../../errors'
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

type Db = LibSQLDatabase<typeof schema>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

/**
 * A transaction that takes SQLite's write lock up front (BEGIN IMMEDIATE),
 * so it can't fail halfway with "database is locked" when another process
 * (the import script, a backup) holds the file.
 */
const transaction = <A>(db: Db, fn: (tx: Tx) => Promise<A>) => db.transaction(fn, { behavior: 'immediate' })

/** The later of a stored timestamp and `at`. SQLite's max() is NULL when either side is. */
const later = (column: SQLiteColumn, at: Date) => sql`max(coalesce(${column}, ${at.getTime()}), ${at.getTime()})`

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

async function readApplication(tx: Tx, userId: string, applicationId: string) {
  const [row] = await tx
    .select({ status: applications.status, appliedAt: applications.appliedAt, role: applications.role })
    .from(applications)
    .where(ownApplication(userId, applicationId))
  return row ?? null
}

async function changeStatusIn(tx: Tx, userId: string, change: StatusChange & { emailId?: string | null; at?: Date }) {
  const current = await readApplication(tx, userId, change.applicationId)
  if (!current) {
    throw new ApplicationNotFound({ id: change.applicationId })
  }
  if (current.status === change.to) {
    return null
  }
  const at = change.at ?? new Date()
  await tx
    .update(applications)
    .set({ status: change.to, lastActivityAt: later(applications.lastActivityAt, at) })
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

/**
 * Store implementation over a Drizzle SQLite handle. Exported for tests.
 *
 * Every method runs under one in-process lock. SQLite allows one writer at a
 * time and the driver is synchronous, so a statement waiting for the write
 * lock would block the JavaScript thread, and the transaction holding the
 * lock could never reach its COMMIT. Queuing here, in Effect, avoids that.
 * Each operation takes about a millisecond, and there is one user.
 */
export function makeSqliteStore(db: Db): StoreShape {
  const lock = Semaphore.makeUnsafe(1)
  // Uninterruptible: an interrupted caller must not release the lock while
  // its promise is still writing.
  const locked = <A, E>(effect: Effect.Effect<A, E>) => lock.withPermit(Effect.uninterruptible(effect))

  /** Bridges a Drizzle promise into Effect: any thrown error becomes a typed DatabaseError. */
  const query = <A>(run: () => Promise<A>) =>
    locked(Effect.tryPromise({ try: run, catch: (cause) => new DatabaseError({ cause }) }))

  /**
   * Same, for transactions that may throw ApplicationNotFound on purpose
   * (throwing is how you abort a Drizzle transaction); that one stays typed.
   */
  const txQuery = <A>(run: () => Promise<A>) =>
    locked(
      Effect.tryPromise({
        try: run,
        catch: (cause) => (Schema.is(ApplicationNotFound)(cause) ? cause : new DatabaseError({ cause })),
      }),
    )

  return {
    // Accounts

    upsertUser: (profile) =>
      query(() =>
        db
          .insert(users)
          .values(profile)
          .onConflictDoUpdate({ target: users.email, set: { name: profile.name } })
          .returning(),
      ).pipe(Effect.map((rows) => toUser(single(rows)))),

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
          .returning({ id: agentTokens.id, userId: agentTokens.userId, access: agentTokens.access })
        if (!row) {
          return null
        }
        const [user] = await db.select().from(users).where(eq(users.id, row.userId))
        return user ? { user: toUser(user), tokenId: row.id, access: row.access } : null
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
        transaction(db, async (tx) => {
          const [existing] = await tx.select().from(mailboxes).where(eq(mailboxes.userId, c.userId))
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
            cursor: p.cursor ? later(mailboxes.cursor, p.cursor) : sql`${mailboxes.cursor}`,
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
        transaction(db, async (tx) => {
          const [mailbox] = await tx.select().from(mailboxes).where(eq(mailboxes.userId, userId))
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
        transaction(db, async (tx) => {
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

    changeStatus: (userId, change) => txQuery(() => transaction(db, (tx) => changeStatusIn(tx, userId, change))),

    mergeApplications: (userId, sourceId, targetId) =>
      txQuery(() =>
        transaction(db, async (tx) => {
          if (sourceId === targetId) {
            return
          }
          const rows = await tx
            .select()
            .from(applications)
            .where(and(eq(applications.userId, userId), inArray(applications.id, [sourceId, targetId])))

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
          await tx.run(sql`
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
        transaction(db, async (tx) => {
          if (!(await readApplication(tx, userId, input.applicationId))) {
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
        transaction(db, async (tx): Promise<ApplyEmailResult> => {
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
            const current = await readApplication(tx, userId, plan.target.applicationId)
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
                .set({ appliedAt, role, lastActivityAt: later(applications.lastActivityAt, at) })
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
  return {
    id: row.id,
    name: row.name,
    hint: row.hint,
    access: row.access,
    lastUsedAt: row.lastUsedAt,
    createdAt: row.createdAt,
  }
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
 * Opens the database file, creating it (and its folder) if needed.
 *
 * WAL mode lets readers outside the server (a backup, `sqlite3` in a
 * terminal) work while it writes, and makes commits cheaper. It is stored in
 * the file, so setting it once is enough. libsql turns foreign keys on by
 * default; the cascades in schema.ts depend on that, so check it.
 */
export async function openDatabase(path: string) {
  if (path !== ':memory:') {
    mkdirSync(dirname(path), { recursive: true })
  }
  // `timeout`: wait up to 5s for another process's write lock instead of failing at once.
  const client = createClient({ url: `file:${path}`, timeout: 5000 })
  await client.execute('PRAGMA journal_mode = WAL')
  const { rows } = await client.execute('PRAGMA foreign_keys')
  if (rows[0]?.[0] !== 1) {
    client.close()
    throw new Error('SQLite foreign keys are off; cascading deletes would leave orphaned rows.')
  }
  return { client, db: drizzle(client, { schema }) }
}

/**
 * Layer that provides `Store` backed by a SQLite file. Built once for the
 * life of the process (see ../../runtime.ts); the file is closed when the
 * runtime is disposed.
 */
export const SqliteStoreLayer = (path: string) =>
  Layer.effect(
    Store,
    Effect.gen(function* () {
      const { db } = yield* Effect.acquireRelease(
        Effect.tryPromise({ try: () => openDatabase(path), catch: (cause) => new DatabaseError({ cause }) }),
        ({ client }) => Effect.sync(() => client.close()),
      )
      return Store.of(makeSqliteStore(db))
    }),
  )
