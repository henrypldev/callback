import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

import {
  ActivityNotFound,
  ApplicationNotFound,
  CannotUndo,
  InterviewNotFound,
  QuestionNotFound,
} from '@job-tracker/contracts/errors'
import type { Actor, AgentRun, AgentToken, ApplicationSummary, Mailbox, User } from '@job-tracker/contracts/models'
import type { ApplicationStatus } from '@job-tracker/contracts/types'
import { aliasForMerge, mergedFields, mergedStatus } from '@job-tracker/domain/duplicates'
import { UNKNOWN_ROLE } from '@job-tracker/domain/emailPlan'
import { DEFAULT_PREFERENCES } from '@job-tracker/domain/policy'
import { nextStatusForEmail } from '@job-tracker/domain/status'
import { createClient } from '@libsql/client'
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lt, ne, or, sql } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/libsql'
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core'
import { Effect, Layer, Schema, Semaphore } from 'effect'

import { DatabaseError } from '../../errors'
import { Store } from '../Store'
import type { ApplyEmailResult, By, StoreShape } from '../Store'
import { toEntry, undoActivityIn } from './activity'
import { actorColumn, readPreferences, preferencesColumn } from './json'
import {
  activity,
  agentRuns,
  agentTokens,
  applications,
  companyAliases,
  contacts,
  emails,
  imapLogins,
  interviews,
  mailboxes,
  notes,
  preferences,
  questions,
  schema,
  sessions,
  users,
} from './schema'
import {
  addContactIn,
  addInterviewIn,
  addNoteIn,
  askQuestionIn,
  changeStatusIn,
  createApplicationIn,
  deleteApplicationIn,
  later,
  logActivity,
  ownApplication,
  readApplication,
  setFollowUpIn,
  single,
  toNote,
  toQuestion,
  updateApplicationIn,
} from './writes'
import type { Db, Tx } from './writes'

/**
 * A transaction that takes SQLite's write lock up front (BEGIN IMMEDIATE),
 * so it can't fail halfway with "database is locked" when another process
 * (the import script, a backup) holds the file.
 */
const transaction = <A>(db: Db, fn: (tx: Tx) => Promise<A>) => db.transaction(fn, { behavior: 'immediate' })

const ownedApplicationIds = (db: Db | Tx, userId: string) =>
  db.select({ id: applications.id }).from(applications).where(eq(applications.userId, userId))

/** Rows that have no user_id of their own belong to whoever owns their application. */
const ownChild = (db: Db | Tx, table: typeof interviews | typeof notes | typeof contacts, userId: string, id: string) =>
  and(eq(table.id, id), inArray(table.applicationId, ownedApplicationIds(db, userId)))

/** The built-in agent's token. */
const BUILTIN = 'callback' as const

const INBOX: By = { actor: { kind: 'inbox' } }

/** `column LIKE %q%`, with q's own % and _ taken literally. */
const contains = (column: SQLiteColumn, q: string): SQL =>
  sql`${column} like ${`%${q.replaceAll(/[\\%_]/g, (c) => `\\${c}`)}%`} escape '\\'`

async function seenAt(db: Db | Tx, userId: string) {
  const [row] = await db.select({ at: users.activitySeenAt }).from(users).where(eq(users.id, userId))
  return row?.at ?? null
}

type SummaryRow = Omit<ApplicationSummary, 'lastChange' | 'question'>

