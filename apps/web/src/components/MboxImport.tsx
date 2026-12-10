import { IMPORT_BATCH } from '@job-tracker/contracts/types'
import { useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { Button } from '@ui-sdk/react/button'
import { useState } from 'react'
import type { FormEvent } from 'react'

import { errorMessage, formText } from '~/lib/form'
import { scanMbox } from '~/lib/mbox'
import { importMessages } from '~/server/account'

import { DateField } from './ui/fields'
import { MailIcon } from './ui/icons'

// Past emails from a Google Takeout .mbox, for anything the mailbox sync
// can't see (another account, mail you've since deleted from the folder).

const GOOGLE_TAKEOUT = 'https://takeout.google.com/settings/takeout/custom/gmail'

type ImportState =
  | { kind: 'idle' }
  | { kind: 'reading'; pct: number; read: number; kept: number }
  | { kind: 'sending'; done: number; total: number; matched: number }
  | { kind: 'done'; read: number; total: number; recorded: number; matched: number }
  | { kind: 'failed'; message: string }

const monthsAgo = (n: number) => {
  const d = new Date()
  d.setMonth(d.getMonth() - n)
  return d.toISOString().slice(0, 10)
}

/**
 * Past emails from a Google Takeout .mbox. The file is read in the browser
 * (see lib/mbox.ts for why); only job-looking messages are sent, in order.
 */
export function MboxImport() {
  const send = useServerFn(importMessages)
  const router = useRouter()
  const [state, setState] = useState<ImportState>({ kind: 'idle' })
  const busy = state.kind === 'reading' || state.kind === 'sending'

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    // getAll returns File objects for a file input; a text field would be a string.
    const file = form.getAll('mbox').find((v): v is File => typeof v !== 'string')
    if (!file || file.size === 0) {
      setState({ kind: 'failed', message: 'Choose the .mbox file from your Takeout download first.' })
      return
    }
    const since = new Date(`${formText(form, 'since')}T00:00:00`)
    try {
      setState({ kind: 'reading', pct: 0, read: 0, kept: 0 })
      const scan = await scanMbox(file, since, (p) =>
        setState({ kind: 'reading', pct: p.bytes / Math.max(1, p.total), read: p.read, kept: p.kept }),
      )
      const total = scan.messages.length
      let recorded = 0
      let matched = 0
      for (let i = 0; i < total; i += IMPORT_BATCH) {
        setState({ kind: 'sending', done: i, total, matched })
        const counts = await send({ data: { messages: scan.messages.slice(i, i + IMPORT_BATCH) } })
        recorded += counts.recorded
        matched += counts.matched
      }
      setState({ kind: 'done', read: scan.read, total, recorded, matched })
      await router.invalidate()
    } catch (error) {
      setState({ kind: 'failed', message: errorMessage(error) })
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="cb-group">
      <div className="cb-group__body space-y-4">
        <div>
          <p className="cb-row__title">Import from Google Takeout</p>
          <p className="text-meta text-secondary mt-1">
            For mail the sync can’t see, like another account. Your file is read in this browser; only job emails are
            sent to your server.
          </p>
        </div>
        <ol className="cb-steps">
          <li>
            <span>
              In{' '}
              <a href={GOOGLE_TAKEOUT} target="_blank" rel="noreferrer noopener">
                Google Takeout
              </a>
              , keep only <b>Mail</b> selected. To make it smaller, click <b>All Mail data included</b> and pick just
              your Inbox.
            </span>
          </li>
          <li>
            <span>
              Export, download the archive when Google emails you, and unzip it. The file ends in <b>.mbox</b>.
            </span>
          </li>
          <li>
            <span>Choose it below. We’ll look at emails from your start date on.</span>
          </li>
        </ol>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="cb-label">Takeout .mbox file</span>
            <input name="mbox" type="file" accept=".mbox,application/mbox" className="cb-input" disabled={busy} />
          </label>
          <DateField label="Job search started" name="since" required defaultValue={monthsAgo(3)} />
        </div>
        {state.kind === 'reading' && (
          <ImportProgress
            pct={state.pct}
            label={`Reading your file: ${state.read.toLocaleString()} emails checked, ${state.kept} look job-related`}
          />
        )}
        {state.kind === 'sending' && (
          <ImportProgress
            pct={state.done / Math.max(1, state.total)}
            label={`Adding ${state.total} job emails: ${state.done} done, ${state.matched} matched to applications`}
          />
        )}
        {state.kind === 'done' && (
          <p className="text-meta text-body-2" aria-live="polite">
            Done. Checked {state.read.toLocaleString()} emails, found {state.total} job{' '}
            {state.total === 1 ? 'email' : 'emails'}, {state.matched} matched to applications.
          </p>
        )}
        {state.kind === 'failed' && (
          <p role="alert" className="cb-alert">
            {state.message}
          </p>
        )}
        <Button type="submit" className="cb-btn cb-btn--secondary" disabled={busy}>
          <MailIcon />
          {busy ? 'Importing…' : 'Import past emails'}
        </Button>
      </div>
    </form>
  )
}

function ImportProgress({ pct, label }: { pct: number; label: string }) {
  const value = Math.round(pct * 100)
  return (
    <div className="space-y-2" aria-live="polite">
      <div
        className="cb-progress"
        role="progressbar"
        aria-label="Import progress"
        aria-valuenow={value}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div style={{ width: `${value}%` }} />
      </div>
      <p className="cb-help">{label}</p>
    </div>
  )
}
