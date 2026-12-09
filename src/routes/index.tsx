import { Link, createFileRoute, useNavigate, useRouteContext } from '@tanstack/react-router'
import { Button } from '@ui-sdk/react/button'
import { Schema } from 'effect'

import { StatusPicker, StatusPill, StatusTile, daysAgo } from '~/components/status'
import { InboxIcon, MailIcon, PlusIcon, SendIcon } from '~/components/ui/icons'
import { APPLICATION_STATUSES, STATUS_LABELS } from '~/domain/types'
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
  const { viewer } = useRouteContext({ from: '__root__' })
  const mailbox = viewer.mailbox
  const { status } = Route.useSearch()
  const navigate = useNavigate({ from: '/' })
  const counts = Object.fromEntries(APPLICATION_STATUSES.map((s) => [s, apps.filter((a) => a.status === s).length]))
  const active = apps.filter((a) => a.status === 'applied' || a.status === 'interviewing').length
  const visible = status ? apps.filter((a) => a.status === status) : apps

  const offers = counts.offer ?? 0
  const syncing = mailbox?.startDate && !mailbox.caughtUp && mailbox.status === 'active'

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-page-title">Applications</h1>
          <p className="text-meta text-secondary mt-1">
            {apps.length === 0
              ? mailbox?.startDate
                ? 'We’re reading your inbox. Applications appear here as we find them.'
                : viewer.inbox?.received
                  ? 'Job emails you forward show up here as they arrive. You can also add jobs by hand.'
                  : 'Add the jobs you’ve applied to, or forward job emails to your tracker address (see Settings).'
              : `${apps.length} tracked · ${active} in progress · ${offers} ${offers === 1 ? 'offer' : 'offers'}`}
          </p>
        </div>
        {apps.length > 0 && (
          <Button render={<Link to="/applications/new" />} className="cb-btn cb-btn--primary">
            <PlusIcon />
            Add application
          </Button>
        )}
      </header>

      {syncing && (
        <div className="cb-group">
          <div className="cb-row">
            <span className="cb-tile cb-tile--md cb-tile--closed">
              <InboxIcon />
            </span>
            <div className="cb-row__main">
              <p className="text-body">Still reading your inbox</p>
              <p className="cb-row__meta">New finds show up when you reload.</p>
            </div>
            <span className="cb-row__time">{Math.round(mailbox.progress * 100)}%</span>
          </div>
        </div>
      )}

      {apps.length < 5 && viewer.inbox?.address && (
        <Link to="/import" className="cb-group block">
          <div className="cb-row cb-row--hover">
            <span className="cb-tile cb-tile--md cb-tile--applied">
              <MailIcon />
            </span>
            <div className="cb-row__main">
              <p className="cb-row__title">Bring in jobs you applied to before</p>
              <p className="cb-row__meta">Import from Google Takeout, or forward a few emails by hand.</p>
            </div>
          </div>
        </Link>
      )}

      {apps.length > 0 && (
        <div className="-mx-1 overflow-x-auto px-1 pb-1">
          <StatusPicker
            label="Filter by status"
            value={status ?? 'all'}
            options={[
              { value: 'all', label: 'All', count: apps.length },
              ...APPLICATION_STATUSES.map((s) => ({
                value: s,
                label: STATUS_LABELS[s],
                count: counts[s] ?? 0,
                status: s,
              })),
            ]}
            onValueChange={(next) => void navigate({ search: next === 'all' ? {} : { status: next } })}
          />
        </div>
      )}

      {visible.length > 0 && (
        <ul className="cb-group">
          {visible.map((a) => {
            const rounds = a.interviews.filter((i) => i.outcome !== 'cancelled').length
            return (
              <li key={a.id}>
                <Link to="/applications/$id" params={{ id: a.id }} className="cb-row">
                  <StatusTile status={a.status} />
                  <div className="cb-row__main">
                    <p className="cb-row__title">{a.company}</p>
                    <p className="cb-row__meta truncate">
                      {a.role}
                      {a.source === 'email' && ' · from your inbox'}
                      {rounds > 0 && ` · ${rounds} ${rounds === 1 ? 'round' : 'rounds'}`}
                    </p>
                  </div>
                  <div className="cb-row__side">
                    <StatusPill status={a.status} />
                    <span className="cb-row__time text-small font-normal">{daysAgo(a.lastActivityAt)}</span>
                  </div>
                </Link>
              </li>
            )
          })}
        </ul>
      )}

      {apps.length > 0 && visible.length === 0 && (
        <p className="text-meta text-secondary">None in {STATUS_LABELS[status ?? 'applied']} right now.</p>
      )}

      {apps.length === 0 && (
        <div className="cb-group">
          <div className="cb-group__body flex flex-col items-center py-12 text-center">
            <span className="cb-tile cb-tile--applied">
              <SendIcon />
            </span>
            <p className="text-card-title mt-4">Nothing here yet</p>
            <p className="text-meta text-secondary mt-1 max-w-sm">
              One application at a time. You’ll always know where each one stands.
            </p>
            <Button render={<Link to="/applications/new" />} className="cb-btn cb-btn--primary mt-5">
              Add your first application
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