/** Adds each application's latest change and oldest open question. */
async function summarize(db: Db, userId: string, apps: Array<SummaryRow>): Promise<Array<ApplicationSummary>> {
  if (apps.length === 0) {
    return []
  }
  const ids = apps.map((a) => a.id)
  // Newest entry per application. Entries can share a millisecond, so ties go
  // to the later insert, the same order the activity feed uses.
  const ranked = db
    .select({
      applicationId: activity.applicationId,
      at: activity.at,
      actor: activity.actor,
      rank: sql<number>`row_number() over (partition by ${activity.applicationId} order by ${activity.at} desc, ${activity}.rowid desc)`.as(
        'rank',
      ),
    })
    .from(activity)
    .where(and(eq(activity.userId, userId), inArray(activity.applicationId, ids)))
    .as('ranked')
  const latest = await db.select().from(ranked).where(eq(ranked.rank, 1))
  const open = await db
    .select({ id: questions.id, text: questions.text, applicationId: questions.applicationId })
    .from(questions)
    .where(and(eq(questions.userId, userId), isNull(questions.answer), inArray(questions.applicationId, ids)))
    .orderBy(desc(questions.createdAt))
  const lastChange = new Map(
    latest.flatMap((row) =>
      row.applicationId && row.at ? [[row.applicationId, { at: row.at, actor: actorColumn.read(row.actor) }]] : [],
    ),
  )
  // Newest first, so the oldest one wins the map.
  const question = new Map(open.map((q) => [q.applicationId, { id: q.id, text: q.text }]))
  return apps.map((app) => ({
    ...app,
    lastChange: lastChange.get(app.id) ?? null,
    question: question.get(app.id) ?? null,
  }))
}

const summaryInterviews = {
  interviews: { columns: { id: true, round: true, kind: true, outcome: true, scheduledAt: true } },
} as const

