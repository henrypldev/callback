import type { ApplicationSummary } from '@job-tracker/contracts/models'
import { PIPELINE_GROUPS, PIPELINE_GROUP_LABELS, STALE_AFTER_DAYS } from '@job-tracker/contracts/types'
import { changedAt, groupCounts, grouped, matchesFilter, nextStep, toCsv } from '@job-tracker/domain/applications'
import type { AppFilter } from '@job-tracker/domain/applications'
import { ago } from '@job-tracker/domain/format'
import { Link, createFileRoute } from '@tanstack/react-router'
import { Button } from '@ui-sdk/react/button'
import { Schema } from 'effect'
import { useState } from 'react'

import { ActorChip } from '~/components/Actor'
import { Page, useNowDate } from '~/components/Shell'
import { StatusPill, StatusTile } from '~/components/status'
import { ClockIcon, DownloadIcon, PlusIcon } from '~/components/ui/icons'
import { download } from '~/lib/download'
import { useRootData } from '~/lib/root'

export const Route = createFileRoute('/applications/')({
  validateSearch: Schema.toStandardSchemaV1(
    Schema.Struct({ filter: Schema.optional(Schema.Literals([...PIPELINE_GROUPS, 'stale'])) }),
  ),
  component: Applications,
})

/** A long group shows this many rows until you ask for the rest. */
const FIRST_ROWS = 8

function Applications() {
  const { apps } = useRootData()
  const { filter = 'all' } = Route.useSearch()
  const now = useNowDate()
  const counts = groupCounts(apps)
  const stale = now ? apps.filter((a) => matchesFilter('stale', a, now)).length : 0
  const visible = now ? apps.filter((a) => matchesFilter(filter, a, now)) : apps
  const groups = grouped(visible)

  return (
    <Page crumbs={[{ label: 'Applications' }]} width="table">
      <div className="space-y-8">
        <header className="cb-pagehead">
          <div className="space-y-1">
            <h1 className="text-page-title">
              Applications <span className="text-count">{apps.length}</span>
            </h1>
            <p className="text-lead text-secondary">Found in your inbox, kept current by you and your agents.</p>
          </div>
          <div className="cb-pagehead__actions">
            <Button
              className="cb-btn cb-btn--secondary"
              disabled={apps.length === 0}
              onClick={() => download('applications.csv', toCsv(apps, new Date()), 'text/csv')}
            >
              <DownloadIcon />
              Export CSV
            </Button>
            <Button render={<Link to="/applications/new" />} className="cb-btn cb-btn--primary">
              <PlusIcon />
              Add manually
            </Button>
          </div>
        </header>

        <nav className="cb-filters" aria-label="Filter applications">
          <div className="cb-filters__chips">
            <FilterChip filter="all" current={filter} label="All" count={apps.length} />
            {(['talking', 'offer', 'applied', 'closed'] as const).map((g) => (
              <FilterChip key={g} filter={g} current={filter} label={PIPELINE_GROUP_LABELS[g]} count={counts[g]} />
            ))}
          </div>
          {stale > 0 && (
            <Link
              to="/applications"
              search={filter === 'stale' ? {} : { filter: 'stale' }}
              className="cb-filters__stale"
              aria-current={filter === 'stale' ? 'page' : undefined}
            >
              <ClockIcon />
              No reply in {STALE_AFTER_DAYS}+ days <span className="cb-filters__count">{stale}</span>
            </Link>
          )}
        </nav>

        {apps.length === 0 ? (
          <p className="text-meta text-secondary">
            Nothing yet. Applications show up here as your inbox finds them, or{' '}
            <Link to="/applications/new" className="cb-link">
              add one by hand
            </Link>
            .
          </p>
        ) : groups.length === 0 ? (
          <p className="text-meta text-secondary">None here right now.</p>
        ) : filter === 'stale' ? (
          <Group
            title={`No reply in ${STALE_AFTER_DAYS}+ days`}
            apps={visible}
            now={now}
            collapsible={false}
            id="stale"
          />
        ) : (
          groups.map(({ group, apps: inGroup }) => (
            <Group
              key={group}
              id={group}
              title={PIPELINE_GROUP_LABELS[group]}
              apps={inGroup}
              now={now}
              collapsible={filter === 'all'}
              startClosed={filter === 'all' && group === 'closed'}
            />
          ))
        )}
      </div>
    </Page>
  )
}

