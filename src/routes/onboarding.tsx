import { Link, createFileRoute, useNavigate, useRouteContext, useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { Button } from '@ui-sdk/react/button'
import { Schema } from 'effect'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'

import { Brand } from '~/components/Brand'
import { DateField } from '~/components/ui/fields'
import { CrossIcon, SendIcon, VideoIcon } from '~/components/ui/icons'
import { errorMessage, formText } from '~/lib/form'
import { skipGmail, startSync, syncNow } from '~/server/account'
import type { MailboxView } from '~/server/account'

const ERRORS = new Map(
  Object.entries({
    scope: 'Google didn’t grant access to Gmail. Connect again and leave the Gmail box ticked.',
    denied: 'Connecting Gmail was cancelled. You can try again, or skip for now.',
    state: 'That link expired. Please connect again.',
    not_configured: 'Gmail isn’t set up on this server yet (missing Google OAuth settings). See the README.',
    failed: 'Something went wrong connecting Gmail. Please try again.',
  }),
)

export const Route = createFileRoute('/onboarding')({
  validateSearch: Schema.toStandardSchemaV1(Schema.Struct({ error: Schema.optional(Schema.String) })),
  component: Onboarding,
})

function Onboarding() {
  const { viewer } = useRouteContext({ from: '__root__' })
  const { error } = Route.useSearch()
  const mailbox = viewer.mailbox
  const step = !mailbox || mailbox.status === 'needs_reauth' ? 1 : mailbox.startDate ? 3 : 2

  return (
    <div className="mx-auto max-w-xl space-y-8">
      <Brand />
      <div>
        <p className="text-small text-secondary">Step {step} of 3</p>
        <h1 className="text-page-title mt-1">
          {step === 1 && 'Let your inbox do the tracking.'}
          {step === 2 && 'How far back should we look?'}
          {step === 3 && 'Finding your applications…'}
        </h1>
      </div>
      {error && (
        <p role="alert" className="cb-alert">
          {ERRORS.get(error) ?? ERRORS.get('failed')}
        </p>
      )}
      {step === 1 && <ConnectGmail configured={viewer.googleConfigured} reconnect={!!mailbox} />}
      {step === 2 && mailbox && <PickStartDate address={mailbox.address} />}
      {step === 3 && mailbox && <Syncing initial={mailbox} />}
    </div>
  )
}

function ConnectGmail({ configured, reconnect }: { configured: boolean; reconnect: boolean }) {
  const navigate = useNavigate()
  const router = useRouter()
  const skip = useServerFn(skipGmail)
  return (
    <div className="space-y-6">
      <ul className="cb-group">
        <li className="cb-row">
          <span className="cb-tile cb-tile--md cb-tile--applied">
            <SendIcon />
          </span>
          <p className="text-body">We find the confirmation emails for jobs you’ve applied to and add them for you.</p>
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
      <p className="text-meta text-secondary">
        Access is <b className="text-ink font-medium">read-only</b>: we can’t send, delete or change anything in your
        inbox. We keep the sender, subject and a short preview of job emails only. Everything else is skipped.
      </p>
      {configured ? (
        <Button render={<a href="/auth/google/start?intent=gmail" />} className="cb-btn cb-btn--primary w-full">
          {reconnect ? 'Reconnect Gmail' : 'Connect Gmail'}
        </Button>
      ) : (
        <p className="cb-alert">{ERRORS.get('not_configured')}</p>
      )}
      {!reconnect && (
        <Button
          className="cb-btn cb-btn--ghost -mt-3 w-full"
          onClick={async () => {
            await skip()
            await router.invalidate()
            await navigate({ to: '/' })
          }}
        >
          Skip for now, I’ll add jobs by hand
        </Button>
      )}
    </div>
  )
}

const monthsAgo = (n: number) => {
  const d = new Date()
  d.setMonth(d.getMonth() - n)
  return d.toISOString().slice(0, 10)
}

function PickStartDate({ address }: { address: string }) {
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
        Connected <b className="text-ink font-medium">{address}</b>. Pick when your job search started. We’ll read
        emails from then on, and keep up with new ones automatically.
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
        {pending ? 'Starting…' : 'Start scanning'}
      </Button>
    </form>
  )
}

/**
 * Drives the sync while you watch: calls one bounded step after another
 * until the cursor reaches today. If you leave, the cron picks up where this
 * stopped, so there's nothing to wait for.
 */
function Syncing({ initial }: { initial: MailboxView }) {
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
          if (result.kind === 'needs_reauth') {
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
        {mailbox.caughtUp ? 'All caught up. ' : `Scanned up to ${formatCursor(mailbox.cursor)}. `}
        {mailbox.scanned} emails checked, {mailbox.matched} matched to applications.
      </p>
      {problem && <p className="cb-help">Retrying: {problem}</p>}
      <Button render={<Link to="/" />} className="cb-btn cb-btn--primary w-full">
        {mailbox.caughtUp ? 'See your applications' : 'Go to your tracker (we’ll keep going)'}
      </Button>
    </div>
  )
}

const formatCursor = (d: Date | null) =>
  d ? new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'the start'
