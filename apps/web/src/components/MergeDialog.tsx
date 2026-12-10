import { STATUS_LABELS } from '@job-tracker/contracts/types'
import type { ApplicationStatus } from '@job-tracker/contracts/types'
import { Button } from '@ui-sdk/react/button'
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogTitle, DialogTrigger } from '@ui-sdk/react/dialog'
import { useState } from 'react'
import type { FormEvent } from 'react'

import { errorMessage } from '~/lib/form'

import { SelectField } from './ui/fields'

export interface MergeTarget {
  id: string
  company: string
  role: string
  status: ApplicationStatus
  /** Same company by name or domain: offered first. */
  likely: boolean
}

const describe = (t: MergeTarget) =>
  `${t.company} · ${t.role} (${STATUS_LABELS[t.status]})${t.likely ? ' · likely the same job' : ''}`

/**
 * Folds this application into another one. Lives on the detail page only:
 * a merge deletes this application, which agents over MCP must not do.
 */
export function MergeDialog({
  company,
  targets,
  trigger,
  onMerge,
}: {
  company: string
  targets: ReadonlyArray<MergeTarget>
  trigger: { label: string; className: string }
  onMerge: (targetId: string) => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const first = targets[0]
  if (!first) {
    return null
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const targetId = new FormData(e.currentTarget).get('target')
    if (typeof targetId !== 'string' || !targetId) {
      return
    }
    setPending(true)
    setError(null)
    try {
      await onMerge(targetId)
      setOpen(false)
    } catch (error_) {
      setError(errorMessage(error_))
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className={trigger.className}>{trigger.label}</DialogTrigger>
      <DialogBackdrop className="cb-backdrop" />
      <DialogContent className="cb-dialog">
        <DialogTitle className="cb-dialog__title">Merge {company} into…</DialogTitle>
        <p className="cb-dialog__body">
          Its emails, interview rounds and history move to the application you pick. An outcome on either one (offer,
          rejection, withdrawal) is kept. Emails that mention {company} will go there from now on.
        </p>
        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 grid gap-4">
          <SelectField
            label="Same job as"
            name="target"
            items={targets.map((t) => ({ value: t.id, label: describe(t) }))}
            defaultValue={first.id}
          />
          {error && (
            <p role="alert" className="cb-alert">
              {error}
            </p>
          )}
          <div className="mt-2 flex justify-end gap-2">
            <DialogClose className="cb-btn cb-btn--secondary">Cancel</DialogClose>
            <Button type="submit" disabled={pending} focusableWhenDisabled className="cb-btn cb-btn--primary">
              {pending ? 'Merging…' : 'Merge'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
