import type { ActivityEntry, Actor } from '@job-tracker/contracts/models'
import type { ApplicationStatus } from '@job-tracker/contracts/types'

/** One status an application took: a "created" entry (fromStatus null) or a "status" entry. */
export interface StatusEvent {
  id: string
  fromStatus: ApplicationStatus | null
  toStatus: ApplicationStatus
  actor: Actor
  at: Date
  undone: boolean
}

/** The status changes in an activity list, in the same order. */
export function statusHistory(entries: ReadonlyArray<ActivityEntry>): Array<StatusEvent> {
  return entries.flatMap((entry): Array<StatusEvent> => {
    const { change } = entry
    const base = { id: entry.id, actor: entry.actor, at: entry.at, undone: entry.undoneAt !== null }
    switch (change.kind) {
      case 'status':
        return [{ ...base, fromStatus: change.from, toStatus: change.to }]
      case 'created':
        return [{ ...base, fromStatus: null, toStatus: change.status }]
      default:
        return []
    }
  })
}
