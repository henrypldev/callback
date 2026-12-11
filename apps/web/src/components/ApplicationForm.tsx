import type { ApplicationInput } from '@job-tracker/contracts/api'
import { APPLICATION_STATUSES, STATUS_LABELS } from '@job-tracker/contracts/types'
import { Button } from '@ui-sdk/react/button'
import { useState } from 'react'
import type { FormEvent } from 'react'

import { errorMessage, formChoice, formText } from '~/lib/form'

import { DateField, SelectField, TextField, TextareaField } from './ui/fields'

type Props = {
  initial?: Partial<ApplicationInput>
  submitLabel: string
  onSave: (values: ApplicationInput) => Promise<void>
  onCancel?: () => void
}

const STATUS_OPTIONS = APPLICATION_STATUSES.map((value) => ({ value, label: STATUS_LABELS[value] }))

const isoDay = (d: Date = new Date()) => new Date(d).toISOString().slice(0, 10)

export function ApplicationForm({ initial, submitLabel, onSave, onCancel }: Props) {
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
      await onSave({
        company: s('company'),
        role: s('role'),
        status: formChoice(f, 'status', APPLICATION_STATUSES, 'applied'),
        location: orNull('location'),
        jobUrl: orNull('jobUrl'),
        companyDomain: orNull('companyDomain')?.toLowerCase() ?? null,
        notes: orNull('notes'),
        // Not on this form yet: keep what's there.
        salary: initial?.salary ?? null,
        // Noon UTC so the calendar day never shifts across time zones.
        appliedAt: new Date(`${s('appliedAt')}T12:00:00Z`),
      })
    } catch (error_) {
      setError(errorMessage(error_))
    } finally {
      setPending(false)
    }
  }

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="cb-group cb-group__body space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Company" name="company" required defaultValue={initial?.company ?? ''} placeholder="Acme" />
        <TextField
          label="Role"
          name="role"
          required
          defaultValue={initial?.role ?? ''}
          placeholder="Senior React Native Engineer"
        />
        <SelectField label="Status" name="status" items={STATUS_OPTIONS} defaultValue={initial?.status ?? 'applied'} />
        <DateField label="Applied on" name="appliedAt" required defaultValue={isoDay(initial?.appliedAt)} />
        <TextField label="Location" name="location" defaultValue={initial?.location ?? ''} placeholder="Remote" />
        <TextField
          label="Email domain"
          description="Helps match their emails later"
          name="companyDomain"
          defaultValue={initial?.companyDomain ?? ''}
          placeholder="acme.com"
        />
      </div>
      <TextField
        label="Job posting URL"
        name="jobUrl"
        type="url"
        defaultValue={initial?.jobUrl ?? ''}
        placeholder="https://"
      />
      <TextareaField label="Notes" name="notes" rows={3} defaultValue={initial?.notes ?? ''} />
      {error && (
        <p role="alert" className="cb-alert">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        {onCancel && (
          <Button onClick={onCancel} className="cb-btn cb-btn--secondary">
            Cancel
          </Button>
        )}
        <Button type="submit" disabled={pending} focusableWhenDisabled className="cb-btn cb-btn--primary">
          {pending ? 'Saving…' : submitLabel}
        </Button>
      </div>
    </form>
  )
}
