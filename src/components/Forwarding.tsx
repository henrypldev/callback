import { useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { Button } from '@ui-sdk/react/button'
import { useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'

import { IMPORT_BATCH, gmailFilterQuery, gmailFilterXml } from '~/domain/inbound'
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

/** Re-reads the viewer every few seconds while `active`, so progress shows up without a refresh. */
export function usePollViewer(active: boolean, everyMs = 3000) {
  const router = useRouter()
  useEffect(() => {
    if (!active) {
      return
    }
    const id = setInterval(() => void router.invalidate(), everyMs)
    return () => clearInterval(id)
  }, [active, everyMs, router])
}

/** Has Gmail accepted the address? Confirmed by us, or proven by mail arriving. */
export const addressConfirmed = (inbox: InboxView) => !!inbox.forwardingRequest?.confirmedAt || inbox.received > 0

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

/** One setup task: a number that turns into a check, a title, and a live status line. */
export function SetupStep(props: { n: number; done: boolean; title: string; status: ReactNode; children?: ReactNode }) {
  return (
    <section className="cb-group">
      <div className="cb-group__body space-y-4">
        <div className="flex items-center gap-3">
          <span className={`cb-tile cb-tile--md ${props.done ? 'cb-tile--offer' : 'cb-tile--interview'}`}>
            {props.done ? <CheckIcon /> : <span className="text-[15px] font-semibold">{props.n}</span>}
          </span>
          <h2 className="cb-row__title flex-1 whitespace-normal">{props.title}</h2>
        </div>
        {!props.done && props.children}
      </div>
      <div className="cb-row" aria-live="polite">
        {!props.done && <span className="cb-dot cb-dot--live" aria-hidden />}
        <p className="text-meta text-secondary">{props.status}</p>
      </div>
    </section>
  )
}

/** Step 1: add the address as a Gmail forwarding address. We confirm it for you. */
export function AddressStep({ inbox, address }: { inbox: InboxView; address: string }) {
  const request = inbox.forwardingRequest
  const done = addressConfirmed(inbox)
  usePollViewer(!done)
  return (
    <SetupStep
      n={1}
      done={done}
      title="Add your Callback address to Gmail"
      status={
        done ? (
          <>
            Gmail can forward to <b className="text-ink font-medium">{address}</b>.
          </>
        ) : request ? (
          <ConfirmFallback code={request.code} url={request.url} />
        ) : (
          'Waiting for Gmail. This updates by itself once you’ve added the address.'
        )
      }
    >
      <CopyField value={address} what="forwarding address" />
      <div className="flex flex-wrap items-center gap-3">
        <Button
          render={<a href={GMAIL_FORWARDING_SETTINGS} target="_blank" rel="noreferrer noopener" />}
          className="cb-btn cb-btn--primary"
        >
          Open Gmail forwarding settings
        </Button>
        <span className="text-meta text-secondary">
          Click <b className="text-ink font-medium">Add a forwarding address</b> and paste.
        </span>
      </div>
    </SetupStep>
  )
}

/** Shown only if opening Gmail's link ourselves didn't work: the person confirms by hand. */
function ConfirmFallback({ code, url }: { code: string | null; url: string | null }) {
  return (
    <span className="flex flex-wrap items-center gap-2">
      Gmail wants a confirmation code:
      {code && <b className="text-ink font-mono font-medium">{code}</b>}
      {url && (
        <a
          className="text-accent-text underline underline-offset-2"
          href={url}
          target="_blank"
          rel="noreferrer noopener"
        >
          or confirm here
        </a>
      )}
    </span>
  )
}

/** Step 2: a Gmail filter that forwards job emails, imported from a file. */
export function FilterStep({ inbox, address }: { inbox: InboxView; address: string }) {
  const [manual, setManual] = useState(false)
  const done = inbox.received > 0
  usePollViewer(addressConfirmed(inbox) && !done)
  return (
    <SetupStep
      n={2}
      done={done}
      title="Forward job emails with a filter"
      status={
        done ? (
          <>
            Working: {inbox.received} {inbox.received === 1 ? 'email' : 'emails'} received
            {inbox.lastReceivedAt && `, last ${formatWhen(inbox.lastReceivedAt)}`}.
          </>
        ) : (
          'Waiting for the first forwarded email. Your next job email will show up here.'
        )
      }
    >
      <div className="flex flex-wrap items-center gap-3">
        <Button className="cb-btn cb-btn--primary" onClick={() => downloadFilter(address)}>
          Download Gmail filter
        </Button>
        <Button
          render={<a href={GMAIL_FILTER_SETTINGS} target="_blank" rel="noreferrer noopener" />}
          className="cb-btn cb-btn--secondary"
        >
          Open Gmail filters
        </Button>
      </div>
      <p className="text-meta text-secondary">
        In Gmail, click <b className="text-ink font-medium">Import filters</b>, choose the file, then{' '}
        <b className="text-ink font-medium">Create filters</b>. Only emails about applications get forwarded.
      </p>
      <button
        type="button"
        className="text-meta text-accent-text underline underline-offset-2"
        aria-expanded={manual}
        onClick={() => setManual((v) => !v)}
      >
        {manual ? 'Hide other options' : 'Other options'}
      </button>
      {manual && (
        <div className="text-meta text-secondary space-y-3">
          <p>
            <b className="text-ink font-medium">Make the filter by hand:</b> in Gmail’s filters, click Create a new
            filter, paste this into Has the words, then choose Forward it to {address}.
          </p>
          <CopyField value={gmailFilterQuery()} what="filter words" small />
          <p>
            <b className="text-ink font-medium">Forward everything:</b> in forwarding settings, choose Forward a copy of
            incoming mail. We keep only job emails (sender, subject, a short preview) and drop the rest.
          </p>
        </div>
      )}
    </SetupStep>
  )
}

function downloadFilter(address: string) {
  const url = URL.createObjectURL(new Blob([gmailFilterXml(address)], { type: 'application/xml' }))
  const a = document.createElement('a')
  a.href = url
  a.download = 'callback-gmail-filter.xml'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** "Has it worked yet?" Live count of what has arrived at the address. */
export function DeliveryStatus({ inbox }: { inbox: InboxView }) {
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
