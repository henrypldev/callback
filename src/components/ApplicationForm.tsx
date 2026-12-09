import { useState, type FormEvent } from 'react'
import { APPLICATION_STATUSES, STATUS_LABELS, type ApplicationStatus } from '~/domain/types'
import { formText } from '~/lib/form'
import type { ApplicationInput } from '~/server/applications'

type Props = {
  initial?: Partial<ApplicationInput>
  submitLabel: string
  onSubmit: (values: ApplicationInput) => Promise<void>
  onCancel?: () => void
}

const isoDay = (d: Date = new Date()) => new Date(d).toISOString().slice(0, 10)

export function ApplicationForm({ initial, submitLabel, onSubmit, onCancel }: Props) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const s = (k: string) => formText(f, k)
    const orNull = (k: string) => s(k) || null
    setPending(true)
    setError(null)
    try {
      await onSubmit({
        company: s('company'),
        role: s('role'),
        status: s('status') as ApplicationStatus,
        location: orNull('location'),
        jobUrl: orNull('jobUrl'),
        companyDomain: orNull('companyDomain')?.toLowerCase() ?? null,
        notes: orNull('notes'),
        // Noon UTC so the calendar day never shifts across time zones.
        appliedAt: new Date(`${s('appliedAt')}T12:00:00Z`),
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong')
    } finally {
      setPending(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="card space-y-4 p-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Company">
          <input name="company" required defaultValue={initial?.company ?? ''} className="field" placeholder="Acme" />
        </Field>
        <Field label="Role">
          <input
            name="role"
            required
            defaultValue={initial?.role ?? ''}
            className="field"
            placeholder="Senior React Native Engineer"
          />
        </Field>
        <Field label="Status">
          <select name="status" defaultValue={initial?.status ?? 'applied'} className="field">
            {APPLICATION_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Applied on">
          <input name="appliedAt" type="date" required defaultValue={isoDay(initial?.appliedAt)} className="field" />
        </Field>
        <Field label="Location">
          <input name="location" defaultValue={initial?.location ?? ''} className="field" placeholder="Remote" />
        </Field>
        <Field label="Company email domain" hint="Helps match their emails later">
          <input
            name="companyDomain"
            defaultValue={initial?.companyDomain ?? ''}
            className="field"
            placeholder="acme.com"
          />
        </Field>
      </div>
      <Field label="Job posting URL">
        <input name="jobUrl" type="url" defaultValue={initial?.jobUrl ?? ''} className="field" placeholder="https://" />
      </Field>
      <Field label="Notes">
        <textarea name="notes" rows={3} defaultValue={initial?.notes ?? ''} className="field" />
      </Field>
      {error && <p className="text-sm text-peach-ink">{error}</p>}
      <div className="flex justify-end gap-2">
        {onCancel && (
          <button type="button" onClick={onCancel} className="btn-ghost">
            Cancel
          </button>
        )}
        <button type="submit" disabled={pending} className="btn-primary">
          {pending ? 'Saving…' : submitLabel}
        </button>
      </div>
    </form>
  )
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  )
}
