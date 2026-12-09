import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lt, max, or, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-postgres'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { Effect, Layer, Schema } from 'effect'
import { Client } from 'pg'

import type { Inbox, User } from '~/domain/models'
import { nextStatusForEmail } from '~/domain/status'
import type { ApplicationStatus } from '~/domain/types'

import { ApplicationNotFound, DatabaseError } from '../../errors'
import { Store } from '../Store'
import type { ApplyEmailResult, StatusChange, StoreShape } from '../Store'
import { applications, emails, inboxes, interviews, mailboxes, schema, sessions, statusEvents, users } from './schema'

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
    .select({ status: applications.status, appliedAt: applications.appliedAt })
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
          const [bySubject] = profile.subject
            ? await tx.select().from(users).where(eq(users.authSubject, profile.subject))
            : []
          const found = bySubject ?? (await tx.select().from(users).where(eq(users.email, profile.email)))[0]
          if (found) {
            return single(
              await tx
                .update(users)
                .set({
                  email: profile.email,
                  name: profile.name,
                  avatarUrl: profile.avatarUrl,
                  authSubject: profile.subject ?? found.authSubject,
                })
                .where(eq(users.id, found.id))
                .returning(),
            )
          }
          const user = single(
            await tx
              .insert(users)
              .values({
                authSubject: profile.subject,
                email: profile.email,
                name: profile.name,
                avatarUrl: profile.avatarUrl,
              })
              .returning(),
          )
          // Whoever signs in first inherits data entered before accounts existed.
          const [legacy] = await tx.delete(users).where(eq(users.id, LEGACY_OWNER_ID)).returning({ id: users.id })
          if (legacy) {
            await tx.update(applications).set({ userId: user.id }).where(eq(applications.userId, LEGACY_OWNER_ID))
            await tx.update(emails).set({ userId: user.id }).where(eq(emails.userId, LEGACY_OWNER_ID))
          }
          return user
        }),
      ).pipe(Effect.map(toUser)),

    findUserBySubject: (subject) =>
      query(() => db.select().from(users).where(eq(users.authSubject, subject))).pipe(
        Effect.map(([row]) => (row ? toUser(row) : null)),
      ),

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
                user: {
                  id: row.user.id,
                  email: row.user.email,
                  name: row.user.name,
                  avatarUrl: row.user.avatarUrl,
                  onboardedAt: row.user.onboardedAt,
                  createdAt: row.user.createdAt,
                },
                expiresAt: row.expiresAt,
              }
            : null,
        ),
      ),

    extendSession: (tokenHash, expiresAt) =>
      query(() => db.update(sessions).set({ expiresAt }).where(eq(sessions.tokenHash, tokenHash))).pipe(Effect.asVoid),

    deleteSession: (tokenHash) =>
      query(() => db.delete(sessions).where(eq(sessions.tokenHash, tokenHash))).pipe(Effect.asVoid),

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
          if (existing && existing.address === c.address) {
            // Reconnecting the same inbox (e.g. after access expired): keep progress.
            return single(
              await tx
                .update(mailboxes)
                .set({ refreshTokenEnc: c.refreshTokenEnc, status: 'active', lastError: null })
                .where(eq(mailboxes.id, existing.id))
                .returning(),
            )
          }
          if (existing) {
            await tx.delete(mailboxes).where(eq(mailboxes.id, existing.id))
          }
          return single(await tx.insert(mailboxes).values(c).returning())
        }),
      ).pipe(Effect.map(toMailbox)),

    disconnectMailbox: (userId) =>
      query(() =>
        db.delete(mailboxes).where(eq(mailboxes.userId, userId)).returning({ token: mailboxes.refreshTokenEnc }),
      ).pipe(Effect.map(([row]) => row?.token ?? null)),

    startMailboxSync: (userId, startDate) =>
      query(() =>
        db
          .update(mailboxes)
          .set({ startDate, cursor: startDate, scanned: 0, matched: 0, lastError: null })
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
              isNotNull(mailboxes.cursor),
              or(isNull(mailboxes.leaseUntil), lt(mailboxes.leaseUntil, now)),
            ),
          )
          .returning(),
      ).pipe(Effect.map(([row]) => (row ? { ...toMailbox(row), refreshTokenEnc: row.refreshTokenEnc } : null))),

    recordSyncProgress: (mailboxId, p) =>
      query(() =>
        db
          .update(mailboxes)
          .set({
            cursor: p.cursor,
            windowSeconds: p.windowSeconds,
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

    listMailboxesToSync: (when, limit) =>
      query(() =>
        db
          .select({ userId: mailboxes.userId })
          .from(mailboxes)
          .where(
            and(
              eq(mailboxes.status, 'active'),
              isNotNull(mailboxes.cursor),
              or(isNull(mailboxes.leaseUntil), lt(mailboxes.leaseUntil, when.now)),
              or(
                lt(mailboxes.cursor, when.behindBefore),
                isNull(mailboxes.lastSyncedAt),
                lt(mailboxes.lastSyncedAt, when.idleBefore),
              ),
            ),
          )
          .orderBy(sql`${mailboxes.lastSyncedAt} asc nulls first`)
          .limit(limit),
      ).pipe(Effect.map((rows) => rows.map((r) => r.userId))),

    // Forwarding inbox

    getInbox: (userId) =>
      query(() => db.select().from(inboxes).where(eq(inboxes.userId, userId))).pipe(
        Effect.map(([row]) => (row ? toInbox(row) : null)),
      ),

    ensureInbox: (userId, token) =>
      query(async () => {
        // Insert-or-nothing, then read: two tabs loading at once both end up
        // with the same row instead of one failing on the unique index.
        await db.insert(inboxes).values({ userId, token }).onConflictDoNothing({ target: inboxes.userId })
        return single(await db.select().from(inboxes).where(eq(inboxes.userId, userId)))
      }).pipe(Effect.map(toInbox)),

    findInboxByToken: (token) =>
      query(() => db.select().from(inboxes).where(eq(inboxes.token, token))).pipe(
        Effect.map(([row]) => (row ? toInbox(row) : null)),
      ),

    rotateInbox: (userId, token) =>
      query(async () =>
        single(
          await db
            .update(inboxes)
            .set({
              token,
              forwardingCode: null,
              forwardingUrl: null,
              forwardingRequestedBy: null,
              forwardingRequestedAt: null,
              forwardingConfirmedAt: null,
            })
            .where(eq(inboxes.userId, userId))
            .returning(),
        ),
      ).pipe(Effect.map(toInbox)),

    recordInboxDelivery: (inboxId, d) =>
      query(() =>
        db
          .update(inboxes)
          .set({
            received: sql`${inboxes.received} + 1`,
            matched: sql`${inboxes.matched} + ${d.matched ? 1 : 0}`,
            lastReceivedAt: sql`greatest(${inboxes.lastReceivedAt}, ${d.at})`,
            lastForwardedBy: d.forwardedBy ?? sql`${inboxes.lastForwardedBy}`,
          })
          .where(eq(inboxes.id, inboxId)),
      ).pipe(Effect.asVoid),

    recordForwardingRequest: (inboxId, r) =>
      query(() =>
        db
          .update(inboxes)
          .set({
            forwardingCode: r.code,
            forwardingUrl: r.url,
            forwardingRequestedBy: r.requestedBy,
            forwardingRequestedAt: r.at,
            forwardingConfirmedAt: r.confirmedAt,
          })
          .where(eq(inboxes.id, inboxId)),
      ).pipe(Effect.asVoid),

    // Applications

    listApplications: (userId) =>
      query(() =>
        db.query.applications.findMany({
          where: eq(applications.userId, userId),
          orderBy: [desc(applications.lastActivityAt)],
          with: { interviews: { columns: { id: true, outcome: true } } },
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
          .where(ownInterview(db, userId, id)),
      ).pipe(Effect.asVoid),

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
              await tx
                .update(applications)
                .set({ appliedAt, lastActivityAt: sql`greatest(${applications.lastActivityAt}, ${at})` })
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

function toMailbox(row: typeof mailboxes.$inferSelect) {
  return {
    id: row.id,
    userId: row.userId,
    provider: row.provider,
    address: row.address,
    status: row.status,
    startDate: row.startDate,
    cursor: row.cursor,
    windowSeconds: row.windowSeconds,
    scanned: row.scanned,
    matched: row.matched,
    lastSyncedAt: row.lastSyncedAt,
    lastError: row.lastError,
    createdAt: row.createdAt,
  }
}

function toUser(row: typeof users.$inferSelect): User {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    avatarUrl: row.avatarUrl,
    onboardedAt: row.onboardedAt,
    createdAt: row.createdAt,
  }
}

function toInbox(row: typeof inboxes.$inferSelect): Inbox {
  return {
    id: row.id,
    userId: row.userId,
    token: row.token,
    received: row.received,
    matched: row.matched,
    lastReceivedAt: row.lastReceivedAt,
    lastForwardedBy: row.lastForwardedBy,
    forwardingRequest: row.forwardingRequestedAt
      ? {
          code: row.forwardingCode,
          url: row.forwardingUrl,
          requestedBy: row.forwardingRequestedBy,
          at: row.forwardingRequestedAt,
          confirmedAt: row.forwardingConfirmedAt,
        }
      : null,
    createdAt: row.createdAt,
  }
}

/**
 * Layer that provides `Store` backed by any Postgres.
 *
 * `acquireRelease` ties the connection to the Layer's scope: it's opened
 * when the layer is built and closed when the program using it finishes,
 * success or failure. We build this layer once per request (see
 * ../../runtime.ts) because Workers can't keep sockets open between
 * requests. On Cloudflare the connection string points at Hyperdrive, which
 * keeps the real pool to PlanetScale warm, so per-request connects are cheap.
 */
export const PostgresStoreLayer = (connectionString: string) =>
  Layer.effect(
    Store,
    Effect.gen(function* () {
      const client = yield* Effect.acquireRelease(
        Effect.tryPromise({
          try: async () => {
            const c = new Client({ connectionString })
            await c.connect()
            return c
          },
          catch: (cause) => new DatabaseError({ cause }),
        }),
        (c) => Effect.promise(() => c.end()).pipe(Effect.ignore),
      )
      return Store.of(makePostgresStore(drizzle(client, { schema })))
    }),
  )
