import { APPLICATION_STATUSES, INTERVIEW_KIND_LABELS, STATUS_LABELS } from '@job-tracker/contracts/types'
import { upcomingRounds } from '@job-tracker/domain/upcoming'
import type { UpcomingRound } from '@job-tracker/domain/upcoming'
import { Link, createFileRoute, useLoaderData, useNavigate, useRouteContext } from '@tanstack/react-router'
import { Button } from '@ui-sdk/react/button'
import { Schema } from 'effect'

import { Page, useNow } from '~/components/Shell'
import { CalendarTile, StatusPicker, StatusPill, StatusTile, daysAgo } from '~/components/status'
import { InboxIcon, MailIcon, PlusIcon, SendIcon } from '~/components/ui/icons'

export const Route = createFileRoute('/')({
  validateSearch: Schema.toStandardSchemaV1(
    Schema.Struct({ status: Schema.optional(Schema.Literals(APPLICATION_STATUSES)) }),
  ),
  component: Home,
})

function greeting(minute: number | null) {
  if (minute === null) {
    return 'Hello'
  }
  const hour = new Date(minute * 60_000).getHours()
  return hour < 5 ? 'Good evening' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
}

function Home() {
  // The root route loads the list for the sidebar; Home shows the same one.
  const apps = useLoaderData({ from: '__root__' }) ?? []
  const { viewer } = useRouteContext({ from: '__root__' })
  const mailbox = viewer.mailbox
  const { status } = Route.useSearch()
  const navigate = useNavigate({ from: '/' })
  const now = useNow()
  const counts = Object.fromEntries(APPLICATION_STATUSES.map((s) => [s, apps.filter((a) => a.status === s).length]))
  const active = apps.filter((a) => a.status === 'applied' || a.status === 'interviewing').length
  const visible = status ? apps.filter((a) => a.status === status) : apps
  const upcoming = now === null ? [] : upcomingRounds(apps, new Date(now * 60_000))

  const offers = counts.offer ?? 0
  const syncing = mailbox?.startDate && !mailbox.caughtUp && mailbox.status === 'active'

  const summary =
    apps.length === 0
      ? mailbox?.startDate
        ? 'We’re reading your inbox. Applications appear here as we find them.'
        : 'Add the jobs you’ve applied to, or connect your mailbox in Settings.'
      : upcoming.length > 0
        ? `${upcoming.length === 1 ? 'One interview' : `${upcoming.length} interviews`} coming up, ${active} ${active === 1 ? 'application' : 'applications'} in progress.`
        : `${active} ${active === 1 ? 'application' : 'applications'} in progress${offers > 0 ? `, ${offers} ${offers === 1 ? 'offer' : 'offers'}` : ''}.`

  return (
    <Page
      crumbs={[{ label: 'Home' }]}
      actions={
        apps.length > 0 && (
          <Button render={<Link to="/applications/new" />} className="cb-btn cb-btn--primary">
            <PlusIcon />
            Add application
          </Button>
        )
      }
    >
      <div className="space-y-12">
        <header className="space-y-2">
          <p className="text-meta text-secondary min-h-[1lh]">
            {now !== null &&
              new Date(now * 60_000).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}
          </p>
          <h1 className="text-greeting">{greeting(now)}</h1>
          <p className="text-lead text-secondary">{summary}</p>
        </header>

        {syncing && (
          <div className="cb-group">
            <div className="cb-row">
              <span className="cb-tile cb-tile--md cb-tile--closed">
                <InboxIcon />
              </span>
              <div className="cb-row__main">
                <p className="text-body font-medium">Still reading your inbox</p>
                <p className="cb-row__meta">New finds show up when you reload.</p>
              </div>
              <span className="cb-row__time">{Math.round(mailbox.progress * 100)}%</span>
            </div>
          </div>
        )}

        {apps.length < 5 && !mailbox?.startDate && (
          <Link to="/import" className="cb-group block">
            <div className="cb-row cb-row--hover">
              <span className="cb-tile cb-tile--md cb-tile--applied">
                <MailIcon />
              </span>
              <div className="cb-row__main">
                <p className="text-body font-medium">Bring in jobs you applied to before</p>
                <p className="cb-row__meta">Import a Google Takeout file, or connect your mailbox in Settings.</p>
              </div>
            </div>
          </Link>
        )}

        {upcoming.length > 0 && !status && <ComingUp rounds={upcoming} />}

        {apps.length > 0 && (
          <section aria-labelledby="apps-heading">
            <h2 id="apps-heading" className="cb-section">
              {status ? STATUS_LABELS[status] : 'Applications'}
              <span className="cb-section__count">{visible.length}</span>
            </h2>
            <div className="-mx-1 mb-3 overflow-x-auto px-1 pb-1">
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
            {visible.length > 0 ? (
              <ul className="cb-list">
                {visible.map((a) => {
                  const rounds = a.interviews.filter((i) => i.outcome !== 'cancelled').length
                  return (
                    <li key={a.id}>
                      <Link to="/applications/$id" params={{ id: a.id }} className="cb-list__row">
                        <StatusTile status={a.status} />
                        <div className="cb-row__main">
                          <p className="cb-list__title">{a.company}</p>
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
            ) : (
              <p className="text-meta text-secondary">None in {STATUS_LABELS[status ?? 'applied']} right now.</p>
            )}
          </section>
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
    </Page>
  )
}

/** Interview rounds with a date ahead, as calendar cards. */
function ComingUp({ rounds }: { rounds: ReadonlyArray<UpcomingRound> }) {
  return (
    <section aria-labelledby="soon-heading">
      <h2 id="soon-heading" className="cb-section">
        Coming up <span className="cb-section__count">{rounds.length}</span>
      </h2>
      <ul className="cb-soon">
        {rounds.slice(0, 6).map(({ applicationId, company, interview: i }) => (
          <li key={i.id}>
            <Link to="/applications/$id" params={{ id: applicationId }} className="cb-soon__card">
              <CalendarTile when={i.scheduledAt} />
              <span className="flex flex-col gap-0.5">
                <span className="font-medium">
                  {company} · {INTERVIEW_KIND_LABELS[i.kind]}
                </span>
                <span className="text-meta text-body-2">
                  {i.scheduledAt.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })} · round{' '}
                  {i.round}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
