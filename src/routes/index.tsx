import { Link, createFileRoute } from '@tanstack/react-router'
import { Schema } from 'effect'

import { CompanyTile, StatusPill, daysAgo } from '~/components/status'
import { APPLICATION_STATUSES, STATUS_LABELS } from '~/domain/types'
import type { ApplicationStatus } from '~/domain/types'
import { listApplications } from '~/server/applications'

export const Route = createFileRoute('/')({
  validateSearch: Schema.toStandardSchemaV1(
    Schema.Struct({ status: Schema.optional(Schema.Literals(APPLICATION_STATUSES)) }),
  ),
  // Loaders run on the server for the first request and in the browser on
  // client-side navigation; calling a server fn works from both.
  loader: () => listApplications(),
  component: Home,
})

function Home() {
  const apps = Route.useLoaderData()
  const { status } = Route.useSearch()
  const counts = Object.fromEntries(APPLICATION_STATUSES.map((s) => [s, apps.filter((a) => a.status === s).length]))
  const active = apps.filter((a) => a.status === 'applied' || a.status === 'interviewing').length
  const visible = status ? apps.filter((a) => a.status === status) : apps

  return (
    <div className="space-y-6">
      <section>
        <h1 className="font-serif text-4xl leading-tight tracking-tight">
          {apps.length === 0 ? 'Your search starts here.' : 'Keep it going.'}
        </h1>
        <p className="text-ink-soft mt-1">
          {apps.length === 0
            ? 'Add the jobs you’ve applied to. Email sync comes next.'
            : `${apps.length} applications · ${active} in progress · ${counts.offer ?? 0} ${counts.offer === 1 ? 'offer' : 'offers'}`}
        </p>
        {apps.length > 0 && <Progress counts={counts} total={apps.length} />}
      </section>

      {apps.length > 0 && (
        <nav className="flex flex-wrap gap-2">
          <FilterChip label="All" count={apps.length} active={!status} />
          {APPLICATION_STATUSES.map((s) => (
            <FilterChip key={s} status={s} label={STATUS_LABELS[s]} count={counts[s] ?? 0} active={status === s} />
          ))}
        </nav>
      )}

      <ul className="space-y-2.5">
        {visible.map((a) => {
          const rounds = a.interviews.filter((i) => i.outcome !== 'cancelled').length
          return (
            <li key={a.id}>
              <Link
                to="/applications/$id"
                params={{ id: a.id }}
                className="card hover:border-ink-soft/40 flex items-center gap-3 p-3.5 transition"
              >
                <CompanyTile company={a.company} status={a.status} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{a.company}</p>
                  <p className="text-muted truncate text-sm">
                    {a.role}
                    {rounds > 0 && ` · ${rounds} ${rounds === 1 ? 'round' : 'rounds'}`}
                  </p>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <StatusPill status={a.status} />
                  <span className="text-muted text-xs">{daysAgo(a.lastActivityAt)}</span>
                </div>
              </Link>
            </li>
          )
        })}
      </ul>

      {apps.length === 0 && (
        <div className="card p-6 text-center">
          <p className="font-serif text-xl">Nothing here yet</p>
          <p className="text-muted mt-1 text-sm">
            One application at a time. You’ll always know where each one stands.
          </p>
          <Link to="/applications/new" className="btn-primary mt-4">
            Add your first application
          </Link>
        </div>
      )}
    </div>
  )
}

function FilterChip({
  label,
  count,
  active,
  status,
}: {
  label: string
  count: number
  active: boolean
  status?: (typeof APPLICATION_STATUSES)[number]
}) {
  return (
    <Link
      to="/"
      search={status ? { status } : {}}
      className={`rounded-full border px-3 py-1 text-sm transition ${
        active ? 'border-ink bg-ink text-paper' : 'border-line bg-card text-ink-soft hover:border-ink-soft/40'
      }`}
    >
      {label} <span className={active ? 'text-paper/70' : 'text-muted'}>{count}</span>
    </Link>
  )
}

/** Segmented bar like GoP's section progress, one segment per status. */
function Progress({ counts, total }: { counts: Record<string, number>; total: number }) {
  const tones = {
    applied: 'bg-sky-ink/60',
    interviewing: 'bg-lavender-ink/70',
    offer: 'bg-sage-ink',
    rejected: 'bg-peach-ink/40',
    withdrawn: 'bg-stone-ink/30',
  } satisfies Record<ApplicationStatus, string>
  return (
    <div className="mt-4 flex h-1.5 gap-1">
      {APPLICATION_STATUSES.filter((s) => (counts[s] ?? 0) > 0).map((s) => (
        <span
          key={s}
          className={`rounded-full ${tones[s]}`}
          style={{ flexGrow: counts[s] ?? 0, flexBasis: 0 }}
          title={`${STATUS_LABELS[s]}: ${counts[s]}`}
        />
      ))}
      {total === 0 && <span className="bg-line flex-1 rounded-full" />}
    </div>
  )
}
