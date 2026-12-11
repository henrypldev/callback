import { ApplicationNotFound } from '@job-tracker/contracts/errors'
import type { ActivityChange, Contact, Note, Question } from '@job-tracker/contracts/models'
import { and, eq, inArray, isNull, max, sql } from 'drizzle-orm'
import type { LibSQLDatabase } from 'drizzle-orm/libsql'
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core'

import { EDITABLE_FIELDS } from '../Store'
import type {
  ApplicationPatch,
  By,
  FollowUp,
  NewApplication,
  NewContact,
  NewInterview,
  NewNote,
  NewQuestion,
  StatusChange,
} from '../Store'
import { actorColumn, changeColumn, evidenceColumn, proposalColumn } from './json'
import { activity, applications, contacts, interviews, notes, questions } from './schema'
import type { schema } from './schema'

// The writes that several store methods (and undo) share, each meant to run
// inside a caller's transaction and each logging its own activity entry, so
// a change and its entry commit or roll back together.

export type Db = LibSQLDatabase<typeof schema>
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

/** The later of a stored timestamp and `at`. SQLite's max() is NULL when either side is. */
export const later = (column: SQLiteColumn, at: Date) => sql`max(coalesce(${column}, ${at.getTime()}), ${at.getTime()})`

/** `INSERT … RETURNING` yields one row; make that explicit instead of `rows[0]!`. */
export function single<T>(rows: Array<T>): T {
  const [row] = rows
  if (row === undefined) {
    throw new Error('Expected a row to be returned')
  }
  return row
}

export const ownApplication = (userId: string, id: string) =>
  and(eq(applications.id, id), eq(applications.userId, userId))

export type ApplicationRow = typeof applications.$inferSelect

export async function readApplication(tx: Tx, userId: string, applicationId: string): Promise<ApplicationRow | null> {
  const [row] = await tx.select().from(applications).where(ownApplication(userId, applicationId))
  return row ?? null
}

async function requireApplication(tx: Tx, userId: string, applicationId: string) {
  const app = await readApplication(tx, userId, applicationId)
  if (!app) {
    throw new ApplicationNotFound({ id: applicationId })
  }
  return app
}

/** What an entry is about. Company and role are copied, so it reads after the application is gone. */
export interface Subject {
  applicationId: string | null
  company: string | null
  role: string | null
}

const subjectOf = (app: Pick<ApplicationRow, 'id' | 'company' | 'role'>): Subject => ({
  applicationId: app.id,
  company: app.company,
  role: app.role,
})

export async function logActivity(
  tx: Tx,
  userId: string,
  subject: Subject,
  change: ActivityChange,
  by: By,
  at: Date = new Date(),
) {
  await tx.insert(activity).values({
    userId,
    ...subject,
    at,
    actorKind: by.actor.kind,
    actor: actorColumn.write(by.actor),
    kind: change.kind,
    change: changeColumn.write(change),
    confidence: by.confidence ?? null,
    evidence: by.evidence ? evidenceColumn.write(by.evidence) : null,
    emailId: by.evidence?.emailId ?? null,
  })
}

/**
 * When a status entry is logged. Status changes are dated by the email that
 * caused them, so a backfill rebuilds a real timeline. But never earlier
 * than the latest one: the history must still read in the order the
 * statuses were applied, or an old email found today would sort below the
 * status it replaced.
 */
async function statusEntryAt(tx: Tx, applicationId: string, at: Date) {
  const [latest] = await tx
    .select({ at: max(activity.at) })
    .from(activity)
    .where(and(eq(activity.applicationId, applicationId), inArray(activity.kind, ['created', 'status'])))
  return latest?.at && latest.at >= at ? new Date(latest.at.getTime() + 1) : at
}

export async function changeStatusIn(tx: Tx, userId: string, change: StatusChange, by: By, at: Date = new Date()) {
  const current = await requireApplication(tx, userId, change.applicationId)
  if (current.status === change.to) {
    return null
  }
  await tx
    .update(applications)
    .set({ status: change.to, lastActivityAt: later(applications.lastActivityAt, at) })
    .where(eq(applications.id, current.id))
  await logActivity(
    tx,
    userId,
    subjectOf(current),
    { kind: 'status', from: current.status, to: change.to },
    by,
    await statusEntryAt(tx, current.id, at),
  )
  return { from: current.status }
}