function FilterChip({
  filter,
  current,
  label,
  count,
}: {
  filter: AppFilter
  current: AppFilter
  label: string
  count: number
}) {
  return (
    <Link
      to="/applications"
      search={filter === 'all' ? {} : { filter }}
      className="cb-filter"
      aria-current={filter === current ? 'page' : undefined}
    >
      {label} <span className="cb-filters__count">{count}</span>
    </Link>
  )
}

/** One group's table. Closed starts folded to a sentence; long groups show their first rows. */
function Group({
  id,
  title,
  apps,
  now,
  collapsible,
  startClosed = false,
}: {
  id: string
  title: string
  apps: ReadonlyArray<ApplicationSummary>
  now: Date | null
  collapsible: boolean
  startClosed?: boolean
}) {
  const [open, setOpen] = useState(!startClosed)
  const [all, setAll] = useState(!collapsible)
  const rows = all ? apps : apps.slice(0, FIRST_ROWS)
  const headingId = `group-${id}`
  const names = apps
    .slice(0, 3)
    .map((a) => (apps.filter((b) => b.company === a.company).length > 1 ? `${a.company} (${a.role})` : a.company))

  return (
    <section aria-labelledby={headingId}>
      <div className="cb-section cb-section--row">
        <h2 id={headingId}>
          {title} <span className="cb-section__count">{apps.length}</span>
        </h2>
        {collapsible && !open && (
          <Button
            className="cb-textbtn"
            aria-label={`Show ${title.toLowerCase()} applications`}
            onClick={() => setOpen(true)}
          >
            Show
          </Button>
        )}
        {collapsible && open && startClosed && (
          <Button
            className="cb-textbtn"
            aria-label={`Hide ${title.toLowerCase()} applications`}
            onClick={() => setOpen(false)}
          >
            Hide
          </Button>
        )}
        {collapsible && open && !startClosed && apps.length > FIRST_ROWS && !all && (
          <Button className="cb-textbtn" onClick={() => setAll(true)}>
            Show all {apps.length}
          </Button>
        )}
      </div>
      {open ? (
        <AppTable apps={rows} now={now} />
      ) : (
        <p className="text-meta text-secondary">
          {names.join(', ')}
          {apps.length > 3 ? ` and ${apps.length - 3} more` : ''}. Closed applications stay searchable.
        </p>
      )}
    </section>
  )
}

function AppTable({ apps, now }: { apps: ReadonlyArray<ApplicationSummary>; now: Date | null }) {
  return (
    <div className="cb-table-wrap">
      <table className="cb-table">
        <thead>
          <tr>
            <th scope="col">Application</th>
            <th scope="col">Status</th>
            <th scope="col">Next</th>
            <th scope="col">Last change</th>
            <th scope="col">By</th>
          </tr>
        </thead>
        <tbody>
          {apps.map((a, i) => {
            const next = now ? nextStep(a, now) : null
            return (
              <tr key={a.id} style={{ '--i': i }}>
                <td className="cb-table__app">
                  {a.question ? (
                    <span className="cb-tile cb-tile--md cb-tile--needs" aria-hidden="true">
                      ?
                    </span>
                  ) : (
                    <StatusTile status={a.status} size="md" />
                  )}
                  <span className="min-w-0">
                    <Link to="/applications/$id" params={{ id: a.id }} className="cb-table__link">
                      {a.company}
                    </Link>
                    <span className="cb-table__role">
                      {a.role}
                      {next && <span className="cb-table__mobile-next"> · {next.text}</span>}
                    </span>
                  </span>
                </td>
                <td>
                  {a.question ? (
                    <span className="cb-pill cb-pill--needs">Needs you</span>
                  ) : (
                    <StatusPill status={a.status} />
                  )}
                </td>
                <td className={`cb-table__next cb-table__next--${next?.tone ?? 'muted'}`}>{next?.text}</td>
                <td className="text-body-2">{now ? ago(changedAt(a), now) : ''}</td>
                <td>
                  {a.lastChange ? <ActorChip actor={a.lastChange.actor} /> : <span className="text-secondary">—</span>}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
