import { APPLICATION_STATUSES, INTERVIEW_KIND_LABELS, STATUS_LABELS } from '@job-tracker/contracts/types'
import type { EmailIntent } from '@job-tracker/contracts/types'
import { UNKNOWN_ROLE } from '@job-tracker/domain/emailPlan'
import { createFileRoute, useNavigate, useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@ui-sdk/react/alert-dialog'
import { Button } from '@ui-sdk/react/button'
import { Tabs, TabsList, TabsPanel, TabsTab } from '@ui-sdk/react/tabs'
import { useState } from 'react'

import { ApplicationForm } from '~/components/ApplicationForm'
import { Interviews } from '~/components/Interviews'
import { MergeDialog } from '~/components/MergeDialog'
import { Page, useNow } from '~/components/Shell'
import { CalendarTile, StatusPicker, StatusPill, StatusTile, formatDay } from '~/components/status'
import { CheckIcon, CrossIcon, MailIcon, SendIcon, VideoIcon } from '~/components/ui/icons'
import { errorMessage } from '~/lib/form'
import {
  addInterview,
  deleteApplication,
  deleteInterview,
  getApplication,
  listMergeTargets,
  mergeApplication,
  setApplicationStatus,
  updateApplication,
  updateInterview,
} from '~/server/applications'

export const Route = createFileRoute('/applications/$id')({
  loader: async ({ params }) => {
    const [app, mergeTargets] = await Promise.all([
      getApplication({ data: { id: params.id } }),
      listMergeTargets({ data: { id: params.id } }),
    ])
    return { app, mergeTargets }
  },
  component: ApplicationDetail,
})

type App = Awaited<ReturnType<typeof getApplication>>
type MergeTargets = Awaited<ReturnType<typeof listMergeTargets>>

const STATUS_OPTIONS = APPLICATION_STATUSES.map((value) => ({ value, label: STATUS_LABELS[value], status: value }))

function ApplicationDetail() {
  const { app, mergeTargets } = Route.useLoaderData()
  const router = useRouter()
  const navigate = useNavigate()
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const setStatus = useServerFn(setApplicationStatus)
  const update = useServerFn(updateApplication)
  const add = useServerFn(addInterview)
  const updateRound = useServerFn(updateInterview)
  const removeRound = useServerFn(deleteInterview)
  const merge = useServerFn(mergeApplication)
  const now = useNow()
  const next =
    now === null
      ? undefined
      : app.interviews.find(
          (i) => i.outcome === 'scheduled' && i.scheduledAt && new Date(i.scheduledAt).getTime() >= now * 60_000,
        )

  // After any write, re-run this route's loader so the UI reflects the DB.
  const refresh = () => router.invalidate()
  const mergeInto = async (targetId: string) => {
    await merge({ data: { sourceId: app.id, targetId } })
    await navigate({ to: '/applications/$id', params: { id: targetId } })
  }
  const knownRole = app.role !== UNKNOWN_ROLE

  return (
    <Page
      wide
      crumbs={[{ label: 'Applications', to: '/' }, { label: app.company }]}
      actions={
        !editing && (
          <Button className="cb-btn cb-btn--secondary" onClick={() => setEditing(true)}>
            Edit
          </Button>
        )
      }
    >
      <div className="cb-detail">
        <div className="cb-detail__main space-y-8">
          {error && (
            <p role="alert" className="cb-alert">
              {error}
            </p>
          )}
          <DuplicateHint company={app.company} targets={mergeTargets} onMerge={mergeInto} />

          <header className="flex items-center gap-4">
            <StatusTile status={app.status} size="xl" />
            <div className="min-w-0 flex-1">
              <h1 className="text-detail-title">{knownRole ? app.role : app.company}</h1>
              <p className="text-body text-secondary mt-1">
                {knownRole && `${app.company} · `}
                {app.location && `${app.location} · `}
                applied {formatShort(app.appliedAt)}
              </p>
            </div>
          </header>

          {editing ? (
            <ApplicationForm
              submitLabel="Save changes"
              initial={app}
              onCancel={() => setEditing(false)}
              onSave={async (values) => {
                await update({ data: { ...values, id: app.id } })
                setEditing(false)
                await refresh()
              }}
            />
          ) : (
            <Tabs defaultValue="overview">
              <TabsList aria-label="Sections" className="cb-tabs">
                <TabsTab value="overview" className="cb-tabs__tab">
                  Overview
                </TabsTab>
                <TabsTab value="emails" className="cb-tabs__tab">
                  Emails <span className="cb-tabs__count">{app.emails.length}</span>
                </TabsTab>
                <TabsTab value="history" className="cb-tabs__tab">
                  History <span className="cb-tabs__count">{app.statusEvents.length}</span>
                </TabsTab>
              </TabsList>
              <TabsPanel value="overview" className="cb-tabs__panel space-y-10">
                {next?.scheduledAt && (
                  <section aria-labelledby="next-round" className="cb-next">
                    <CalendarTile when={new Date(next.scheduledAt)} size="lg" />
                    <div className="min-w-0 flex-1">
                      <h2 id="next-round" className="text-card-title">
                        Next: {INTERVIEW_KIND_LABELS[next.kind].toLowerCase()} round
                      </h2>
                      <p className="text-body text-body-2">
                        {new Date(next.scheduledAt).toLocaleString(undefined, {
                          weekday: 'short',
                          month: 'short',
                          day: 'numeric',
                          hour: 'numeric',
                          minute: '2-digit',
                        })}
                        {next.notes && ` · ${next.notes}`}
                      </p>
                    </div>
                  </section>
                )}
                <section>
                  <h2 className="cb-section">Status</h2>
                  <div className="-mx-1 overflow-x-auto px-1 pb-1">
                    <StatusPicker
                      label="Status"
                      options={STATUS_OPTIONS}
                      value={app.status}
                      onValueChange={async (status) => {
                        setError(null)
                        try {
                          await setStatus({ data: { id: app.id, status } })
                        } catch (error_) {
                          setError(errorMessage(error_))
                          throw error_
                        }
                        await refresh()
                      }}
                    />
                  </div>
                </section>
                <Interviews
                  interviews={app.interviews}
                  onAdd={async (round) => {
                    await add({ data: { applicationId: app.id, outcome: 'scheduled', ...round } })
                    await refresh()
                  }}
                  onOutcome={async (i, outcome) => {
                    await updateRound({
                      data: { id: i.id, kind: i.kind, notes: i.notes, scheduledAt: i.scheduledAt, outcome },
                    })
                    await refresh()
                  }}
                  onRemove={async (i) => {
                    await removeRound({ data: { id: i.id } })
                    await refresh()
                  }}
                />
              </TabsPanel>
              <TabsPanel value="emails" className="cb-tabs__panel">
                <Emails app={app} />
              </TabsPanel>
              <TabsPanel value="history" className="cb-tabs__panel">
                <Timeline app={app} />
              </TabsPanel>
            </Tabs>
          )}
        </div>

        {!editing && <Details app={app} mergeTargets={mergeTargets} onMerge={mergeInto} />}
      </div>
    </Page>
  )
}

/** The side column: facts at a glance, notes, and the actions that remove this application. */
function Details({
  app,
  mergeTargets,
  onMerge,
}: {
  app: App
  mergeTargets: MergeTargets
  onMerge: (targetId: string) => Promise<void>
}) {
  const navigate = useNavigate()
  const remove = useServerFn(deleteApplication)
  return (
    <aside aria-label="Details" className="cb-detail__aside">
      <dl className="cb-facts">
        <div>
          <dt>Status</dt>
          <dd>
            <StatusPill status={app.status} />
          </dd>
        </div>
        <div>
          <dt>Applied</dt>
          <dd>
            {formatDay(app.appliedAt)}
            {app.source === 'email' ? ' · found in your inbox' : ' · added by you'}
          </dd>
        </div>
        {app.location && (
          <div>
            <dt>Location</dt>
            <dd>{app.location}</dd>
          </div>
        )}
        {app.jobUrl && (
          <div>
            <dt>Job post</dt>
            <dd>
              <a href={app.jobUrl} target="_blank" rel="noreferrer" className="cb-link">
                {app.jobUrl.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}
              </a>
            </dd>
          </div>
        )}
        {app.companyDomain && (
          <div>
            <dt>Emails from</dt>
            <dd>{app.companyDomain}</dd>
          </div>
        )}
        <div>
          <dt>Notes</dt>
          <dd className={app.notes ? 'whitespace-pre-wrap' : 'text-secondary'}>
            {app.notes ?? 'None yet. Use Edit to add some.'}
          </dd>
        </div>
      </dl>

      <div className="cb-detail__danger">
        <MergeDialog
          company={app.company}
          targets={mergeTargets}
          trigger={{ label: 'Merge into…', className: 'cb-btn cb-btn--ghost' }}
          onMerge={onMerge}
        />
        <AlertDialog pendingAnnouncement="Deleting application">
          <AlertDialogTrigger className="cb-btn cb-btn--ghost">Delete application</AlertDialogTrigger>
          <AlertDialogBackdrop className="cb-backdrop" />
          <AlertDialogContent className="cb-dialog cb-dialog--sm">
            <AlertDialogTitle className="cb-dialog__title">Delete {app.company}?</AlertDialogTitle>
            <AlertDialogDescription className="cb-dialog__body">
              This removes the application, its interview rounds and its history. It can’t be undone.
            </AlertDialogDescription>
            <AlertDialogClose
              value="confirm"
              data-agent-confirm={`Deletes ${app.company} with its interviews and history`}
              action={async () => {
                await remove({ data: { id: app.id } })
                await navigate({ to: '/' })
              }}
              render={(props, state) => (
                <div className="mt-6 space-y-3">
                  {state.error !== undefined && state.error !== null && (
                    <p role="alert" className="cb-alert">
                      {errorMessage(state.error)}
                    </p>
                  )}
                  <div className="flex justify-end gap-2">
                    <AlertDialogClose className="cb-btn cb-btn--secondary">Keep it</AlertDialogClose>
                    <button type="button" {...props} className="cb-btn cb-btn--final">
                      {state.pending ? 'Deleting…' : 'Delete forever'}
                    </button>
                  </div>
                </div>
              )}
            />
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </aside>
  )
}

/** Points out an application that looks like the same job, with a one-step merge. */
function DuplicateHint({
  company,
  targets,
  onMerge,
}: {
  company: string
  targets: MergeTargets
  onMerge: (targetId: string) => Promise<void>
}) {
  const likely = targets.filter((t) => t.likely)
  const [first] = likely
  if (!first) {
    return null
  }
  return (
    <div className="cb-group">
      <div className="cb-row">
        <div className="cb-row__main">
          <p className="text-body font-medium">Looks like a duplicate</p>
          <p className="cb-row__meta">
            {likely.length === 1
              ? `${first.company} · ${first.role} is also in your list, as ${STATUS_LABELS[first.status]}.`
              : `${likely.length} other applications look like ${company}.`}
          </p>
        </div>
        <MergeDialog
          company={company}
          targets={likely}
          trigger={{ label: 'Merge duplicate', className: 'cb-btn cb-btn--review' }}
          onMerge={onMerge}
        />
      </div>
    </div>
  )
}

const INTENT_LOOK: Record<EmailIntent, { tile: string; label: string; Icon: typeof MailIcon }> = {
  application_confirmation: { tile: 'applied', label: 'Confirmation', Icon: SendIcon },
  interview_invite: { tile: 'interview', label: 'Interview invite', Icon: VideoIcon },
  rejection: { tile: 'closed', label: 'Rejection', Icon: CrossIcon },
  offer: { tile: 'offer', label: 'Offer', Icon: CheckIcon },
  other: { tile: 'closed', label: 'Other', Icon: MailIcon },
}

function Emails({ app }: { app: App }) {
  return (
    <section aria-label="Emails">
      {app.emails.length === 0 ? (
        <p className="text-meta text-secondary">
          No emails matched yet. Emails from {app.companyDomain ?? 'this company'} show up here once your mailbox is
          connected.
        </p>
      ) : (
        <ul className="cb-group">
          {app.emails.map((e) => {
            const look = INTENT_LOOK[e.intent ?? 'other']
            return (
              <li key={e.id} className="cb-row">
                <span className={`cb-tile cb-tile--md cb-tile--${look.tile}`}>
                  <look.Icon />
                </span>
                <div className="cb-row__main">
                  <p className="text-body truncate font-medium">{e.subject}</p>
                  <p className="cb-row__meta truncate">
                    {e.fromName ?? e.fromAddress}
                    {e.intent && e.intent !== 'other' && ` · ${look.label}`}
                  </p>
                </div>
                <span className="cb-row__time">{formatShort(e.receivedAt)}</span>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function Timeline({ app }: { app: App }) {
  if (app.statusEvents.length === 0) {
    return <p className="text-meta text-secondary">No status changes yet.</p>
  }
  return (
    <section aria-label="History">
      <ol className="cb-group">
        {app.statusEvents.map((ev, i) => (
          <li key={ev.id} className="cb-row py-3">
            <StatusTile status={ev.toStatus} size="md" />
            <div className="cb-row__main">
              <p className="text-body">
                {/* Newest first, so only the last event is the real "added". Others came in with a merged duplicate. */}
                {ev.fromStatus || i < app.statusEvents.length - 1
                  ? `Moved to ${STATUS_LABELS[ev.toStatus]}`
                  : `Added as ${STATUS_LABELS[ev.toStatus]}`}
              </p>
              <p className="cb-row__meta">
                {ev.source === 'email' ? 'From your inbox' : 'By you'}
                {ev.fromStatus && ` · was ${STATUS_LABELS[ev.fromStatus]}`}
              </p>
            </div>
            <span className="cb-row__time">{formatShort(ev.createdAt)}</span>
          </li>
        ))}
      </ol>
    </section>
  )
}

const formatShort = (d: Date | string) => new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
