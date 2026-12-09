import { useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { Button } from '@ui-sdk/react/button'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'

import { IMPORT_BATCH, gmailFilterQuery } from '~/domain/inbound'
import { errorMessage, formText } from '~/lib/form'
import { scanMbox } from '~/lib/mbox'
import { importMessages } from '~/server/account'
import type { InboxView } from '~/server/account'

import { DateField } from './ui/fields'
import { CheckIcon, MailIcon } from './ui/icons'

// Pieces of the forwarding setup, shared by onboarding and Settings.

export const GMAIL_FORWARDING_SETTINGS = 'https://mail.google.com/mail/u/0/#settings/fwdandpop'
export const GMAIL_FILTER_SETTINGS = 'https://mail.google.com/mail/u/0/#settings/filters'
export const GOOGLE_TAKEOUT = 'https://takeout.google.com/settings/takeout/custom/gmail'

/** Re-reads the viewer every few seconds while `active`, so "we got it" shows up without a refresh. */
export function usePollViewer(active: boolean, everyMs = 4000) {
  const router = useRouter()
  useEffect(() => {
    if (!active) {
      return
    }
    const id = setInterval(() => void router.invalidate(), everyMs)
    return () => clearInterval(id)
  }, [active, everyMs, router])
}

/** A value with a Copy button. `what` names it for the button's accessible label. */
export function CopyField({ value, what, small }: { value: string; what: string; small?: boolean }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="cb-copy">
      <span className={small ? 'cb-copy__value cb-copy__value--small' : 'cb-copy__value'}>{value}</span>
      <Button
        className="cb-btn cb-btn--secondary shrink-0"
        aria-label={`Copy ${what}`}
        onClick={async () => {
          await navigator.clipboard.writeText(value)
          setCopied(true)
          setTimeout(() => setCopied(false), 2000)
        }}
      >
        {copied ? 'Copied' : 'Copy'}
      </Button>
    </div>
  )
}

/** Where Gmail's confirmation code shows up once it arrives. */
export function ForwardingConfirmation({ inbox }: { inbox: InboxView }) {
  const request = inbox.forwardingRequest
  usePollViewer(!request)
  if (!request) {
    return (
      <div className="cb-row" aria-live="polite">
        <span className="cb-dot cb-dot--live" aria-hidden />
        <p className="text-meta text-secondary">
          Waiting for Gmail’s confirmation email. It usually takes a few seconds after you add the address.
        </p>
      </div>
    )
  }
  return (
    <div className="cb-group__body space-y-3" aria-live="polite">
      <p className="text-meta text-secondary">
        Gmail sent a confirmation code{request.requestedBy ? ` for ${request.requestedBy}` : ''}. Paste it into the box
        Gmail is showing, or open the link.
      </p>
      <div className="flex flex-wrap gap-2">
        {request.code && <CopyField value={request.code} what="confirmation code" />}
        {request.url && (
          <Button
            render={<a href={request.url} target="_blank" rel="noreferrer noopener" />}
            className="cb-btn cb-btn--primary"
          >
            Open Gmail’s confirmation link
          </Button>
        )}
      </div>
    </div>
  )
}

/** "Has it worked yet?" Live count of what has arrived at the address. */
export function DeliveryStatus({ inbox, poll }: { inbox: InboxView; poll?: boolean }) {
  usePollViewer(!!poll && inbox.received === 0)
  if (inbox.received === 0) {
    return (
      <div className="cb-row" aria-live="polite">
        <span className="cb-dot cb-dot--live" aria-hidden />
        <p className="text-meta text-secondary">Nothing forwarded yet. New job emails will show up here.</p>
      </div>
    )
  }
  return (
    <div className="cb-row" aria-live="polite">
      <span className="cb-tile cb-tile--md cb-tile--offer">
        <CheckIcon />
      </span>
      <div className="cb-row__main">
        <p className="cb-row__title">
          {inbox.received} {inbox.received === 1 ? 'email' : 'emails'} received · {inbox.matched} matched
        </p>
        <p className="cb-row__meta">
          {inbox.lastReceivedAt && `Last one ${formatWhen(inbox.lastReceivedAt)}`}
          {inbox.lastForwardedBy && ` · from ${inbox.lastForwardedBy}`}
        </p>
      </div>
    </div>
  )
}

/** The two ways to choose what Gmail forwards. */
export function FilterChoices({ address }: { address: string }) {
  return (
    <div className="space-y-4">
      <div className="cb-group">
        <div className="cb-group__body space-y-4">
          <div>
            <p className="cb-row__title">Only job emails (recommended)</p>
            <p className="text-meta text-secondary mt-1">
              A Gmail filter forwards emails that look like they’re about applications. The rest of your inbox never
              leaves Gmail.
            </p>
          </div>
          <ol className="cb-steps">
            <li>
              <span>
                Open{' '}
                <a href={GMAIL_FILTER_SETTINGS} target="_blank" rel="noreferrer noopener">
                  Gmail’s filter settings
                </a>{' '}
                and click <b>Create a new filter</b>.
              </span>
            </li>
            <li>
              <span>
                Paste this into <b>Has the words</b>:
              </span>
            </li>
          </ol>
          <CopyField value={gmailFilterQuery()} what="filter words" small />
          <ol className="cb-steps" start={3} style={{ counterReset: 'cb-step 2' }}>
            <li>
              <span>
                Click <b>Create filter</b>, tick <b>Forward it to</b>, pick <b>{address}</b>, and click{' '}
                <b>Create filter</b> again.
              </span>
            </li>
          </ol>
        </div>
      </div>
      <div className="cb-group">
        <div className="cb-group__body space-y-2">
          <p className="cb-row__title">Everything</p>
          <p className="text-meta text-secondary">
            In{' '}
            <a
              className="text-accent-text underline underline-offset-2"
              href={GMAIL_FORWARDING_SETTINGS}
              target="_blank"
              rel="noreferrer noopener"
            >
              Forwarding settings
            </a>
            , choose <b className="text-ink font-medium">Forward a copy of incoming mail to {address}</b> and keep
            Gmail’s copy. Catches emails a filter might miss. We read each one once and keep only job emails (sender,
            subject and a short preview); the rest is dropped.
          </p>
        </div>
      </div>
    </div>
  )
}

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
            The fastest way to bring in everything you’ve applied to so far. Your file is read in this browser; only job
            emails are sent to us.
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

export function formatWhen(d: Date) {
  return new Date(d).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}
