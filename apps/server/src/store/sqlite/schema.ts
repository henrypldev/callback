import {
  ACTIVITY_KINDS,
  ACTOR_KINDS,
  AGENT_CLIENTS,
  AGENT_JOBS,
  AGENT_RUN_STATUSES,
  APPLICATION_STATUSES,
  CHANGE_SOURCES,
  EMAIL_INTENTS,
  EMAIL_PROVIDERS,
  INTERVIEW_KINDS,
  INTERVIEW_OUTCOMES,
  MAILBOX_STATUSES,
  MAIL_PROVIDERS,
  QUESTION_ANSWERS,
  TOKEN_ACCESS,
} from '@job-tracker/contracts/types'
import { relations } from 'drizzle-orm'
import { index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'

// SQLite, one file opened by the server process (see ./index.ts).
// Conventions:
// - ids are uuid strings made by the app (crypto.randomUUID()).
// - timestamps are integer milliseconds since the epoch, surfaced to TS as
//   Date. Raw `sql` fragments must pass `date.getTime()`, not a Date.
// - enum-like columns are plain `text` typed by Drizzle and validated by
//   Schema in the app, so adding a value never needs a migration.
// - every row a person owns carries `user_id` (applications, emails) or
//   hangs off one that does (interviews, contacts, notes).
// - JSON columns (actor, change, evidence, proposal, preferences) are
//   validated against their contract Schema when read and written (see
//   ./json.ts), so a bad row fails loudly at the store, not in a client. The app is
//   single-user today (one owner row, see Store.ensureOwner), but Store
//   methods still take the user id and filter on it, so adding people back
//   later is an auth change, not a data migration.

const ts = (name: string) => integer(name, { mode: 'timestamp_ms' })
const now = () => new Date()
const id = () =>
  text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID())
const userId = () =>
  text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' })
const createdAt = () => ts('created_at').notNull().$defaultFn(now)
const updatedAt = () => ts('updated_at').notNull().$defaultFn(now).$onUpdate(now)

