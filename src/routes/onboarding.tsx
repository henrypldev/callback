import { Link, createFileRoute, useNavigate, useRouteContext, useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { Button } from '@ui-sdk/react/button'
import { Schema } from 'effect'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'

import { DateField } from '~/components/ui/fields'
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
    <div className="mx-auto max-w-xl space-y-6">
      <div>
        <p className="text-muted text-sm">Step {step} of 3</p>
        <h1 className="font-serif text-3xl leading-tight tracking-tight">
          {step === 1 && 'Let your inbox do the tracking.'}
          {step === 2 && 'How far back should we look?'}
          {step === 3 && 'Finding your applications…'}
        </h1>
      </div>
      {error && (
        <p role="alert" className="text-peach-ink text-sm">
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
    <div className="card space-y-4 p-5">
      <ul className="text-ink-soft list-disc space-y-1.5 pl-5 text-sm">
        <li>We find the confirmation emails for jobs you’ve applied to and add them for you.</li>
        <li>Rejections move a job to Rejected. Interview invites add a round.</li>
        <li>
          Access is <strong>read-only</strong>: we can’t send, delete or change anything in your inbox.
        </li>
        <li>We keep the sender, subject and a short preview of job emails only. Everything else is skipped.</li>
      </ul>
      {configured ? (
        <Button render={<a href="/auth/google/start?intent=gmail" />} className="btn-primary w-full">
          {reconnect ? 'Reconnect Gmail' : 'Connect Gmail'}
        </Button>
      ) : (
        <p className="text-muted text-sm">{ERRORS.get('not_configured')}</p>
      )}
      {!reconnect && (
        <Button
          className="btn-ghost w-full"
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
    <form onSubmit={(e) => void submit(e)} className="card space-y-4 p-5">
      <p className="text-ink-soft text-sm">
        Connected <strong>{address}</strong>. Pick when your job search started. We’ll read emails from then on, and
        keep up with new ones automatically.
      </p>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Quick start dates">
        {[1, 3, 6].map((n) => (
          <Button
            key={n}
            type="button"
            className="btn-ghost border-line aria-pressed:bg-ink aria-pressed:text-paper border"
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
        <p role="alert" className="text-peach-ink text-sm">
          {error}
        </p>
      )}
      <Button type="submit" className="btn-primary w-full" disabled={pending}>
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
    <div className="card space-y-4 p-5">
      <div
        className="bg-line h-2 overflow-hidden rounded-full"
        role="progressbar"
        aria-label="Inbox scan progress"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className="bg-sage-ink h-full rounded-full transition-all" style={{ width: `${pct}%` }} />
      </div>
      <p className="text-ink-soft text-sm" aria-live="polite">
        {mailbox.caughtUp ? 'All caught up. ' : `Scanned up to ${formatCursor(mailbox.cursor)}. `}
        {mailbox.scanned} emails checked, {mailbox.matched} matched to applications.
      </p>
      {problem && <p className="text-muted text-xs">Retrying: {problem}</p>}
      <Button render={<Link to="/" />} className="btn-primary w-full">
        {mailbox.caughtUp ? 'See your applications' : 'Go to your tracker (we’ll keep going)'}
      </Button>
    </div>
  )
}

const formatCursor = (d: Date | null) =>
  d ? new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'the start'
