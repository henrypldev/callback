import { Button } from '@ui-sdk/react/button'
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogTitle, DialogTrigger } from '@ui-sdk/react/dialog'
import { useState } from 'react'
import type { FormEvent } from 'react'

import type { Interview } from '~/domain/models'
import { INTERVIEW_KINDS, INTERVIEW_KIND_LABELS, INTERVIEW_OUTCOMES, INTERVIEW_OUTCOME_LABELS } from '~/domain/types'
import type { InterviewKind, InterviewOutcome } from '~/domain/types'
import { errorMessage, formChoice, formText } from '~/lib/form'

import { Choice, DateField, SelectField, TextField } from './ui/fields'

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
    <section className="space-y-2.5">
      <div className="flex items-center justify-between">
        <h2 className="font-serif text-2xl tracking-tight">Interviews</h2>
        <AddRoundDialog nextRound={interviews.length + 1} onAdd={onAdd} />
      </div>
      {error && (
        <p role="alert" className="text-peach-ink text-sm">
          {error}
        </p>
      )}

      {interviews.length === 0 && <p className="text-muted text-sm">No rounds yet. Add one when it gets scheduled.</p>}

      <ol className="space-y-2">
        {interviews.map((i) => (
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
            <Choice
              aria-label={`Outcome of round ${i.round}`}
              items={OUTCOME_OPTIONS}
              value={i.outcome}
              triggerClassName="field w-auto py-1"
              onValueChange={(outcome) => run(() => onOutcome(i, outcome))}
            />
            <Button
              aria-label={`Remove round ${i.round}`}
              className="btn-ghost px-2"
              onClick={() => run(() => onRemove(i)).catch(() => {})}
            >
              ×
            </Button>
          </li>
        ))}
      </ol>
    </section>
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
      <DialogTrigger className="btn-ghost">+ Add round</DialogTrigger>
      <DialogBackdrop className="dialog-backdrop" />
      <DialogContent className="dialog card">
        <DialogTitle className="font-serif text-2xl tracking-tight">Round {nextRound}</DialogTitle>
        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 grid gap-3 sm:grid-cols-2">
          <SelectField
            label="Kind"
            name="kind"
            items={KIND_OPTIONS}
            defaultValue={nextRound === 1 ? 'recruiter_screen' : 'technical'}
          />
          <DateField label="When" name="scheduledAt" granularity="minute" />
          <TextField label="Round notes" name="notes" placeholder="Who, prep, links…" className="sm:col-span-2" />
          {error && (
            <p role="alert" className="text-peach-ink text-sm sm:col-span-2">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2 sm:col-span-2">
            <DialogClose className="btn-ghost">Cancel</DialogClose>
            <Button type="submit" disabled={pending} focusableWhenDisabled className="btn-primary">
              {pending ? 'Saving…' : 'Save round'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