export const users = sqliteTable(
  'users',
  {
    id: id(),
    email: text('email').notNull(),
    name: text('name'),
    /** Set when they finish onboarding (picked a start date, or chose to add jobs by hand). */
    onboardedAt: ts('onboarded_at'),
    /** Activity by the inbox or agents after this is unread (the blue dots). */
    activitySeenAt: ts('activity_seen_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('users_email_uq').on(t.email)],
)

/**
 * Sign-in sessions. The cookie holds a random token; we store only its
 * SHA-256, so a leaked database (or backup) can't be replayed as logins.
 */
export const sessions = sqliteTable(
  'sessions',
  {
    tokenHash: text('token_hash').primaryKey(),
    userId: userId(),
    expiresAt: ts('expires_at').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
)

/**
 * Bearer tokens for AI agents connecting over MCP (/mcp). Like sessions,
 * only the SHA-256 of the token is stored. Deleting the row revokes it.
 */
export const agentTokens = sqliteTable(
  'agent_tokens',
  {
    id: id(),
    userId: userId(),
    name: text('name').notNull(),
    /** Last four characters of the token, to tell tokens apart in Settings. */
    hint: text('hint').notNull(),
    tokenHash: text('token_hash').notNull(),
    /** What the token may do. Tokens made before access levels existed were all for agents. */
    access: text('access', { enum: TOKEN_ACCESS }).notNull().default('agent'),
    /** Which app it's for; names the agent in Activity. */
    client: text('client', { enum: AGENT_CLIENTS }).notNull().default('other'),
    lastUsedAt: ts('last_used_at'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('agent_tokens_hash_uq').on(t.tokenHash), index('agent_tokens_user_idx').on(t.userId)],
)

/**
 * The IMAP mailbox (one per user) and its sync state. See server/mail/sync.ts
 * for how `uid_validity`, `last_uid` and `lease_until` drive the sync.
 */
export const mailboxes = sqliteTable(
  'mailboxes',
  {
    id: id(),
    userId: userId(),
    provider: text('provider', { enum: MAIL_PROVIDERS }).notNull(),
    /** Identifies the account, e.g. "imap.gmail.com/you@gmail.com/INBOX". Changing it restarts the sync. */
    address: text('address').notNull(),
    status: text('status', { enum: MAILBOX_STATUSES }).notNull().default('active'),
    startDate: ts('start_date'),
    /** The folder's UIDVALIDITY when `last_uid` was saved. If the server changes it, UIDs were renumbered. */
    uidValidity: text('uid_validity'),
    /** Every message with a UID up to this one has been processed. */
    lastUid: integer('last_uid'),
    /** Date of the newest message processed, for "scanned up to …". */
    cursor: ts('cursor'),
    /** Messages still to process at the last count. Drives the progress bar. */
    remaining: integer('remaining').notNull().default(0),
    /** A sync run owns the mailbox until this time. Stops two runs processing the same mail. */
    leaseUntil: ts('lease_until'),
    scanned: integer('scanned').notNull().default(0),
    matched: integer('matched').notNull().default(0),
    lastSyncedAt: ts('last_synced_at'),
    lastError: text('last_error'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('mailboxes_user_uq').on(t.userId)],
)

/**
 * The IMAP login entered in the app. It wins over IMAP_USER and
 * IMAP_PASSWORD in the environment. The password is kept as typed (minus
 * spaces) because the server must send it to log in; it never goes back to
 * a client.
 */
export const imapLogins = sqliteTable('imap_logins', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  host: text('host').notNull(),
  username: text('username').notNull(),
  password: text('password').notNull(),
  updatedAt: updatedAt(),
})

export const applications = sqliteTable(
  'applications',
  {
    id: id(),
    userId: userId(),
    company: text('company').notNull(),
    role: text('role').notNull(),
    status: text('status', { enum: APPLICATION_STATUSES }).notNull().default('applied'),
    /** "email" when sync created it. */
    source: text('source', { enum: CHANGE_SOURCES }).notNull().default('manual'),
    location: text('location'),
    jobUrl: text('job_url'),
    /** Company email domain (e.g. "stripe.com"). The main key for matching inbound email. */
    companyDomain: text('company_domain'),
    notes: text('notes'),
    salary: text('salary'),
    /** The next deadline or reminder that isn't an interview. */
    followUpAt: ts('follow_up_at'),
    followUpLabel: text('follow_up_label'),
    appliedAt: ts('applied_at').notNull(),
    /** Bumped on any status change, interview, or matched email. Drives "stale" sorting. */
    lastActivityAt: ts('last_activity_at').notNull().$defaultFn(now),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('applications_user_idx').on(t.userId, t.lastActivityAt),
    index('applications_status_idx').on(t.status),
    index('applications_domain_idx').on(t.companyDomain),
    index('applications_last_activity_idx').on(t.lastActivityAt),
  ],
)

export const interviews = sqliteTable(
  'interviews',
  {
    id: id(),
    applicationId: text('application_id')
      .notNull()
      .references(() => applications.id, { onDelete: 'cascade' }),
    /** 1-based round number. */
    round: integer('round').notNull(),
    kind: text('kind', { enum: INTERVIEW_KINDS }).notNull().default('other'),
    outcome: text('outcome', { enum: INTERVIEW_OUTCOMES }).notNull().default('scheduled'),
    scheduledAt: ts('scheduled_at'),
    notes: text('notes'),
    /** Set when the interview was created from an email (invite). */
    sourceEmailId: text('source_email_id'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('interviews_application_idx').on(t.applicationId)],
)

/**
 * Emails read from the mailbox or an .mbox import. Stored independently of applications
 * (application_id is nullable) so sync can ingest first and match later,
 * and so unmatched job emails can be shown as "is this one of yours?".
 * We keep metadata + a snippet, not full bodies.
 */
export const emails = sqliteTable(
  'emails',
  {
    id: id(),
    userId: userId(),
    applicationId: text('application_id').references(() => applications.id, {
      onDelete: 'set null',
    }),
    provider: text('provider', { enum: EMAIL_PROVIDERS }).notNull(),
    /** Provider's message id; unique per user + provider so re-syncs are idempotent. */
    providerMessageId: text('provider_message_id').notNull(),
    threadId: text('thread_id'),
    fromAddress: text('from_address').notNull(),
    fromName: text('from_name'),
    subject: text('subject').notNull(),
    snippet: text('snippet'),
    receivedAt: ts('received_at').notNull(),
    // Classifier output. Null until classified.
    intent: text('intent', { enum: EMAIL_INTENTS }),
    intentConfidence: real('intent_confidence'),
    /** Which classifier produced `intent` (e.g. "jev", "heuristic", "manual"). */
    classifiedBy: text('classified_by'),
    classifiedAt: ts('classified_at'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('emails_user_provider_message_uq').on(t.userId, t.provider, t.providerMessageId),
    index('emails_application_idx').on(t.applicationId),
    index('emails_thread_idx').on(t.userId, t.threadId),
  ],
)

/**
 * Other names for a company, learned from merges. Keyed by
 * company name, not application id, so links outlive the applications (a
 * rescan rebuilds those). See domain/companies.ts.
 */
export const companyAliases = sqliteTable(
  'company_aliases',
  {
    id: id(),
    userId: userId(),
    /** companyKey() of the other name. */
    key: text('key').notNull(),
    label: text('label').notNull(),
    /** The company name this alias resolves to. */
    company: text('company').notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('company_aliases_user_key_uq').on(t.userId, t.key)],
)

/** People at the company: recruiters, interviewers. */
export const contacts = sqliteTable(
  'contacts',
  {
    id: id(),
    applicationId: text('application_id')
      .notNull()
      .references(() => applications.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    role: text('role'),
    email: text('email'),
    createdAt: createdAt(),
  },
  (t) => [index('contacts_application_idx').on(t.applicationId)],
)

/** Prep notes and the like, each with its author (an `Actor`, JSON). */
export const notes = sqliteTable(
  'notes',
  {
    id: id(),
    applicationId: text('application_id')
      .notNull()
      .references(() => applications.id, { onDelete: 'cascade' }),
    title: text('title'),
    body: text('body').notNull(),
    author: text('author').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('notes_application_idx').on(t.applicationId)],
)

/**
 * The activity log: every change, who made it (`actor`, JSON) and why
 * (`evidence`, JSON; `email_id` is its email, kept as a column so deleting
 * the email clears it). `company` and `role` are copied in, so an entry
 * still reads after its application is deleted. `kind` and `actor_kind`
 * repeat what the JSON says, for filtering in SQL.
 */
export const activity = sqliteTable(
  'activity',
  {
    id: id(),
    userId: userId(),
    applicationId: text('application_id').references(() => applications.id, { onDelete: 'set null' }),
    company: text('company'),
    role: text('role'),
    at: ts('at').notNull(),
    actorKind: text('actor_kind', { enum: ACTOR_KINDS }).notNull(),
    actor: text('actor').notNull(),
    kind: text('kind', { enum: ACTIVITY_KINDS }).notNull(),
    change: text('change').notNull(),
    confidence: real('confidence'),
    evidence: text('evidence'),
    emailId: text('email_id').references(() => emails.id, { onDelete: 'set null' }),
    undoneAt: ts('undone_at'),
  },
  (t) => [index('activity_user_at_idx').on(t.userId, t.at), index('activity_application_idx').on(t.applicationId)],
)

/**
 * "Needs you": changes the inbox or an agent wasn't sure enough to make.
 * Open while `answer` is null. A question about an application goes with it.
 */
export const questions = sqliteTable(
  'questions',
  {
    id: id(),
    userId: userId(),
    applicationId: text('application_id').references(() => applications.id, { onDelete: 'cascade' }),
    company: text('company'),
    role: text('role'),
    askedByKind: text('asked_by_kind', { enum: ACTOR_KINDS }).notNull(),
    askedBy: text('asked_by').notNull(),
    text: text('text').notNull(),
    yesLabel: text('yes_label').notNull(),
    noLabel: text('no_label').notNull(),
    proposal: text('proposal').notNull(),
    confidence: real('confidence'),
    evidence: text('evidence'),
    emailId: text('email_id').references(() => emails.id, { onDelete: 'set null' }),
    alsoInChat: integer('also_in_chat', { mode: 'boolean' }).notNull().default(false),
    createdAt: createdAt(),
    answer: text('answer', { enum: QUESTION_ANSWERS }),
    answeredAt: ts('answered_at'),
    answeredBy: text('answered_by'),
  },
  (t) => [index('questions_user_idx').on(t.userId, t.answer), index('questions_application_idx').on(t.applicationId)],
)

/** Agent and inbox rules, as JSON (`Preferences`). No row means the defaults. */
export const preferences = sqliteTable('preferences', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  value: text('value').notNull(),
  updatedAt: updatedAt(),
})

/**
 * Jobs for the built-in agent (../../agent), oldest first. One runs at a time;
 * a row is claimed by moving it from queued to running. `subject_key` names
 * what an automatic job was for ("prep_notes:<round id>"), so the same
 * trigger never queues it twice; jobs you start have none.
 */
export const agentRuns = sqliteTable(
  'agent_runs',
  {
    id: id(),
    userId: userId(),
    job: text('job', { enum: AGENT_JOBS }).notNull(),
    applicationId: text('application_id').references(() => applications.id, { onDelete: 'set null' }),
    /** Kept so a run still says who it was about after the application is deleted. */
    company: text('company'),
    status: text('status', { enum: AGENT_RUN_STATUSES }).notNull().default('queued'),
    trigger: text('trigger', { enum: ['auto', 'manual'] }).notNull(),
    subjectKey: text('subject_key'),
    summary: text('summary'),
    error: text('error'),
    costUsd: real('cost_usd'),
    createdAt: createdAt(),
    startedAt: ts('started_at'),
    finishedAt: ts('finished_at'),
  },
  (t) => [
    index('agent_runs_status_idx').on(t.status, t.createdAt),
    index('agent_runs_user_idx').on(t.userId, t.createdAt),
    uniqueIndex('agent_runs_subject_uq').on(t.userId, t.subjectKey),
  ],
)

// Relations power `db.query.x.findMany({ with: { ... } })`. They are a
// Drizzle-side concept only; they don't change the SQL schema.
export const applicationsRelations = relations(applications, ({ many }) => ({
  interviews: many(interviews),
  emails: many(emails),
  contacts: many(contacts),
  // Not `notes`: that's the application's own notes column.
  prepNotes: many(notes),
}))
export const interviewsRelations = relations(interviews, ({ one }) => ({
  application: one(applications, { fields: [interviews.applicationId], references: [applications.id] }),
}))
export const emailsRelations = relations(emails, ({ one }) => ({
  application: one(applications, { fields: [emails.applicationId], references: [applications.id] }),
}))
export const contactsRelations = relations(contacts, ({ one }) => ({
  application: one(applications, { fields: [contacts.applicationId], references: [applications.id] }),
}))
export const notesRelations = relations(notes, ({ one }) => ({
  application: one(applications, { fields: [notes.applicationId], references: [applications.id] }),
}))

export type User = typeof users.$inferSelect
export type Mailbox = typeof mailboxes.$inferSelect
export type Application = typeof applications.$inferSelect
export type Interview = typeof interviews.$inferSelect
export type Email = typeof emails.$inferSelect

/** Everything Drizzle needs for typed queries + `with` relations. */
export const schema = {
  users,
  sessions,
  agentTokens,
  mailboxes,
  imapLogins,
  applications,
  interviews,
  emails,
  companyAliases,
  contacts,
  notes,
  activity,
  questions,
  preferences,
  agentRuns,
  applicationsRelations,
  interviewsRelations,
  emailsRelations,
  contactsRelations,
  notesRelations,
}
