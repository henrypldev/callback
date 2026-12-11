import type { ActivityEntry, Evidence } from '@job-tracker/contracts/models'
import { describe } from '@job-tracker/domain/describe'
import { actorName, ago, clock, sure } from '@job-tracker/domain/format'
import { Link } from '@tanstack/react-router'
import { Button } from '@ui-sdk/react/button'
import { useEffect, useState } from 'react'

import { api } from '~/lib/api'
import { errorMessage } from '~/lib/form'

import { EventTile } from './EventTile'
import { UndoIcon } from './ui/icons'

/** The email phrase that mattered, highlighted in its sentence. */
export function Quote({ evidence }: { evidence: Evidence }) {
  return (
    <blockquote className="cb-quote">
      {evidence.from && <span className="cb-quote__from">{evidence.from}</span>}
      <span>
        “{evidence.before}
        <mark className="cb-hit">{evidence.hit}</mark>
        {evidence.after}”
      </span>
    </blockquote>
  )
}

/** "Moved to Closed by **Claude** · 98% sure · from Stripe Recruiting", with the actor's name in bold. */
function Meta({ entry }: { entry: ActivityEntry }) {
  const d = describe(entry)
  const extras = [
    entry.confidence !== null && entry.actor.kind !== 'you' ? sure(entry.confidence) : null,
    ...d.details,
  ].filter((part): part is string => Boolean(part))
  return (
    <p className="cb-row__meta">
      {d.verb} {d.preposition} <b className="cb-who">{actorName(entry.actor)}</b>
      {entry.actor.kind === 'you' && entry.actor.via ? ` on ${entry.actor.via}` : ''}
      {extras.map((part) => ` · ${part}`)}
      {entry.undoneAt && ' · undone'}
    </p>
  )
}

/**
 * One change in the log. `full` (the Activity page, the detail's Activity
 * tab) shows the evidence and Undo; Home's Today shows the line only.
 */
export function ActivityItem({
  entry,
  now,
  unread,
  full,
  index = 0,
  linkToApplication = true,
}: {
  entry: ActivityEntry
  now: Date | null
  unread: boolean
  full: boolean
  index?: number
  linkToApplication?: boolean
}) {
  const d = describe(entry)
  const title =
    linkToApplication && entry.applicationId ? (
      <Link to="/applications/$id" params={{ id: entry.applicationId }} className="cb-row__title cb-row__link">
        {d.title}
      </Link>
    ) : (
      <p className="cb-row__title">{d.title}</p>
    )
  return (
    <li className="cb-event" data-undone={entry.undoneAt ? '' : undefined} style={{ '--i': index }}>
      <EventTile tile={d.tile} entry={entry} />
      <div className="cb-row__main">
        {title}
        {full ? (
          <Meta entry={entry} />
        ) : (
          <p className="cb-row__meta">
            {[d.details[0], actorName(entry.actor), now ? ago(entry.at, now) : null].filter(Boolean).join(' · ')}
          </p>
        )}
        {full && entry.evidence && <Quote evidence={entry.evidence} />}
      </div>
      <div className="cb-event__side">
        {full && entry.undoable && <UndoButton entry={entry} />}
        {full && <time className="cb-row__time">{now ? clock(entry.at) : ''}</time>}
        <span
          className="cb-unread"
          data-on={unread ? '' : undefined}
          role={unread ? 'img' : undefined}
          aria-label={unread ? 'Unread' : undefined}
        />
      </div>
    </li>
  )
}

/** Puts a change back. The server refuses with a reason (too old, already changed since) that's shown in place. */
function UndoButton({ entry }: { entry: ActivityEntry }) {
  const [state, setState] = useState<{ kind: 'idle' } | { kind: 'busy' } | { kind: 'refused'; reason: string }>({
    kind: 'idle',
  })
  if (state.kind === 'refused') {
    return (
      <span className="cb-event__refused" role="alert">
        {state.reason}
      </span>
    )
  }
  return (
    <Button
      className="cb-btn cb-btn--secondary cb-btn--sm"
      aria-label={`Undo: ${describe(entry).title}`}
      disabled={state.kind === 'busy'}
      onClick={async () => {
        setState({ kind: 'busy' })
        try {
          await api((c) => c.activity.undo({ params: { id: entry.id } }))
          // The event stream refetches the page; the entry comes back marked undone.
        } catch (error) {
          setState({ kind: 'refused', reason: errorMessage(error) })
        }
      }}
    >
      <UndoIcon />
      Undo
    </Button>
  )
}

/**
 * The entries that were unread when the page opened keep their dot while you
 * look; the server is told they're seen a moment after they show.
 */
export function useUnreadDots(entries: ReadonlyArray<ActivityEntry>) {
  const unread = entries.flatMap((e) => (e.unread ? [e.id] : []))
  const [seenOnOpen, setSeenOnOpen] = useState<ReadonlySet<string>>(() => new Set(unread))
  // New unread entries (the event stream brought them) join the set as they arrive.
  const fresh = unread.filter((id) => !seenOnOpen.has(id))
  if (fresh.length > 0) {
    setSeenOnOpen(new Set([...seenOnOpen, ...fresh]))
  }
  const unreadKey = unread.join()
  useEffect(() => {
    if (unreadKey === '') {
      return
    }
    const timer = setTimeout(() => void api((c) => c.activity.markSeen()).catch(() => {}), 1200)
    return () => clearTimeout(timer)
  }, [unreadKey])
  return (entry: ActivityEntry) => entry.unread || seenOnOpen.has(entry.id)
}
