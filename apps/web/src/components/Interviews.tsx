import type { Interview } from '@job-tracker/contracts/models'
import {
  INTERVIEW_KINDS,
  INTERVIEW_KIND_LABELS,
  INTERVIEW_OUTCOMES,
  INTERVIEW_OUTCOME_LABELS,
} from '@job-tracker/contracts/types'
import type { InterviewKind, InterviewOutcome } from '@job-tracker/contracts/types'
import { Button } from '@ui-sdk/react/button'
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogTitle, DialogTrigger } from '@ui-sdk/react/dialog'
import { useState } from 'react'
import type { FormEvent } from 'react'

import { errorMessage, formChoice, formText } from '~/lib/form'

import { Choice, DateField, SelectField, TextField } from './ui/fields'
import { CrossIcon } from './ui/icons'

export type NewRound = { kind: InterviewKind; scheduledAt: Date | null; notes: string | null }

type Props = {
  interviews: ReadonlyArray<Interview>
  onAdd: (round: NewRound) => Promise<void>
  onOutcome: (interview: Interview, outcome: InterviewOutcome) => Promise<void>
  onRemove: (interview: Interview) => Promise<void>
}

const KIND_OPTIONS = INTERVIEW_KINDS.map((value) => ({ value, label: INTERVIEW_KIND_LABELS[value] }))
const OUTCOME_OPTIONS = INTERVIEW_OUTCOMES.map((value) => ({ value, label: INTERVIEW_OUTCOME_LABELS[value] }))

export function Interviews({ interviews, onAdd, onOutcome, onRemove }: Props) {
  const [error, setError] = useState<string | null>(null)
  const run = async (fn: () => Promise<void>) => {
    setError(null)
    try {
      await fn()
    } catch (error_) {
      setError(errorMessage(error_))
      throw error_
    }
  }

  return (
    <section>
      <h2 className="cb-section">
        Interviews
        {interviews.length > 0 && <span className="cb-section__count">{interviews.length}</span>}
        <span className="cb-section__end">
          <AddRoundDialog nextRound={interviews.length + 1} onAdd={onAdd} />
        </span>
      </h2>
      {error && (
        <p role="alert" className="cb-alert mb-3">
          {error}
        </p>
      )}

      {interviews.length === 0 && (
        <p className="text-meta text-secondary">No rounds yet. Add one when it gets scheduled.</p>
      )}

      {interviews.length > 0 && (
        <ol className="cb-group">
          {interviews.map((i) => (
            <li key={i.id} className={`cb-row ${i.outcome === 'cancelled' ? 'cb-row--muted' : ''}`}>
              <DateTile when={i.scheduledAt} round={i.round} closed={i.outcome !== 'scheduled'} />
              <div className="cb-row__main">
                <p className="cb-row__title">
                  Round {i.round} · {INTERVIEW_KIND_LABELS[i.kind]}
                </p>
                <p className="cb-row__meta truncate">
                  {i.scheduledAt
                    ? new Date(i.scheduledAt).toLocaleString(undefined, {
                        weekday: 'short',
                        month: 'short',
                        day: 'numeric',
                        hour: 'numeric',
                        minute: '2-digit',
                      })
                    : 'Not scheduled'}
                  {i.notes && ` · ${i.notes}`}
                </p>
              </div>
              <div className="cb-row__actions">
                <Choice
                  aria-label={`Outcome of round ${i.round}`}
                  items={OUTCOME_OPTIONS}
                  value={i.outcome}
                  triggerClassName="cb-input cb-select--compact"
                  onValueChange={(outcome) => run(() => onOutcome(i, outcome))}
                />
                <Button
                  aria-label={`Remove round ${i.round}`}
                  className="cb-btn cb-btn--ghost cb-btn--icon"
                  onClick={() => run(() => onRemove(i)).catch(() => {})}
                >
                  <CrossIcon />
                </Button>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

/** Month + day on the interview gradient; the round number when there’s no date yet. */
function DateTile({ when, round, closed }: { when: Date | null; round: number; closed: boolean }) {
  if (!when) {
    return <span className={`cb-tile w-[52px] ${closed ? 'cb-tile--closed' : 'cb-tile--interview'}`}>{round}</span>
  }
  const d = new Date(when)
  return (
    <span className={`cb-date ${closed ? 'cb-date--closed' : ''}`} aria-hidden="true">
      <span className="cb-date__wd">{d.toLocaleDateString(undefined, { month: 'short' })}</span>
      <span className="cb-date__d">{d.getDate()}</span>
    </span>
  )
}

export function AddRoundDialog({ nextRound, onAdd }: { nextRound: number; onAdd: (round: NewRound) => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const when = formText(f, 'scheduledAt')
    setPending(true)
    setError(null)
    try {
      await onAdd({
        kind: formChoice(f, 'kind', INTERVIEW_KINDS, 'other'),
        // DateInput gives a local "YYYY-MM-DDTHH:mm", which Date parses in the browser's time zone.
        scheduledAt: when ? new Date(when) : null,
        notes: formText(f, 'notes') || null,
      })
      setOpen(false)
    } catch (error_) {
      setError(errorMessage(error_))
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="cb-btn cb-btn--review">Add round</DialogTrigger>
      <DialogBackdrop className="cb-backdrop" />
      <DialogContent className="cb-dialog">
        <DialogTitle className="cb-dialog__title">Round {nextRound}</DialogTitle>
        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 grid gap-4 sm:grid-cols-2">
          <SelectField
            label="Kind"
            name="kind"
            items={KIND_OPTIONS}
            defaultValue={nextRound === 1 ? 'recruiter_screen' : 'technical'}
          />
          <DateField label="When" name="scheduledAt" granularity="minute" />
          <TextField label="Round notes" name="notes" placeholder="Who, prep, links…" className="sm:col-span-2" />
          {error && (
            <p role="alert" className="cb-alert sm:col-span-2">
              {error}
            </p>
          )}
          <div className="mt-2 flex justify-end gap-2 sm:col-span-2">
            <DialogClose className="cb-btn cb-btn--secondary">Cancel</DialogClose>
            <Button type="submit" disabled={pending} focusableWhenDisabled className="cb-btn cb-btn--primary">
              {pending ? 'Saving…' : 'Save round'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
