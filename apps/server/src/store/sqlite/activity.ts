import { ActivityNotFound, CannotUndo } from '@job-tracker/contracts/errors'
import type { ActivityChange, ActivityEntry, Actor } from '@job-tracker/contracts/models'
import { UNDO_WINDOW_MS } from '@job-tracker/contracts/types'
import type { ActivityKind } from '@job-tracker/contracts/types'
import { and, eq } from 'drizzle-orm'

import { EDITABLE_FIELDS } from '../Store'
import type { By } from '../Store'
import { actorColumn, changeColumn } from './json'
import { activity, contacts, interviews, notes } from './schema'
import {
  asText,
  changeStatusIn,
  deleteApplicationIn,
  followUpIs,
  readApplication,
  readEvidence,
  restoreFields,
  setFollowUpIn,
} from './writes'
import type { ApplicationRow, Tx } from './writes'

// Undo, as a table: one entry per kind of change that can be reversed.
// Each says who may have its changes undone and how to reverse one; a kind
// that isn't here can't be undone. Reversing returns a reason when what the
// change touched has moved on since (the status changed again, the round
// is gone), so undo never overwrites something newer.

type ChangeOf<K extends ActivityKind> = Extract<ActivityChange, { kind: K }>

interface UndoContext {
  tx: Tx
  userId: string
  app: ApplicationRow
  by: By
}

interface Reversal<K extends ActivityKind> {
  /** Whose changes of this kind can be undone. Default: the inbox's and agents'. */
  by?: (actor: Actor) => boolean
  /** Reverses the change. Returns why it can't, or null when done. */
  reverse: (ctx: UndoContext, change: ChangeOf<K>) => Promise<string | null>
}

const MOVED_ON = 'It has changed again since.'

const deleteRow =
  (table: typeof interviews | typeof notes | typeof contacts, gone: string) =>
  async ({ tx, app }: UndoContext, id: string) => {
    const deleted = await tx
      .delete(table)
      .where(and(eq(table.id, id), eq(table.applicationId, app.id)))
      .returning({ id: table.id })
    return deleted.length ? null : gone
  }

/** At most one reversal per kind, typed by that kind's change. */
type UndoTable = { [K in ActivityKind]?: Reversal<K> }

const UNDO: UndoTable = {
  status: {
    reverse: async ({ tx, userId, app, by }, change) => {
      if (app.status !== change.to) {
        return MOVED_ON
      }
      await changeStatusIn(tx, userId, { applicationId: app.id, to: change.from }, by)
      return null
    },
  },
  // An inbox-made application isn't undone here: the next rescan would find
  // the same email and add it back. Delete it instead.
  created: {
    by: (actor) => actor.kind === 'agent',
    reverse: async ({ tx, userId, app, by }) => {
      await deleteApplicationIn(tx, userId, app.id, by)
      return null
    },
  },
  edited: {
    reverse: async ({ tx, userId, app, by }, change) => {
      const current = (field: string) => {
        const known = EDITABLE_FIELDS.find((f) => f === field)
        return known ? asText(app[known]) : undefined
      }
      if (Object.entries(change.after).some(([field, value]) => current(field) !== value)) {
        return MOVED_ON
      }
      await restoreFields(tx, userId, app.id, change.before, by)
      return null
    },
  },
  interview_added: {
    reverse: (ctx, change) => deleteRow(interviews, 'That round was already removed.')(ctx, change.interviewId),
  },
  note_added: { reverse: (ctx, change) => deleteRow(notes, 'That note was already removed.')(ctx, change.noteId) },
  contact_added: {
    reverse: (ctx, change) => deleteRow(contacts, 'That contact was already removed.')(ctx, change.contactId),
  },
  follow_up: {
    reverse: async ({ tx, userId, app, by }, change) => {
      if (!followUpIs(app, change.at, change.label)) {
        return MOVED_ON
      }
      await setFollowUpIn(tx, userId, app.id, { at: change.beforeAt, label: change.beforeLabel }, by)
      return null
    },
  },
}

type ActivityRow = typeof activity.$inferSelect

const byInboxOrAgent = (actor: Actor) => actor.kind !== 'you'

/** Why this entry can't be undone now, or null if it can (the application must still exist, checked separately). */
function refusal(row: ActivityRow, actor: Actor, change: ActivityChange, now: Date): string | null {
  const reversal = UNDO[change.kind]
  if (!reversal || !(reversal.by ?? byInboxOrAgent)(actor)) {
    return actor.kind === 'you'
      ? 'You made this change; change it back instead.'
      : 'This kind of change can’t be undone.'
  }
  if (row.undoneAt) {
    return 'Already undone.'
  }
  if (now.getTime() - row.at.getTime() > UNDO_WINDOW_MS) {
    return 'Too old to undo.'
  }
  if (!row.applicationId) {
    return 'That application is gone.'
  }
  return null
}

export function toEntry(row: ActivityRow, seenAt: Date | null, now: Date): ActivityEntry {
  const actor = actorColumn.read(row.actor)
  const change = changeColumn.read(row.change)
  return {
    id: row.id,
    applicationId: row.applicationId,
    company: row.company,
    role: row.role,
    at: row.at,
    actor,
    change,
    confidence: row.confidence,
    evidence: readEvidence(row.evidence, row.emailId),
    undoneAt: row.undoneAt,
    undoable: refusal(row, actor, change, now) === null,
    unread: actor.kind !== 'you' && (seenAt === null || row.at > seenAt),
  }
}

/** Reverses one entry, or throws why not. Runs in the caller's transaction. */
export async function undoActivityIn(tx: Tx, userId: string, id: string, by: By, now: Date) {
  const [row] = await tx
    .select()
    .from(activity)
    .where(and(eq(activity.id, id), eq(activity.userId, userId)))
  if (!row) {
    throw new ActivityNotFound({ id })
  }
  const actor = actorColumn.read(row.actor)
  const change = changeColumn.read(row.change)
  const why = refusal(row, actor, change, now)
  const app = row.applicationId ? await readApplication(tx, userId, row.applicationId) : null
  if (why || !app) {
    throw new CannotUndo({ reason: why ?? 'That application is gone.' })
  }
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `refusal` found UNDO[change.kind], and its reversal takes exactly this kind's change.
  const reversal = UNDO[change.kind] as Reversal<typeof change.kind>
  const failed = await reversal.reverse({ tx, userId, app, by }, change)
  if (failed) {
    throw new CannotUndo({ reason: failed })
  }
  await tx.update(activity).set({ undoneAt: now }).where(eq(activity.id, id))
}