/** Contract errors a transaction may throw on purpose (throwing is how you abort one); they stay typed. */
const is = {
  application: Schema.is(ApplicationNotFound),
  interview: Schema.is(InterviewNotFound),
  questionOrApplication: (u: unknown): u is QuestionNotFound | ApplicationNotFound =>
    Schema.is(QuestionNotFound)(u) || Schema.is(ApplicationNotFound)(u),
  undo: (u: unknown): u is ActivityNotFound | CannotUndo => Schema.is(ActivityNotFound)(u) || Schema.is(CannotUndo)(u),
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

  /**
   * Bridges a Drizzle promise into Effect. The errors `expected` recognises
   * stay typed; anything else thrown becomes a DatabaseError.
   */
  const query = <A, E = never>(run: () => Promise<A>, expected?: (u: unknown) => u is E) =>
    locked(
      Effect.tryPromise({
        try: run,
        catch: (cause): E | DatabaseError => (expected?.(cause) ? cause : new DatabaseError({ cause })),
      }),
    )

  const inTransaction = <A, E = never>(run: (tx: Tx) => Promise<A>, expected?: (u: unknown) => u is E) =>
    query(() => transaction(db, run), expected)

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
      ).pipe(Effect.map(([row]) => (row ? { user: toUser(row.user), expiresAt: row.expiresAt } : null))),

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
        db
          .select()
          .from(agentTokens)
          .where(and(eq(agentTokens.userId, userId), ne(agentTokens.client, BUILTIN)))
          .orderBy(desc(agentTokens.createdAt)),
      ).pipe(Effect.map((rows) => rows.map(toAgentToken))),

    useAgentToken: (tokenHash, now) =>
      query(async () => {
        const [row] = await db
          .update(agentTokens)
          .set({ lastUsedAt: now })
          .where(eq(agentTokens.tokenHash, tokenHash))
          .returning({
            id: agentTokens.id,
            userId: agentTokens.userId,
            name: agentTokens.name,
            access: agentTokens.access,
            client: agentTokens.client,
          })
        if (!row) {
          return null
        }
        const [user] = await db.select().from(users).where(eq(users.id, row.userId))
        const { userId: _, ...token } = row
        return user ? { user: toUser(user), token } : null
      }),

    deleteAgentToken: (userId, id) =>
      query(() =>
        db
          .delete(agentTokens)
          .where(and(eq(agentTokens.id, id), eq(agentTokens.userId, userId), ne(agentTokens.client, BUILTIN))),
      ).pipe(Effect.asVoid),

    setBuiltinAgentToken: (userId, { tokenHash, hint }) =>
      inTransaction(async (tx) => {
        const own = and(eq(agentTokens.userId, userId), eq(agentTokens.client, BUILTIN))
        const [existing] = await tx
          .update(agentTokens)
          .set({ tokenHash, hint })
          .where(own)
          .returning({ id: agentTokens.id })
        if (!existing) {
          await tx
            .insert(agentTokens)
            .values({ userId, name: 'Callback', hint, tokenHash, access: 'agent', client: BUILTIN })
        }
      }),

    markOnboarded: (userId, at) =>
      query(() =>
        db
          .update(users)
          .set({ onboardedAt: sql`coalesce(${users.onboardedAt}, ${at})` })
          .where(eq(users.id, userId)),
      ).pipe(Effect.asVoid),

    getPreferences: (userId) =>
      query(() => db.select({ value: preferences.value }).from(preferences).where(eq(preferences.userId, userId))).pipe(
        Effect.map(([row]) => (row ? readPreferences(row.value) : DEFAULT_PREFERENCES)),
      ),

    setPreferences: (userId, value) =>
      query(() =>
        db
          .insert(preferences)
          .values({ userId, value: preferencesColumn.write(value) })
          .onConflictDoUpdate({ target: preferences.userId, set: { value: preferencesColumn.write(value) } }),
      ).pipe(Effect.as(value)),

    deleteEverything: (userId) =>
      inTransaction(async (tx) => {
        // Rounds, notes and contacts go with their applications (on delete cascade).
        for (const table of [questions, activity, agentRuns, applications, emails, companyAliases, preferences]) {
          await tx.delete(table).where(eq(table.userId, userId))
        }
        // The built-in agent's token is the server's, not part of your job search.
        await tx.delete(agentTokens).where(and(eq(agentTokens.userId, userId), ne(agentTokens.client, BUILTIN)))
        await tx
          .update(mailboxes)
          .set({
            startDate: null,
            uidValidity: null,
            lastUid: null,
            cursor: null,
            remaining: 0,
            scanned: 0,
            matched: 0,
            lastSyncedAt: null,
            lastError: null,
          })
          .where(eq(mailboxes.userId, userId))
        await tx.update(users).set({ onboardedAt: null, activitySeenAt: null }).where(eq(users.id, userId))
      }),

    search: (userId, raw) =>
      query(async () => {
        const q = raw.trim()
        if (q === '') {
          return { applications: [], emails: [] }
        }
        const apps = await db.query.applications.findMany({
          where: and(
            eq(applications.userId, userId),
            or(contains(applications.company, q), contains(applications.role, q), contains(applications.location, q)),
          ),
          orderBy: [desc(applications.lastActivityAt)],
          limit: 20,
          with: summaryInterviews,
        })
        const found = await db
          .select({ email: emails, company: applications.company })
          .from(emails)
          .leftJoin(applications, eq(applications.id, emails.applicationId))
          .where(
            and(
              eq(emails.userId, userId),
              or(
                contains(emails.fromAddress, q),
                contains(emails.fromName, q),
                contains(emails.subject, q),
                contains(emails.snippet, q),
              ),
            ),
          )
          .orderBy(desc(emails.receivedAt))
          .limit(20)
        return {
          applications: await summarize(db, userId, apps),
          emails: found.map(({ email: { userId: _, ...email }, company }) => ({ ...email, company })),
        }
      }),

    // Mailboxes

    getImapLogin: (userId) =>
      query(() =>
        db
          .select({ host: imapLogins.host, username: imapLogins.username, password: imapLogins.password })
          .from(imapLogins)
          .where(eq(imapLogins.userId, userId)),
      ).pipe(Effect.map(([row]) => row ?? null)),

    saveImapLogin: (userId, login) =>
      query(() =>
        db
          .insert(imapLogins)
          .values({ userId, ...login })
          .onConflictDoUpdate({ target: imapLogins.userId, set: { ...login, updatedAt: new Date() } }),
      ).pipe(Effect.asVoid),

    getMailbox: (userId) =>
      query(() => db.select().from(mailboxes).where(eq(mailboxes.userId, userId))).pipe(
        Effect.map(([row]) => (row ? toMailbox(row) : null)),
      ),

    connectMailbox: (c) =>
      inTransaction(async (tx) => {
        const [existing] = await tx.select().from(mailboxes).where(eq(mailboxes.userId, c.userId))
        const status = existing?.status === 'paused' ? 'paused' : 'active'
        if (existing && existing.address === c.address && existing.provider === c.provider) {
          return single(
            await tx
              .update(mailboxes)
              .set({ status, lastError: null })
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
            .values({ ...c, status, startDate: existing?.startDate ?? null })
            .returning(),
        )
      }).pipe(Effect.map(toMailbox)),

    setMailboxPaused: (userId, paused) =>
      query(() =>
        db
          .update(mailboxes)
          .set(paused ? { status: 'paused' } : { status: 'active', lastError: null })
          .where(eq(mailboxes.userId, userId)),
      ).pipe(Effect.asVoid),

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
      inTransaction(async (tx) => {
        const [mailbox] = await tx.select().from(mailboxes).where(eq(mailboxes.userId, userId))
        if (!mailbox?.startDate) {
          return 'no_mailbox' as const
        }
        if (mailbox.leaseUntil && mailbox.leaseUntil > now) {
          return 'busy' as const
        }
        // What the inbox said and asked goes; the rescan will say it again.
        await tx.delete(questions).where(and(eq(questions.userId, userId), eq(questions.askedByKind, 'inbox')))
        await tx.delete(activity).where(and(eq(activity.userId, userId), eq(activity.actorKind, 'inbox')))
        await tx.delete(emails).where(eq(emails.userId, userId))
        // Their rounds, notes and contacts go with them (on delete cascade).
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

    // Applications

    listApplications: (userId) =>
      query(async () =>
        summarize(
          db,
          userId,
          await db.query.applications.findMany({
            where: eq(applications.userId, userId),
            orderBy: [desc(applications.lastActivityAt)],
            with: summaryInterviews,
          }),
        ),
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
      query(async () => {
        const app = await db.query.applications.findFirst({
          where: ownApplication(userId, id),
          with: {
            interviews: { orderBy: [asc(interviews.round)] },
            emails: { orderBy: [desc(emails.receivedAt)] },
            contacts: { orderBy: [asc(contacts.createdAt)] },
            prepNotes: { orderBy: [desc(notes.createdAt)] },
          },
        })
        if (!app) {
          throw new ApplicationNotFound({ id })
        }
        const now = new Date()
        const seen = await seenAt(db, userId)
        const entries = await db
          .select()
          .from(activity)
          .where(eq(activity.applicationId, id))
          .orderBy(desc(activity.at), desc(sql`rowid`))
        const open = await db
          .select()
          .from(questions)
          .where(and(eq(questions.applicationId, id), isNull(questions.answer)))
          .orderBy(asc(questions.createdAt))
        return {
          ...app,
          prepNotes: app.prepNotes.map(toNote),
          activity: entries.map((row) => toEntry(row, seen, now)),
          questions: open.map(toQuestion),
        }
      }, is.application),

    createApplication: (userId, input, by) => inTransaction((tx) => createApplicationIn(tx, userId, input, by)),

    updateApplication: (userId, id, patch, by) =>
      inTransaction((tx) => updateApplicationIn(tx, userId, id, patch, by), is.application).pipe(Effect.asVoid),

    deleteApplication: (userId, id, by) =>
      inTransaction((tx) => deleteApplicationIn(tx, userId, id, by)).pipe(Effect.asVoid),

    changeStatus: (userId, change, by) => inTransaction((tx) => changeStatusIn(tx, userId, change, by), is.application),

    setFollowUp: (userId, applicationId, followUp, by) =>
      inTransaction((tx) => setFollowUpIn(tx, userId, applicationId, followUp, by), is.application),

    mergeApplications: (userId, sourceId, targetId, by) =>
      inTransaction(async (tx) => {
        if (sourceId === targetId) {
          return
        }
        const source = await readApplication(tx, userId, sourceId)
        const target = await readApplication(tx, userId, targetId)
        if (!source) {
          throw new ApplicationNotFound({ id: sourceId })
        }
        if (!target) {
          throw new ApplicationNotFound({ id: targetId })
        }

        for (const table of [emails, interviews, notes, contacts, activity, questions]) {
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
        await logActivity(
          tx,
          userId,
          { applicationId: target.id, company: target.company, role: target.role },
          { kind: 'merged', company: source.company, role: source.role },
          by,
        )
        // Logged as a change of its own, so the history says why the status changed.
        await changeStatusIn(
          tx,
          userId,
          { applicationId: targetId, to: mergedStatus(target.status, source.status) },
          by,
        )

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
      }, is.application),

    listCompanyAliases: (userId) =>
      query(() =>
        db
          .select({ key: companyAliases.key, label: companyAliases.label, company: companyAliases.company })
          .from(companyAliases)
          .where(eq(companyAliases.userId, userId)),
      ),

    addInterview: (userId, input, by) => inTransaction((tx) => addInterviewIn(tx, userId, input, by), is.application),

    updateInterview: (userId, id, patch, by) =>
      inTransaction(async (tx) => {
        const [current] = await tx
          .select({ interview: interviews, company: applications.company, role: applications.role })
          .from(interviews)
          .innerJoin(applications, eq(applications.id, interviews.applicationId))
          .where(and(eq(interviews.id, id), eq(applications.userId, userId)))
        if (!current) {
          throw new InterviewNotFound({ id })
        }
        const updated = single(await tx.update(interviews).set(patch).where(eq(interviews.id, id)).returning())
        const before = current.interview
        if (
          updated.outcome !== before.outcome ||
          (updated.scheduledAt?.getTime() ?? null) !== (before.scheduledAt?.getTime() ?? null)
        ) {
          await logActivity(
            tx,
            userId,
            { applicationId: updated.applicationId, company: current.company, role: current.role },
            {
              kind: 'interview_updated',
              interviewId: id,
              round: updated.round,
              outcome: updated.outcome,
              scheduledAt: updated.scheduledAt,
            },
            by,
          )
        }
      }, is.interview),

    deleteInterview: (userId, id) =>
      query(() => db.delete(interviews).where(ownChild(db, interviews, userId, id))).pipe(Effect.asVoid),

    addNote: (userId, applicationId, note, by) =>
      inTransaction((tx) => addNoteIn(tx, userId, applicationId, note, by), is.application),

    deleteNote: (userId, id) =>
      query(() => db.delete(notes).where(ownChild(db, notes, userId, id))).pipe(Effect.asVoid),

    addContact: (userId, applicationId, contact, by) =>
      inTransaction((tx) => addContactIn(tx, userId, applicationId, contact, by), is.application),

    deleteContact: (userId, id) =>
      query(() => db.delete(contacts).where(ownChild(db, contacts, userId, id))).pipe(Effect.asVoid),

    // Activity

    listActivity: (userId, { before, limit, applicationId }, now) =>
      query(async () => {
        const rows = await db
          .select()
          .from(activity)
          .where(
            and(
              eq(activity.userId, userId),
              before ? lt(activity.at, before) : undefined,
              applicationId ? eq(activity.applicationId, applicationId) : undefined,
            ),
          )
          .orderBy(desc(activity.at), desc(sql`rowid`))
          .limit(limit + 1)
        const seen = await seenAt(db, userId)
        const page = rows.slice(0, limit)
        return {
          entries: page.map((row) => toEntry(row, seen, now)),
          nextBefore: rows.length > limit ? (page.at(-1)?.at ?? null) : null,
        }
      }),

    markActivitySeen: (userId, at) =>
      query(() => db.update(users).set({ activitySeenAt: at }).where(eq(users.id, userId))).pipe(Effect.asVoid),

    undoActivity: (userId, id, by, now) => inTransaction((tx) => undoActivityIn(tx, userId, id, by, now), is.undo),

    // Questions

    askQuestion: (userId, question) => inTransaction((tx) => askQuestionIn(tx, userId, question), is.application),

    listQuestions: (userId, options) =>
      query(async () => {
        const open = await db
          .select()
          .from(questions)
          .where(and(eq(questions.userId, userId), isNull(questions.answer)))
          .orderBy(asc(questions.createdAt))
        const answered = options?.answeredSince
          ? await db
              .select()
              .from(questions)
              .where(and(eq(questions.userId, userId), gt(questions.answeredAt, options.answeredSince)))
              .orderBy(desc(questions.answeredAt))
          : []
        return [...open, ...answered].map(toQuestion)
      }),

    answerQuestion: (userId, id, answer, answeredBy) =>
      inTransaction(async (tx) => {
        const [row] = await tx
          .select()
          .from(questions)
          .where(and(eq(questions.id, id), eq(questions.userId, userId), isNull(questions.answer)))
        if (!row) {
          throw new QuestionNotFound({ id })
        }
        const question = toQuestion(row)
        // The change is yours, even when you told an agent in its chat.
        const you: Actor = answeredBy.kind === 'agent' ? { kind: 'you', via: answeredBy.name } : answeredBy
        const by: By = { actor: you, evidence: question.evidence }
        let subject = { applicationId: row.applicationId, company: row.company, role: row.role }
        const { proposal } = question
        if (answer === 'yes' && proposal.kind === 'status' && row.applicationId) {
          await changeStatusIn(tx, userId, { applicationId: row.applicationId, to: proposal.to }, by)
          if (proposal.interviewKind) {
            await addInterviewIn(
              tx,
              userId,
              {
                applicationId: row.applicationId,
                kind: proposal.interviewKind,
                outcome: 'scheduled',
                sourceEmailId: row.emailId,
              },
              by,
            )
          }
        }
        if (answer === 'yes' && proposal.kind === 'create') {
          const [email] = row.emailId
            ? await tx.select({ receivedAt: emails.receivedAt }).from(emails).where(eq(emails.id, row.emailId))
            : []
          const app = await createApplicationIn(
            tx,
            userId,
            {
              company: proposal.company,
              role: proposal.role,
              companyDomain: proposal.companyDomain,
              status: proposal.status,
              appliedAt: email?.receivedAt ?? new Date(),
              // Found in the inbox, so a rescan may rebuild it like the others.
              source: question.askedBy.kind === 'inbox' ? 'email' : 'manual',
            },
            by,
          )
          if (row.emailId) {
            await tx.update(emails).set({ applicationId: app.id }).where(eq(emails.id, row.emailId))
          }
          subject = { applicationId: app.id, company: app.company, role: app.role }
        }
        const updated = single(
          await tx
            .update(questions)
            .set({
              answer,
              answeredAt: new Date(),
              answeredBy: actorColumn.write(answeredBy),
              applicationId: subject.applicationId,
            })
            .where(eq(questions.id, id))
            .returning(),
        )
        await logActivity(
          tx,
          userId,
          subject,
          { kind: 'answered', questionId: id, text: row.text, answer },
          { actor: answeredBy },
        )
        return toQuestion(updated)
      }, is.questionOrApplication),

    // Built-in agent jobs

    queueAgentRun: (userId, input, now) =>
      inTransaction(async (tx) => {
        const same = input.subjectKey
          ? and(eq(agentRuns.userId, userId), eq(agentRuns.subjectKey, input.subjectKey))
          : and(
              eq(agentRuns.userId, userId),
              eq(agentRuns.job, input.job),
              input.applicationId === null
                ? isNull(agentRuns.applicationId)
                : eq(agentRuns.applicationId, input.applicationId),
              inArray(agentRuns.status, ['queued', 'running']),
            )
        const [existing] = await tx.select().from(agentRuns).where(same).limit(1)
        if (existing) {
          return { run: toAgentRun(existing), created: false }
        }
        const app = input.applicationId === null ? null : await readApplication(tx, userId, input.applicationId)
        if (input.applicationId !== null && !app) {
          throw new ApplicationNotFound({ id: input.applicationId })
        }
        const rows = await tx
          .insert(agentRuns)
          .values({ userId, ...input, company: app?.company ?? null, status: 'queued', createdAt: now })
          .returning()
        return { run: toAgentRun(single(rows)), created: true }
      }, is.application),

    listAgentRuns: (userId, { applicationId, status, limit }) =>
      query(() =>
        db
          .select()
          .from(agentRuns)
          .where(
            and(
              eq(agentRuns.userId, userId),
              applicationId === undefined ? undefined : eq(agentRuns.applicationId, applicationId),
              status === undefined ? undefined : eq(agentRuns.status, status),
            ),
          )
          .orderBy(desc(agentRuns.createdAt))
          .limit(limit),
      ).pipe(Effect.map((rows) => rows.map(toAgentRun))),

    claimAgentRun: (now) =>
      inTransaction(async (tx) => {
        const [next] = await tx
          .select({ id: agentRuns.id })
          .from(agentRuns)
          .where(eq(agentRuns.status, 'queued'))
          .orderBy(asc(agentRuns.createdAt))
          .limit(1)
        if (!next) {
          return null
        }
        const [row] = await tx
          .update(agentRuns)
          .set({ status: 'running', startedAt: now })
          .where(eq(agentRuns.id, next.id))
          .returning()
        return row ? { userId: row.userId, run: toAgentRun(row) } : null
      }),

    finishAgentRun: (id, outcome) =>
      query(() => db.update(agentRuns).set(outcome).where(eq(agentRuns.id, id))).pipe(Effect.asVoid),

    failInterruptedAgentRuns: (now) =>
      query(() =>
        db
          .update(agentRuns)
          .set({ status: 'failed', error: 'The server stopped while this ran.', finishedAt: now })
          .where(eq(agentRuns.status, 'running')),
      ).pipe(Effect.asVoid),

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
      inTransaction(async (tx): Promise<ApplyEmailResult> => {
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
        const by: By = {
          ...INBOX,
          confidence: email.intentConfidence,
          evidence: plan.evidence
            ? { emailId: row.id, from: email.fromName ?? email.fromAddress, ...plan.evidence }
            : null,
        }
        let applicationId: string | null = null
        let createdApplication = false
        let newStatus: ApplicationStatus | null = null

        if (plan.target.kind === 'create') {
          const { kind: _, ...target } = plan.target
          const app = await createApplicationIn(
            tx,
            userId,
            { ...target, source: 'email', appliedAt: at, lastActivityAt: at },
            by,
            at,
          )
          applicationId = app.id
          createdApplication = true
          newStatus = app.status
        } else if (plan.target.kind === 'existing') {
          const current = await readApplication(tx, userId, plan.target.applicationId)
          // Deleted since we planned (or not theirs): keep the email, unattached.
          if (current) {
            applicationId = current.id
            const next = plan.statusIntent ? nextStatusForEmail(current.status, plan.statusIntent) : null
            if (next) {
              await changeStatusIn(tx, userId, { applicationId, to: next }, by, at)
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
              await addInterviewIn(
                tx,
                userId,
                { applicationId, kind: plan.interviewKind, outcome: 'scheduled', sourceEmailId: row.id },
                by,
                at,
              )
              interviewAdded = true
            }
          }
        }

        const question = plan.question
          ? await askQuestionIn(tx, userId, {
              applicationId: plan.target.kind === 'existing' ? applicationId : null,
              company: plan.question.company,
              role: plan.question.proposal.kind === 'create' ? plan.question.proposal.role : null,
              askedBy: INBOX.actor,
              text: plan.question.text,
              yesLabel: plan.question.yesLabel,
              noLabel: plan.question.noLabel,
              proposal: plan.question.proposal,
              alsoInChat: false,
              confidence: email.intentConfidence,
              evidence: by.evidence ?? null,
            })
          : null

        return {
          kind: 'recorded',
          emailId: row.id,
          applicationId,
          createdApplication,
          newStatus,
          interviewAdded,
          questionId: question?.id ?? null,
        }
      }),
  }
}

function toAgentRun(row: typeof agentRuns.$inferSelect): AgentRun {
  return {
    id: row.id,
    job: row.job,
    applicationId: row.applicationId,
    company: row.company,
    status: row.status,
    trigger: row.trigger,
    summary: row.summary,
    error: row.error,
    costUsd: row.costUsd,
    createdAt: row.createdAt,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
  }
}

function toAgentToken(row: typeof agentTokens.$inferSelect): AgentToken {
  return {
    id: row.id,
    name: row.name,
    hint: row.hint,
    access: row.access,
    client: row.client,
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
