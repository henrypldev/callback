import type { MailboxView, Viewer } from '@job-tracker/contracts/api'
import { imapHostFor } from '@job-tracker/domain/imapHost'
import { useNavigate, useRouter } from '@tanstack/react-router'
import { Button } from '@ui-sdk/react/button'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'

import { DateField, TextField } from '~/components/ui/fields'
import { CrossIcon, SendIcon, VideoIcon } from '~/components/ui/icons'
import { api } from '~/lib/api'
import { errorMessage, formText } from '~/lib/form'

// Onboarding: enter your email and app password (the server tries them
// before saving), pick a start date and watch the first scan. Or skip it
// and add jobs by hand.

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

type Login = Viewer['imapLogin']

/**
 * Email, app password and IMAP server. The server logs in with them before
 * saving, so a wrong password shows up here, not at the next sync.
 */
export function MailboxLogin({
  login,
  submitLabel = 'Connect',
  onSaved,
}: {
  login: Login
  submitLabel?: string
  onSaved?: () => void
}) {
  const router = useRouter()
  const [user, setUser] = useState(login?.user ?? '')
  // Follows the email's domain until you type a server yourself.
  const [host, setHost] = useState<string | null>(login?.host ?? null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    setPending(true)
    setError(null)
    try {
      await api((c) =>
        c.mailbox.saveLogin({
          payload: { user: formText(form, 'user'), password: formText(form, 'password'), host: formText(form, 'host') },
        }),
      )
      await router.invalidate()
      onSaved?.()
    } catch (error_) {
      setError(errorMessage(error_))
    } finally {
      setPending(false)
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="cb-group cb-group__body space-y-4">
      <p className="text-meta text-secondary">
        The server reads your mail over IMAP, read-only. For Gmail: turn on 2-Step Verification, then create an app
        password at{' '}
        <a className="cb-link" href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer">
          myaccount.google.com/apppasswords
        </a>{' '}
        and paste the 16 letters below.
      </p>
      <TextField
        label="Email"
        name="user"
        type="email"
        autoComplete="username"
        required
        value={user}
        onChange={(e) => setUser(e.currentTarget.value)}
      />
      <TextField
        label="App password"
        name="password"
        type="password"
        autoComplete="current-password"
        placeholder="abcd efgh ijkl mnop"
        required
      />
      <TextField
        label="IMAP server"
        name="host"
        required
        value={host ?? imapHostFor(user)}
        onChange={(e) => setHost(e.currentTarget.value)}
        description="Filled in from your email. Outlook is outlook.office365.com, iCloud imap.mail.me.com (with an app-specific password), Fastmail imap.fastmail.com."
      />
      {error && (
        <p role="alert" className="cb-alert">
          {error}
        </p>
      )}
      <Button type="submit" className="cb-btn cb-btn--primary w-full" disabled={pending}>
        {pending ? 'Checking the login…' : submitLabel}
      </Button>
    </form>
  )
}

/** Step 1 when the mailbox isn't usable: no login yet, or the server refused it. */
export function ConfigureMailbox({ mailbox, login }: { mailbox: MailboxView | null; login: Login }) {
  const navigate = useNavigate()
  const router = useRouter()
  return (
    <div className="space-y-6">
      <WhatItDoes />
      {mailbox?.status === 'login_failed' && (
        <p role="alert" className="cb-alert">
          {mailbox.host} refused the login for {mailbox.user}. Enter the app password again.
        </p>
      )}
      {login && !mailbox ? <SavedLoginWithoutSync login={login} /> : <MailboxLogin login={login} />}
      <Button
        className="cb-btn cb-btn--ghost w-full"
        onClick={async () => {
          await api((c) => c.account.finishOnboarding())
          await router.invalidate()
          await navigate({ to: '/' })
        }}
      >
        Skip for now, I’ll add jobs by hand
      </Button>
    </div>
  )
}

/** The Larimar server saves and checks the login but doesn't read mail yet, so it reports no mailbox. */
export function SavedLoginWithoutSync({ login }: { login: NonNullable<Login> }) {
  const [changing, setChanging] = useState(false)
  return (
    <div className="space-y-3">
      <div className="cb-group cb-group__body space-y-2">
        <p className="cb-row__title">
          Signed in to {login.host} as {login.user}
        </p>
        <p className="text-meta text-secondary">
          This version of the server doesn’t read your mailbox yet, so there’s nothing to scan. Your login is saved for
          when it does.
        </p>
        {!changing && (
          <Button className="cb-btn cb-btn--ghost" onClick={() => setChanging(true)}>
            Use another login
          </Button>
        )}
      </div>
      {changing && <MailboxLogin login={login} submitLabel="Save login" onSaved={() => setChanging(false)} />}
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
  const [day, setDay] = useState(monthsAgo(3))
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const value = formText(new FormData(e.currentTarget), 'startDate')
    setPending(true)
    setError(null)
    try {
      await api((c) => c.mailbox.start({ payload: { startDate: new Date(`${value}T00:00:00`) } }))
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
          const { step: result, mailbox: next } = await api((c) => c.mailbox.sync())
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
  }, [router])

  const pct = Math.round(mailbox.progress * 100)
  return (
    <div className="space-y-3">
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
    </div>
  )
}

const formatCursor = (d: Date) =>
  new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
