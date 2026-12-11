import type { MergeTarget } from '@job-tracker/contracts/api'
import type { ApplicationDetail } from '@job-tracker/contracts/models'
import { APPLICATION_STATUSES, STATUS_LABELS } from '@job-tracker/contracts/types'
import type { ApplicationStatus } from '@job-tracker/contracts/types'
import { roundOf } from '@job-tracker/domain/applications'
import { shortDate, weekdayDate } from '@job-tracker/domain/format'
import { useNavigate, useRouter } from '@tanstack/react-router'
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
import type { FormEvent } from 'react'

import { api } from '~/lib/api'
import { errorMessage, formText } from '~/lib/form'

import { MergeDialog } from './MergeDialog'
import { StatusPill } from './status'
import { Choice, DateField, TextField, TextareaField } from './ui/fields'
import { CrossIcon } from './ui/icons'

type App = ApplicationDetail

const STATUS_ITEMS = APPLICATION_STATUSES.map((value) => ({ value, label: STATUS_LABELS[value] }))

/** Where the application came from: the receipt's sender when the inbox found it, else who added it. */
function via(app: App): string {
  const created = app.activity.findLast((e) => e.change.kind === 'created')
  if (created?.evidence?.from) {
    return `via ${created.evidence.from}`
  }
  if (app.source === 'email') {
    return 'found in your inbox'
  }
  return created?.actor.kind === 'agent' ? `added by ${created.actor.name}` : 'added by you'
}

/** The side column: status, facts, follow-up, people and notes, then merge and delete. */
export function ApplicationAside({
  app,
  mergeTargets,
  onMerge,
  now,
}: {
  app: App
  mergeTargets: ReadonlyArray<typeof MergeTarget.Type>
  onMerge: (targetId: string) => Promise<void>
  now: Date | null
}) {
  const router = useRouter()
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)
  const round = app.status === 'interviewing' ? roundOf(app.interviews) : null

  async function setStatus(status: ApplicationStatus) {
    setError(null)
    try {
      await api((c) => c.applications.setStatus({ params: { id: app.id }, payload: { status } }))
      await router.invalidate()
    } catch (error_) {
      setError(errorMessage(error_))
      throw error_
    }
  }

  return (
    <aside aria-label="Details" className="cb-detail__aside">
      <dl className="cb-facts">
        <div>
          <dt>Status</dt>
          <dd className="flex flex-col items-start gap-2">
            {round ? (
              <span className="cb-pill cb-pill--interviewing">
                {STATUS_LABELS.interviewing} · round {round.round} of {round.of}
              </span>
            ) : (
              <StatusPill status={app.status} />
            )}
            <Choice
              aria-label="Change status"
              items={STATUS_ITEMS}
              value={app.status}
              onValueChange={setStatus}
              triggerClassName="cb-input cb-select--compact"
            />
            {error && (
              <span role="alert" className="cb-error">
                {error}
              </span>
            )}
          </dd>
        </div>
        <div>
          <dt>Applied</dt>
          <dd>
            {now ? `${shortDate(app.appliedAt, now)} · ` : ''}
            {via(app)}
          </dd>
        </div>
        {app.salary && (
          <div>
            <dt>Salary</dt>
            <dd>{app.salary}</dd>
          </div>
        )}
        {app.location && (
          <div>
            <dt>Location</dt>
            <dd>{app.location}</dd>
          </div>
        )}
        <FollowUp app={app} />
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
        <People app={app} />
      </dl>

      <Notes app={app} />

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
                await api((c) => c.applications.delete({ params: { id: app.id } }))
                await navigate({ to: '/applications' })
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

/** The next thing that isn't an interview: an offer deadline, a take-home, a reminder. */
function FollowUp({ app }: { app: App }) {
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save(at: Date | null, label: string | null) {
    setError(null)
    try {
      await api((c) => c.applications.setFollowUp({ params: { id: app.id }, payload: { at, label } }))
      setEditing(false)
      await router.invalidate()
    } catch (error_) {
      setError(errorMessage(error_))
    }
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const day = formText(form, 'followUpAt')
    void save(day ? new Date(`${day}T09:00:00`) : null, formText(form, 'followUpLabel') || null)
  }

  return (
    <div>
      <dt>Follow-up</dt>
      <dd>
        {editing ? (
          <form className="cb-inline-form" onSubmit={submit}>
            <TextField
              label="What"
              name="followUpLabel"
              placeholder="Offer deadline"
              defaultValue={app.followUpLabel ?? ''}
            />
            <DateField
              label="When"
              name="followUpAt"
              required
              defaultValue={app.followUpAt ? app.followUpAt.toISOString().slice(0, 10) : undefined}
            />
            {error && (
              <p role="alert" className="cb-error">
                {error}
              </p>
            )}
            <div className="flex gap-2">
              <Button type="submit" className="cb-btn cb-btn--primary cb-btn--sm">
                Save follow-up
              </Button>
              <Button className="cb-btn cb-btn--ghost cb-btn--sm" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            </div>
          </form>
        ) : app.followUpAt ? (
          <span className="flex flex-wrap items-baseline gap-x-2">
            {app.followUpLabel ?? 'Follow up'} · {weekdayDate(app.followUpAt)}
            <Button className="cb-textbtn" onClick={() => setEditing(true)} aria-label="Change follow-up">
              Change
            </Button>
            <Button className="cb-textbtn" onClick={() => void save(null, null)} aria-label="Clear follow-up">
              Clear
            </Button>
          </span>
        ) : (
          <Button className="cb-textbtn" onClick={() => setEditing(true)}>
            Set a follow-up
          </Button>
        )}
      </dd>
    </div>
  )
}

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.slice(0, 1).toUpperCase())
    .join('')

