import { Link, createFileRoute, useNavigate, useRouter } from '@tanstack/react-router'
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
import { useState } from 'react'

import { ApplicationForm } from '~/components/ApplicationForm'
import { Interviews } from '~/components/Interviews'
import { CompanyTile, StatusPicker, StatusPill, formatDay } from '~/components/status'
import { APPLICATION_STATUSES, STATUS_LABELS } from '~/domain/types'
import { errorMessage } from '~/lib/form'
import {
  addInterview,
  deleteApplication,
  deleteInterview,
  getApplication,
  setApplicationStatus,
  updateApplication,
  updateInterview,
} from '~/server/applications'

export const Route = createFileRoute('/applications/$id')({
  loader: ({ params }) => getApplication({ data: { id: params.id } }),
  component: ApplicationDetail,
})

type App = Awaited<ReturnType<typeof getApplication>>

const STATUS_OPTIONS = APPLICATION_STATUSES.map((value) => ({ value, label: STATUS_LABELS[value], status: value }))

function ApplicationDetail() {
  const app = Route.useLoaderData()
  const router = useRouter()
  const navigate = useNavigate()
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const setStatus = useServerFn(setApplicationStatus)
  const update = useServerFn(updateApplication)
  const remove = useServerFn(deleteApplication)
  const add = useServerFn(addInterview)
  const updateRound = useServerFn(updateInterview)
  const removeRound = useServerFn(deleteInterview)

  // After any write, re-run this route's loader so the UI reflects the DB.
  const refresh = () => router.invalidate()

  return (
    <div className="space-y-6">
      <Link to="/" className="text-muted hover:text-ink text-sm">
        ← All applications
      </Link>
      {error && (
        <p role="alert" className="text-peach-ink text-sm">
          {error}
        </p>
      )}

      <section className="flex items-start gap-4">
        <CompanyTile company={app.company} status={app.status} size="lg" />
        <div className="min-w-0 flex-1">
          <h1 className="font-serif text-3xl leading-tight tracking-tight">{app.company}</h1>
          <p className="text-ink-soft">{app.role}</p>
          <p className="text-muted mt-1 text-sm">
            Applied {formatDay(app.appliedAt)}
            {app.location && ` · ${app.location}`}
            {app.jobUrl && (
              <>
                {' · '}
                <a href={app.jobUrl} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                  Posting
                </a>
              </>
            )}
          </p>
        </div>
        {!editing && (
          <Button className="btn-ghost" onClick={() => setEditing(true)}>
            Edit
          </Button>
        )}
      </section>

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
        <>
          <section className="card space-y-3 p-4">
            <p className="label">Status</p>
            <div className="-mx-1 overflow-x-auto px-1">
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
            {app.notes && <p className="text-ink-soft text-sm whitespace-pre-wrap">{app.notes}</p>}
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
          <Emails app={app} />
          <Timeline app={app} />

          <div className="pt-4 text-right">
            <AlertDialog pendingAnnouncement="Deleting application">
              <AlertDialogTrigger className="btn-ghost text-peach-ink">Delete application</AlertDialogTrigger>
              <AlertDialogBackdrop className="dialog-backdrop" />
              <AlertDialogContent className="dialog card max-w-sm text-left">
                <AlertDialogTitle className="font-serif text-2xl tracking-tight">
                  Delete {app.company}?
                </AlertDialogTitle>
                <AlertDialogDescription className="text-ink-soft mt-1 text-sm">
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
                    <div className="mt-5 space-y-2">
                      {state.error !== undefined && state.error !== null && (
                        <p role="alert" className="text-peach-ink text-sm">
                          {errorMessage(state.error)}
                        </p>
                      )}
                      <div className="flex justify-end gap-2">
                        <AlertDialogClose className="btn-ghost">Keep it</AlertDialogClose>
                        <button type="button" {...props} className="btn-danger">
                          {state.pending ? 'Deleting…' : 'Delete forever'}
                        </button>
                      </div>
                    </div>
                  )}
                />
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </>
      )}
    </div>
  )
}

function Emails({ app }: { app: App }) {
  return (
    <section className="space-y-2.5">
      <h2 className="font-serif text-2xl tracking-tight">Emails</h2>
      {app.emails.length === 0 ? (
        <div className="card text-muted border-dashed p-4 text-sm">
          Gmail sync isn’t connected yet. Matched emails from {app.companyDomain ?? 'this company'} will show up here.
        </div>
      ) : (
        <ul className="space-y-2">
          {app.emails.map((e) => (
            <li key={e.id} className="card p-3.5">
              <p className="font-medium">{e.subject}</p>
              <p className="text-muted text-sm">
                {e.fromName ?? e.fromAddress} · {formatDay(e.receivedAt)}
                {e.intent && ` · ${e.intent.replace('_', ' ')}`}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function Timeline({ app }: { app: App }) {
  if (app.statusEvents.length === 0) {
    return null
  }
  return (
    <section className="space-y-2.5">
      <h2 className="font-serif text-2xl tracking-tight">History</h2>
      <ol className="space-y-1.5 text-sm">
        {app.statusEvents.map((ev) => (
          <li key={ev.id} className="text-ink-soft flex items-center gap-2">
            <span className="text-muted w-28 shrink-0">{formatDay(ev.createdAt)}</span>
            {ev.fromStatus ? <StatusPill status={ev.fromStatus} /> : <span className="text-muted">Added as</span>}
            {ev.fromStatus && <span className="text-muted">→</span>}
            <StatusPill status={ev.toStatus} />
            {ev.source === 'email' && <span className="text-muted text-xs">from email</span>}
          </li>
        ))}
      </ol>
    </section>
  )
}
