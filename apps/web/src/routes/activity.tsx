import type { ActivityEntry } from '@job-tracker/contracts/models'
import { AGENT_CLIENT_LABELS } from '@job-tracker/contracts/types'
import { byDay, matchesActor } from '@job-tracker/domain/describe'
import type { ActorFilter } from '@job-tracker/domain/describe'
import { dayHeading, longDate } from '@job-tracker/domain/format'
import { Link, createFileRoute } from '@tanstack/react-router'
import { Button } from '@ui-sdk/react/button'
import { Schema } from 'effect'
import { useState } from 'react'

import { ActivityItem, useUnreadDots } from '~/components/ActivityItem'
import { Page, useNowDate } from '~/components/Shell'
import { api } from '~/lib/api'
import { errorMessage } from '~/lib/form'
import { connectedAgents, useRootData } from '~/lib/root'

export const Route = createFileRoute('/activity')({
  validateSearch: Schema.toStandardSchemaV1(Schema.Struct({ who: Schema.optional(Schema.String) })),
  loader: () => api((c) => c.activity.list({ query: { limit: 100 } })),
  component: Activity,
})

function Activity() {
  const first = Route.useLoaderData()
  const { tokens } = useRootData()
  const { who } = Route.useSearch()
  const now = useNowDate()
  const [older, setOlder] = useState<{ entries: ReadonlyArray<ActivityEntry>; nextBefore: Date | null } | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const entries = [...first.entries, ...(older?.entries ?? [])]
  const nextBefore = older ? older.nextBefore : first.nextBefore
  const isUnread = useUnreadDots(first.entries)

  // A chip for every agent that has done something or is connected, by name.
  const agentNames = [
    ...new Set([
      ...connectedAgents(tokens).map((a) => (a.client === 'other' ? a.name : AGENT_CLIENT_LABELS[a.client])),
      ...entries.flatMap((e) => (e.actor.kind === 'agent' ? [e.actor.name] : [])),
    ]),
  ]
  const chips: Array<{ value: ActorFilter; label: string }> = [
    { value: 'everyone', label: 'Everyone' },
    { value: 'inbox', label: 'Inbox' },
    ...agentNames.map((name) => ({ value: `agent:${name}` as const, label: name })),
    { value: 'you', label: 'You' },
  ]
  const filter = chips.find((chip) => chip.value === who)?.value ?? 'everyone'
  const shown = entries.filter((e) => matchesActor(filter, e.actor))
  const days = now ? byDay(shown, now) : []

  async function loadMore() {
    if (!nextBefore) {
      return
    }
    setLoading(true)
    setError(null)
    try {
      const page = await api((c) => c.activity.list({ query: { before: nextBefore, limit: 100 } }))
      setOlder({ entries: [...(older?.entries ?? []), ...page.entries], nextBefore: page.nextBefore })
    } catch (error_) {
      setError(errorMessage(error_))
    } finally {
      setLoading(false)
    }
  }

  return (
    <Page crumbs={[{ label: 'Activity' }]}>
      <div className="space-y-8">
        <header className="space-y-1">
          <h1 className="text-page-title">Activity</h1>
          <p className="text-lead text-secondary">Every change to your job search, who made it, and why.</p>
        </header>

        <nav className="cb-filters__chips" aria-label="Filter by who made the change">
          {chips.map((chip) => (
            <Link
              key={chip.value}
              to="/activity"
              search={chip.value === 'everyone' ? {} : { who: chip.value }}
              className="cb-filter"
              aria-current={chip.value === filter ? 'page' : undefined}
            >
              {chip.label}
            </Link>
          ))}
        </nav>

        {now && days.length === 0 && (
          <p className="text-meta text-secondary">
            {filter === 'everyone' ? 'Nothing has changed yet.' : 'No changes by them yet.'}
          </p>
        )}

        {now &&
          days.map((day) => (
            <section key={day.key} aria-label={dayHeading(day.first, now)}>
              <div className="cb-section cb-section--row">
                <h2>{dayHeading(day.first, now)}</h2>
                {day.key < 2 && <span className="text-meta text-secondary">{longDate(day.first)}</span>}
              </div>
              <ul className="cb-feed cb-feed--full">
                {day.entries.map((entry, i) => (
                  <ActivityItem key={entry.id} entry={entry} now={now} unread={isUnread(entry)} full index={i} />
                ))}
              </ul>
            </section>
          ))}

        {error && (
          <p role="alert" className="cb-alert">
            {error}
          </p>
        )}
        {nextBefore && (
          <Button className="cb-btn cb-btn--secondary" disabled={loading} onClick={() => void loadMore()}>
            {loading ? 'Loading…' : 'Show older changes'}
          </Button>
        )}

        <p className="cb-footnote border-divider border-t pt-5">
          Agent changes can be undone for 30 days. Undoing tells the agent next time it reads your tracker.
        </p>
      </div>
    </Page>
  )
}