/** Recruiters and interviewers. Agents add them from emails; you can too. */
function People({ app }: { app: App }) {
  const router = useRouter()
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    setError(null)
    try {
      await api((c) =>
        c.applications.addContact({
          params: { id: app.id },
          payload: {
            name: formText(form, 'contactName'),
            role: formText(form, 'contactRole') || null,
            email: formText(form, 'contactEmail') || null,
          },
        }),
      )
      setAdding(false)
      await router.invalidate()
    } catch (error_) {
      setError(errorMessage(error_))
    }
  }

  async function remove(id: string) {
    setError(null)
    try {
      await api((c) => c.contacts.delete({ params: { id } }))
      await router.invalidate()
    } catch (error_) {
      setError(errorMessage(error_))
    }
  }

  return (
    <div>
      <dt>People</dt>
      <dd>
        <ul className="cb-people">
          {app.contacts.map((c, i) => (
            <li key={c.id} className="cb-person">
              <span className={`cb-person__avatar cb-person__avatar--${i % 3}`} aria-hidden="true">
                {initials(c.name)}
              </span>
              <span className="min-w-0 flex-1">
                {c.email ? (
                  <a href={`mailto:${c.email}`} className="cb-link">
                    {c.name}
                  </a>
                ) : (
                  c.name
                )}
                {c.role && <span className="text-secondary"> · {c.role}</span>}
              </span>
              <Button
                className="cb-btn cb-btn--ghost cb-btn--icon cb-person__remove"
                aria-label={`Remove ${c.name}`}
                data-agent-confirm={`Remove ${c.name} from ${app.company}`}
                onClick={() => void remove(c.id)}
              >
                <CrossIcon />
              </Button>
            </li>
          ))}
        </ul>
        {adding ? (
          <form className="cb-inline-form mt-2" onSubmit={(e) => void add(e)}>
            <TextField label="Name" name="contactName" required placeholder="Sam Okafor" />
            <TextField label="Role" name="contactRole" placeholder="Recruiter" />
            <TextField label="Email" name="contactEmail" type="email" placeholder="sam@company.com" />
            <div className="flex gap-2">
              <Button type="submit" className="cb-btn cb-btn--primary cb-btn--sm">
                Add person
              </Button>
              <Button className="cb-btn cb-btn--ghost cb-btn--sm" onClick={() => setAdding(false)}>
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <Button className="cb-textbtn" onClick={() => setAdding(true)}>
            {app.contacts.length === 0 ? 'Add someone' : 'Add another'}
          </Button>
        )}
        {error && (
          <p role="alert" className="cb-error">
            {error}
          </p>
        )}
      </dd>
    </div>
  )
}

/** Your notes, saved when you leave the box. Lines starting with // stay private. */
function Notes({ app }: { app: App }) {
  const router = useRouter()
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | { error: string }>('idle')

  async function save(notes: string) {
    const next = notes.trim() === '' ? null : notes
    if (next === app.notes) {
      return
    }
    setState('saving')
    try {
      await api((c) =>
        c.applications.update({
          params: { id: app.id },
          payload: {
            company: app.company,
            role: app.role,
            status: app.status,
            location: app.location,
            jobUrl: app.jobUrl,
            companyDomain: app.companyDomain,
            notes: next,
            salary: app.salary,
            appliedAt: app.appliedAt,
          },
        }),
      )
      setState('saved')
      await router.invalidate()
    } catch (error) {
      setState({ error: errorMessage(error) })
    }
  }

  return (
    <div className="cb-notes">
      <TextareaField
        label="Notes"
        key={app.notes ?? ''}
        defaultValue={app.notes ?? ''}
        placeholder={'Ask how big the team is.\n// private: my number is…'}
        rows={4}
        onBlur={(e) => void save(e.currentTarget.value)}
        description={
          <>
            Agents can read notes. Lines starting with // stay private.
            {state === 'saving' && ' Saving…'}
            {state === 'saved' && ' Saved.'}
          </>
        }
      />
      {typeof state === 'object' && (
        <p role="alert" className="cb-error">
          {state.error}
        </p>
      )}
    </div>
  )
}
