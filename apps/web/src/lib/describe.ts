import type { ActivityEntry, Actor } from '@job-tracker/contracts/models'
import { INTERVIEW_KIND_LABELS, PIPELINE_GROUP_LABELS, PIPELINE_GROUP_OF } from '@job-tracker/contracts/types'
import type { ApplicationStatus } from '@job-tracker/contracts/types'

import { actorName, daysBetween, sure, when } from './format'

// Turns an activity entry into the words and tile the design shows:
//   [tile] Figma booked your technical round
//          Moved to Talking by Claude · 98% sure · from the calendar invite

/** The event tiles of the design language. */
export type Tile = 'interview' | 'closed' | 'applied' | 'offer' | 'needs'

export interface Described {
  title: string
  /** "Moved to Talking" … then `by`/`from` and the actor's name. */
  verb: string
  /** "by" for you and agents, "from" for the inbox. */
  preposition: 'by' | 'from'
  /** Extra facts after the actor, already joined by the caller. */
  details: Array<string>
  tile: Tile
}

export function describe(entry: ActivityEntry): Described {
  const c = entry.company ?? 'An application'
  const preposition = entry.actor.kind === 'inbox' ? 'from' : 'by'
  const base = (title: string, verb: string, tile: Tile, details: Array<string> = []): Described => ({
    title,
    verb,
    preposition,
    details,
    tile,
  })
  const { change } = entry
  switch (change.kind) {
    case 'created':
      return change.status === 'applied'
        ? base(`Applied to ${c}`, 'Added', 'applied', entry.role ? [entry.role] : [])
        : base(
            `${c} added`,
            `Added as ${PIPELINE_GROUP_LABELS[PIPELINE_GROUP_OF[change.status]]}`,
            tileFor(change.status),
          )
    case 'status': {
      const verb = `Moved to ${PIPELINE_GROUP_LABELS[PIPELINE_GROUP_OF[change.to]]}`
      switch (change.to) {
        case 'rejected':
          return base(`${c} closed your application`, verb, 'closed')
        case 'withdrawn':
          return base(entry.actor.kind === 'you' ? `You withdrew from ${c}` : `Withdrew from ${c}`, 'Changed', 'closed')
        case 'offer':
          return base(`${c} sent an offer`, verb, 'offer')
        case 'interviewing':
          return base(`${c} moved to Talking`, verb, 'interview')
        case 'applied':
          return base(`${c} moved back to Applied`, verb, 'applied')
      }
      break
    }
    case 'interview_added': {
      const kind = INTERVIEW_KIND_LABELS[change.interviewKind].toLowerCase()
      return change.scheduledAt
        ? base(`${c} booked your ${kind} round`, `Round ${change.round} added`, 'interview', [when(change.scheduledAt)])
        : base(`${c} ${kind} round added`, `Round ${change.round} added`, 'interview')
    }
    case 'interview_updated':
      switch (change.outcome) {
        case 'completed':
          return base(`${c} round ${change.round} done`, 'Marked done', 'offer')
        case 'cancelled':
          return base(`${c} round ${change.round} cancelled`, 'Cancelled', 'closed')
        case 'scheduled':
          return base(
            `${c} round ${change.round} rescheduled`,
            'Rescheduled',
            'interview',
            change.scheduledAt ? [when(change.scheduledAt)] : [],
          )
      }
      break
    case 'note_added':
      return base(`Prep notes added to ${c}`, 'Added', 'offer', change.title ? [change.title] : [])
    case 'contact_added':
      return base(`${change.name} added to ${c}`, 'Added', 'offer', change.role ? [change.role] : [])
    case 'follow_up':
      return change.at
        ? base(`Follow-up set for ${c}`, 'Set', 'offer', [
            [change.label, when(change.at)].filter((part) => part).join(' '),
          ])
        : base(`Follow-up cleared for ${c}`, 'Cleared', 'closed')
    case 'edited':
      return base(`${c} details updated`, 'Changed', 'offer', [change.fields.join(', ')])
    case 'merged':
      return base(`${change.company} merged into ${c}`, 'Merged', 'offer', [change.role])
    case 'deleted':
      return base(`${c} deleted`, 'Deleted', 'closed')
    case 'asked':
      return base(`Asked: ${change.text}`, 'Asked', 'needs')
    case 'answered':
      return base(`Answered: ${change.text}`, 'Answered', 'offer', [change.answer === 'yes' ? 'Yes' : 'No'])
  }
  return base(c, 'Changed', 'closed')
}

/** The tile for an application in a status. */
export const STATUS_TILE: Record<ApplicationStatus, Tile> = {
  applied: 'applied',
  interviewing: 'interview',
  offer: 'offer',
  rejected: 'closed',
  withdrawn: 'closed',
}
const tileFor = (status: ApplicationStatus) => STATUS_TILE[status]

/** The sentence under the title: "Moved to Closed by Claude · 98% sure · from Stripe Recruiting". */
export function metaLine(entry: ActivityEntry): string {
  const d = describe(entry)
  const parts = [`${d.verb} ${d.preposition} ${actorName(entry.actor)}`]
  if (entry.confidence !== null && entry.actor.kind !== 'you') {
    parts.push(sure(entry.confidence))
  }
  parts.push(...d.details.filter((part) => part !== ''))
  if (entry.evidence?.from) {
    parts.push(`from ${entry.evidence.from}`)
  }
  return parts.join(' · ')
}

/** Who to show an entry under on the Activity page's filter chips. */
export type ActorFilter = 'everyone' | 'you' | 'inbox' | `agent:${string}`

export const actorKey = (actor: Actor): ActorFilter => (actor.kind === 'agent' ? `agent:${actor.name}` : actor.kind)

export const matchesActor = (filter: ActorFilter, actor: Actor) => filter === 'everyone' || actorKey(actor) === filter

/** Entries split into calendar days, newest day first, keeping their order. */
export function byDay<T extends { at: Date }>(entries: ReadonlyArray<T>, now: Date) {
  const days: Array<{ key: number; first: Date; entries: Array<T> }> = []
  for (const entry of entries) {
    const key = daysBetween(entry.at, now)
    const last = days.at(-1)
    if (last && last.key === key) {
      last.entries.push(entry)
    } else {
      days.push({ key, first: entry.at, entries: [entry] })
    }
  }
  return days
}