export async function createApplicationIn(
  tx: Tx,
  userId: string,
  input: NewApplication & { lastActivityAt?: Date },
  by: By,
  at: Date = new Date(),
) {
  const app = single(
    await tx
      .insert(applications)
      .values({ ...input, userId })
      .returning(),
  )
  await logActivity(tx, userId, subjectOf(app), { kind: 'created', status: app.status }, by, at)
  return app
}

/** False when there's no such application of theirs. */
export async function deleteApplicationIn(tx: Tx, userId: string, id: string, by: By) {
  const app = await readApplication(tx, userId, id)
  if (!app) {
    return false
  }
  // Logged first, while the entry can still point at it; deleting sets that to null.
  await logActivity(tx, userId, subjectOf(app), { kind: 'deleted' }, by)
  await tx.delete(applications).where(eq(applications.id, id))
  return true
}

/** A field's value as the activity log keeps it. */
export const asText = (value: string | Date | null | undefined) =>
  typeof value === 'object' && value !== null ? value.toISOString() : (value ?? null)

/** Changes the fields that differ and logs them; returns which. */
export async function updateApplicationIn(tx: Tx, userId: string, id: string, patch: ApplicationPatch, by: By) {
  const app = await requireApplication(tx, userId, id)
  const fields = EDITABLE_FIELDS.filter(
    (field) => patch[field] !== undefined && asText(patch[field]) !== asText(app[field]),
  )
  if (fields.length === 0) {
    return fields
  }
  const before: Record<string, string | null> = {}
  const after: Record<string, string | null> = {}
  for (const field of fields) {
    before[field] = asText(app[field])
    after[field] = asText(patch[field])
  }
  const changed = Object.fromEntries(fields.map((field) => [field, patch[field]]))
  const updated = single(
    await tx
      .update(applications)
      .set({ ...changed, lastActivityAt: new Date() })
      .where(eq(applications.id, id))
      .returning(),
  )
  await logActivity(tx, userId, subjectOf(updated), { kind: 'edited', fields, before, after }, by)
  return fields
}

/** Puts back fields an edit changed. Dates come back from their ISO form. */
export async function restoreFields(tx: Tx, userId: string, id: string, values: Record<string, string | null>, by: By) {
  const patch: Record<string, string | Date | null> = {}
  for (const field of EDITABLE_FIELDS) {
    if (field in values) {
      const value = values[field] ?? null
      patch[field] = field === 'appliedAt' && value !== null ? new Date(value) : value
    }
  }
  return updateApplicationIn(tx, userId, id, patch, by)
}

export async function nextRound(tx: Tx, applicationId: string) {
  const [row] = await tx
    .select({ maxRound: max(interviews.round) })
    .from(interviews)
    .where(eq(interviews.applicationId, applicationId))
  return (row?.maxRound ?? 0) + 1
}

export async function addInterviewIn(tx: Tx, userId: string, input: NewInterview, by: By, at: Date = new Date()) {
  const app = await requireApplication(tx, userId, input.applicationId)
  const interview = single(
    await tx
      .insert(interviews)
      .values({ ...input, round: await nextRound(tx, app.id) })
      .returning(),
  )
  await tx
    .update(applications)
    .set({ lastActivityAt: later(applications.lastActivityAt, at) })
    .where(eq(applications.id, app.id))
  await logActivity(
    tx,
    userId,
    subjectOf(app),
    {
      kind: 'interview_added',
      interviewId: interview.id,
      round: interview.round,
      interviewKind: interview.kind,
      scheduledAt: interview.scheduledAt,
    },
    by,
    at,
  )
  return interview
}

const sameTime = (a: Date | null, b: Date | null) => (a?.getTime() ?? null) === (b?.getTime() ?? null)

export async function setFollowUpIn(tx: Tx, userId: string, applicationId: string, followUp: FollowUp, by: By) {
  const app = await requireApplication(tx, userId, applicationId)
  const label = followUp.at ? followUp.label : null
  if (sameTime(app.followUpAt, followUp.at) && app.followUpLabel === label) {
    return
  }
  await tx
    .update(applications)
    .set({ followUpAt: followUp.at, followUpLabel: label })
    .where(eq(applications.id, app.id))
  await logActivity(
    tx,
    userId,
    subjectOf(app),
    { kind: 'follow_up', at: followUp.at, label, beforeAt: app.followUpAt, beforeLabel: app.followUpLabel },
    by,
  )
}

