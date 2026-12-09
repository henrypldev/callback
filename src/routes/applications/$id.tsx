import { Link, createFileRoute, useNavigate, useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useState } from 'react'
import type { FormEvent } from 'react'

import { ApplicationForm } from '~/components/ApplicationForm'
import { CompanyTile, StatusPill, formatDay } from '~/components/status'
import {
  APPLICATION_STATUSES,
  INTERVIEW_KINDS,
  INTERVIEW_KIND_LABELS,
  INTERVIEW_OUTCOMES,
  INTERVIEW_OUTCOME_LABELS,
  STATUS_LABELS,
} from '~/domain/types'
import { formChoice, formText, parseChoice } from '~/lib/form'
import { useAction } from '~/lib/useAction'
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

function ApplicationDetail() {
  const app = Route.useLoaderData()
  const router = useRouter()
  const navigate = useNavigate()
  const [editing, setEditing] = useState(false)
  const { act, error } = useAction()
  const setStatus = useServerFn(setApplicationStatus)
  const update = useServerFn(updateApplication)
  const remove = useServerFn(deleteApplication)

  // After any write, re-run this route's loader so the UI reflects the DB.
  const refresh = () => router.invalidate()

  return (
    <div className="space-y-6">
      <Link to="/" className="text-muted hover:text-ink text-sm">
        ← All applications
      </Link>
      {error && <p className="text-peach-ink text-sm">{error}</p>}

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
          <button type="button" className="btn-ghost" onClick={() => setEditing(true)}>
            Edit
          </button>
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
          <section className="card p-4">
            <p className="label">Status</p>
            <div className="flex flex-wrap gap-2">
              {APPLICATION_STATUSES.map((s) => (
                <button
                  type="button"
                  key={s}
                  onClick={act(async () => {
                    await setStatus({ data: { id: app.id, status: s } })
                    await refresh()
                  })}
                  className={`rounded-full border px-3 py-1 text-sm transition ${
                    app.status === s
                      ? 'border-ink bg-ink text-paper'
                      : 'border-line text-ink-soft hover:border-ink-soft/40'
                  }`}
                >
                  {STATUS_LABELS[s]}
                </button>
              ))}
            </div>
            {app.notes && <p className="text-ink-soft mt-4 text-sm whitespace-pre-wrap">{app.notes}</p>}
          </section>

          <Interviews app={app} onChange={refresh} />
          <Emails app={app} />
          <Timeline app={app} />

          <div className="pt-4 text-right">
            <button
              type="button"
              className="btn-ghost text-peach-ink"
              onClick={act(async () => {
                if (!confirm(`Delete ${app.company}? This removes its interviews and history.`)) {
                  return
                }
                await remove({ data: { id: app.id } })
                await navigate({ to: '/' })
              })}
            >
              Delete application
            </button>
          </div>
        </>
      )}
    </div>
  )
}

function Interviews({ app, onChange }: { app: App; onChange: () => Promise<void> }) {
  const [adding, setAdding] = useState(false)
  const { act, error } = useAction()
  const add = useServerFn(addInterview)
  const update = useServerFn(updateInterview)
  const remove = useServerFn(deleteInterview)

  async function handleAdd(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    await add({
      data: {
        applicationId: app.id,
        kind: formChoice(f, 'kind', INTERVIEW_KINDS, 'other'),
        outcome: 'scheduled',
        scheduledAt: formText(f, 'scheduledAt') ? new Date(formText(f, 'scheduledAt')) : null,
        notes: formText(f, 'notes') || null,
      },
    })
    setAdding(false)
    await onChange()
  }

  return (
    <section className="space-y-2.5">
      <div className="flex items-center justify-between">
        <h2 className="font-serif text-2xl tracking-tight">Interviews</h2>
        {!adding && (
          <button type="button" className="btn-ghost" onClick={() => setAdding(true)}>
            + Add round
          </button>
        )}
      </div>
      {error && <p className="text-peach-ink text-sm">{error}</p>}

      {app.interviews.length === 0 && !adding && (
        <p className="text-muted text-sm">No rounds yet. Add one when it gets scheduled.</p>
      )}

      <ol className="space-y-2">
        {app.interviews.map((i) => (
          <li
            key={i.id}
            className={`card flex items-center gap-3 p-3.5 ${i.outcome === 'cancelled' ? 'opacity-60' : ''}`}
          >
            <span className="bg-lavender text-lavender-ink grid size-10 shrink-0 place-items-center rounded-xl font-serif text-lg">
              {i.round}
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-medium">{INTERVIEW_KIND_LABELS[i.kind]}</p>
              <p className="text-muted truncate text-sm">
                {i.scheduledAt
                  ? new Date(i.scheduledAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
                  : 'Not scheduled'}
                {i.notes && ` · ${i.notes}`}
              </p>
            </div>
            <select
              aria-label="Outcome"
              value={i.outcome}
              className="field w-auto py-1"
              onChange={act(async (e) => {
                await update({
                  data: {
                    id: i.id,
                    kind: i.kind,
                    notes: i.notes,
                    scheduledAt: i.scheduledAt,
                    outcome: parseChoice(e.target.value, INTERVIEW_OUTCOMES, i.outcome),
                  },
                })
                await onChange()
              })}
            >
              {INTERVIEW_OUTCOMES.map((o) => (
                <option key={o} value={o}>
                  {INTERVIEW_OUTCOME_LABELS[o]}
                </option>
              ))}
            </select>
            <button
              type="button"
              aria-label="Remove round"
              className="btn-ghost px-2"
              onClick={act(async () => {
                await remove({ data: { id: i.id } })
                await onChange()
              })}
            >
              ×
            </button>
          </li>
        ))}
      </ol>

      {adding && (
        <form onSubmit={act(handleAdd)} className="card grid gap-3 p-4 sm:grid-cols-[1fr_1fr]">
          <label>
            <span className="label">Round {app.interviews.length + 1}</span>
            <select
              name="kind"
              className="field"
              defaultValue={app.interviews.length === 0 ? 'recruiter_screen' : 'technical'}
            >
              {INTERVIEW_KINDS.map((k) => (
                <option key={k} value={k}>
                  {INTERVIEW_KIND_LABELS[k]}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="label">When</span>
            <input name="scheduledAt" type="datetime-local" className="field" />
          </label>
          <label className="sm:col-span-2">
            <span className="label">Notes</span>
            <input name="notes" className="field" placeholder="Who, prep, links…" />
          </label>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <button type="button" className="btn-ghost" onClick={() => setAdding(false)}>
              Cancel
            </button>
            <button type="submit" className="btn-primary">
              Add round
            </button>
          </div>
        </form>
      )}
    </section>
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
