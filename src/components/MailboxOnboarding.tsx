import { Link, useNavigate, useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { Button } from '@ui-sdk/react/button'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'

import { DateField } from '~/components/ui/fields'
import { CrossIcon, SendIcon, VideoIcon } from '~/components/ui/icons'
import { errorMessage, formText } from '~/lib/form'
import { finishOnboarding, startSync, syncNow } from '~/server/account'
import type { MailboxView } from '~/server/account'

// Onboarding: the mailbox comes from .env, so all that's left is to pick a
// start date and watch the first scan. Without IMAP settings, explain where
// they go and offer to add jobs by hand.

export const STEP_TITLES = [
  'Let your inbox do the tracking.',
  'How far back should we look?',
  'Finding your applications…',
]

export function onboardingStep(mailbox: MailboxView | null) {
  return !mailbox || mailbox.status === 'login_failed' ? 1 : mailbox.startDate ? 3 : 2
}

export function WhatItDoes() {
  return (
    <ul className="cb-group">
      <li className="cb-row">
        <span className="cb-tile cb-tile--md cb-tile--applied">
          <SendIcon />
        </span>
        <p className="text-body">Confirmation emails for jobs you applied to add an application.</p>
      </li>
      <li className="cb-row">
        <span className="cb-tile cb-tile--md cb-tile--interview">
          <VideoIcon />
        </span>
        <p className="text-body">Interview invites add a round.</p>
      </li>
      <li className="cb-row">
        <span className="cb-tile cb-tile--md cb-tile--closed">
          <CrossIcon />
        </span>
        <p className="text-body">Rejections move a job to Rejected.</p>
      </li>
    </ul>
  )
}

/** Step 1 when the mailbox isn't usable: no IMAP settings, or the server refused them. */
export function ConfigureMailbox({ mailbox }: { mailbox: MailboxView | null }) {
  const navigate = useNavigate()
  const router = useRouter()
  const skip = useServerFn(finishOnboarding)
  return (
    <div className="space-y-6">
      <WhatItDoes />
      {mailbox?.status === 'login_failed' ? (
        <p role="alert" className="cb-alert">
          {mailbox.host} refused the login for {mailbox.user}. Check IMAP_USER and IMAP_PASSWORD in your .env, then run{' '}
          <code>docker compose up -d</code> again.
        </p>
      ) : (
        <div className="cb-group cb-group__body space-y-3">
          <p className="cb-row__title">Connect your mailbox in .env</p>
          <p className="text-meta text-secondary">
            The server reads your mail over IMAP, read-only. For Gmail: turn on 2-Step Verification, create an app
            password at myaccount.google.com/apppasswords, then set these in .env and run{' '}
            <code>docker compose up -d</code>:
          </p>
          <pre className="cb-code">{'IMAP_USER=you@gmail.com\nIMAP_PASSWORD=abcd efgh ijkl mnop'}</pre>
          <p className="cb-help">Outlook, iCloud and Fastmail work too: also set IMAP_HOST. See the README.</p>
        </div>
      )}
      <Button
        className="cb-btn cb-btn--ghost w-full"
        onClick={async () => {
          await skip()
          await router.invalidate()
          await navigate({ to: '/' })
        }}
      >
        Skip for now, I’ll add jobs by hand
      </Button>
    </div>
  )
}

const monthsAgo = (n: number) => {
  const d = new Date()
  d.setMonth(d.getMonth() - n)
  return d.toISOString().slice(0, 10)
}

export function PickStartDate({ address, submitLabel = 'Start scanning' }: { address: string; submitLabel?: string }) {
  const router = useRouter()
  const start = useServerFn(startSync)
  const [day, setDay] = useState(monthsAgo(3))
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const value = formText(new FormData(e.currentTarget), 'startDate')
    setPending(true)
    setError(null)
    try {
      await start({ data: { startDate: new Date(`${value}T00:00:00`) } })
      await router.invalidate()
    } catch (error_) {
      setError(errorMessage(error_))
      setPending(false)
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="cb-group cb-group__body space-y-5">
      <p className="text-body text-body-2">
        Connected to <b className="text-ink font-medium">{address}</b>. Pick when your job search started. The server
        reads email from then on, and keeps up with new mail on its own.
      </p>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Quick start dates">
        {[1, 3, 6].map((n) => (
          <Button
            key={n}
            type="button"
            className="cb-chip"
            aria-pressed={day === monthsAgo(n)}
            onClick={() => setDay(monthsAgo(n))}
          >
            {n === 1 ? 'Last month' : `Last ${n} months`}
          </Button>
        ))}
      </div>
      {/* Keyed so a quick pick re-mounts the uncontrolled date input with the new day. */}
      <DateField key={day} label="Start date" name="startDate" required defaultValue={day} />
      {error && (
        <p role="alert" className="cb-alert">
          {error}
        </p>
      )}
      <Button type="submit" className="cb-btn cb-btn--primary w-full" disabled={pending}>
        {pending ? 'Starting…' : submitLabel}
      </Button>
    </form>
  )
}

/**
 * Drives the sync while you watch: calls one bounded step after another
 * until it's caught up. If you leave, the background sync picks up where
 * this stopped, so there's nothing to wait for.
 */
export function Syncing({ initial }: { initial: MailboxView }) {
  const step = useServerFn(syncNow)
  const router = useRouter()
  const [mailbox, setMailbox] = useState(initial)
  const [problem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    const sleep = (ms: number) =>
      new Promise((resolve) => {
        setTimeout(resolve, ms)
      })
    void (async () => {
      let failures = 0
      while (alive) {
        try {
          const { step: result, mailbox: next } = await step()
          if (!alive) {
            return
          }
          if (next) {
            setMailbox(next)
          }
          if (result.kind === 'login_failed') {
            await router.invalidate() // sends the page back to step 1
            return
          }
          if (result.kind === 'ran' && result.caughtUp) {
            return
          }
          if (result.kind === 'failed') {
            failures++
            setProblem(result.message)
          } else {
            failures = 0
            setProblem(null)
          }
          // "skipped" means the background sync holds the mailbox right now.
          await sleep(result.kind === 'ran' ? 0 : Math.min(30_000, 3000 * 2 ** failures))
        } catch (error_) {
          setProblem(errorMessage(error_))
          failures++
          await sleep(Math.min(30_000, 3000 * 2 ** failures))
        }
      }
    })()
    return () => {
      alive = false
    }
  }, [step, router])

  const pct = Math.round(mailbox.progress * 100)
  return (
    <div className="cb-group cb-group__body space-y-4">
      <div
        className="cb-progress"
        role="progressbar"
        aria-label="Inbox scan progress"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div style={{ width: `${pct}%` }} />
      </div>
      <p className="text-body text-body-2" aria-live="polite">
        {mailbox.caughtUp
          ? 'All caught up. '
          : mailbox.cursor
            ? `Read up to ${formatCursor(mailbox.cursor)}. `
            : 'Looking for emails since your start date… '}
        {mailbox.scanned} emails checked, {mailbox.matched} matched to applications.
      </p>
      {problem && <p className="cb-help">Retrying: {problem}</p>}
      <Button render={<Link to="/" />} className="cb-btn cb-btn--primary w-full">
        {mailbox.caughtUp ? 'See your applications' : 'Go to your tracker (we’ll keep going)'}
      </Button>
    </div>
  )
}

const formatCursor = (d: Date) =>
  new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