/** Is the follow-up still what `at` and `label` say? */
export const followUpIs = (app: ApplicationRow, at: Date | null, label: string | null) =>
  sameTime(app.followUpAt, at) && app.followUpLabel === label

export async function addNoteIn(tx: Tx, userId: string, applicationId: string, note: NewNote, by: By) {
  const app = await requireApplication(tx, userId, applicationId)
  const row = single(
    await tx
      .insert(notes)
      .values({ applicationId, title: note.title, body: note.body, author: actorColumn.write(by.actor) })
      .returning(),
  )
  await logActivity(tx, userId, subjectOf(app), { kind: 'note_added', noteId: row.id, title: row.title }, by)
  return toNote(row)
}

export async function addContactIn(tx: Tx, userId: string, applicationId: string, contact: NewContact, by: By) {
  const app = await requireApplication(tx, userId, applicationId)
  const row = single(
    await tx
      .insert(contacts)
      .values({ applicationId, ...contact })
      .returning(),
  )
  await logActivity(
    tx,
    userId,
    subjectOf(app),
    { kind: 'contact_added', contactId: row.id, name: row.name, role: row.role },
    by,
  )
  return row satisfies Contact
}

/** Inserts the question and logs it as asked, unless the same one is already open (then null). */
export async function askQuestionIn(tx: Tx, userId: string, q: NewQuestion, at: Date = new Date()) {
  const app = q.applicationId ? await requireApplication(tx, userId, q.applicationId) : null
  const subject: Subject = app ? subjectOf(app) : { applicationId: null, company: q.company, role: q.role }
  const proposal = proposalColumn.write(q.proposal)
  const [open] = await tx
    .select({ id: questions.id })
    .from(questions)
    .where(
      and(
        eq(questions.userId, userId),
        isNull(questions.answer),
        eq(questions.proposal, proposal),
        app
          ? eq(questions.applicationId, app.id)
          : and(isNull(questions.applicationId), eq(questions.company, q.company ?? '')),
      ),
    )
    .limit(1)
  if (open) {
    return null
  }
  const row = single(
    await tx
      .insert(questions)
      .values({
        userId,
        ...subject,
        askedByKind: q.askedBy.kind,
        askedBy: actorColumn.write(q.askedBy),
        text: q.text,
        yesLabel: q.yesLabel,
        noLabel: q.noLabel,
        proposal,
        confidence: q.confidence,
        evidence: q.evidence ? evidenceColumn.write(q.evidence) : null,
        emailId: q.evidence?.emailId ?? null,
        alsoInChat: q.alsoInChat,
        createdAt: at,
      })
      .returning(),
  )
  await logActivity(
    tx,
    userId,
    subject,
    { kind: 'asked', questionId: row.id, text: row.text },
    { actor: q.askedBy, confidence: q.confidence, evidence: q.evidence },
    at,
  )
  return toQuestion(row)
}

export function toNote(row: typeof notes.$inferSelect): Note {
  return {
    id: row.id,
    applicationId: row.applicationId,
    title: row.title,
    body: row.body,
    author: actorColumn.read(row.author),
    createdAt: row.createdAt,
  }
}

/** Evidence as stored, with its email id from the column, which goes null when the email is deleted. */
export const readEvidence = (json: string | null, emailId: string | null) =>
  json === null ? null : { ...evidenceColumn.read(json), emailId }

export function toQuestion(row: typeof questions.$inferSelect): Question {
  return {
    id: row.id,
    applicationId: row.applicationId,
    company: row.company,
    role: row.role,
    askedBy: actorColumn.read(row.askedBy),
    text: row.text,
    yesLabel: row.yesLabel,
    noLabel: row.noLabel,
    proposal: proposalColumn.read(row.proposal),
    confidence: row.confidence,
    evidence: readEvidence(row.evidence, row.emailId),
    alsoInChat: row.alsoInChat,
    createdAt: row.createdAt,
    answer: row.answer,
    answeredAt: row.answeredAt,
    answeredBy: row.answeredBy === null ? null : actorColumn.read(row.answeredBy),
  }
}
