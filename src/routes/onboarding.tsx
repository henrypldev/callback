import { Link, createFileRoute, useNavigate, useRouteContext, useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { Button } from '@ui-sdk/react/button'
import { Schema } from 'effect'

import { Brand } from '~/components/Brand'
import { AddressStep, FilterStep } from '~/components/Forwarding'
import {
  ConnectGmail,
  GMAIL_ERRORS,
  GMAIL_STEP_TITLES,
  PickStartDate,
  Syncing,
  gmailStep,
} from '~/components/GmailApiOnboarding'
import { finishOnboarding } from '~/server/account'

// Default onboarding: two things to do in Gmail, on one page that ticks
// itself off as each one starts working.
//   1. Add the address as a forwarding address. Gmail emails it a
//      confirmation link; the Email Worker opens it, so there's no code.
//   2. Import a ready-made filter file that forwards job emails.
// Past emails are optional and live at /import, offered on the home page.
//
// Servers with the optional Gmail API sync on (and people who started that
// way, `?via=gmail`) get the OAuth flow instead.

export const Route = createFileRoute('/onboarding')({
  validateSearch: Schema.toStandardSchemaV1(
    Schema.Struct({
      via: Schema.optional(Schema.Literals(['gmail'])),
      error: Schema.optional(Schema.String),
    }),
  ),
  component: Onboarding,
})

function Onboarding() {
  const { viewer } = useRouteContext({ from: '__root__' })
  const search = Route.useSearch()
  const navigate = useNavigate({ from: '/onboarding' })
  if (viewer.gmailApi && (search.via === 'gmail' || viewer.mailbox)) {
    return <GmailApiFlow />
  }
  const inbox = viewer.inbox

  return (
    <div className="mx-auto max-w-xl space-y-8">
      <Brand />
      <div>
        <h1 className="text-page-title">Forward your job emails.</h1>
        <p className="text-body text-body-2 mt-2">
          Two quick things in Gmail. Then confirmations add applications, invites add interview rounds and rejections
          close them, on their own.
        </p>
      </div>
      {!inbox?.address ? (
        <p className="cb-alert">
          This server isn’t set up to receive email yet (INBOUND_EMAIL_DOMAIN is empty). See “Email forwarding” in the
          README. You can still add jobs by hand.
        </p>
      ) : (
        <div className="space-y-4">
          <AddressStep inbox={inbox} address={inbox.address} />
          <FilterStep inbox={inbox} address={inbox.address} />
        </div>
      )}
      <div className="space-y-3">
        <Finish label={inbox && inbox.received > 0 ? 'Go to my tracker' : 'Done, take me to my tracker'} />
        {viewer.gmailApi && (
          <Button className="cb-btn cb-btn--ghost w-full" onClick={() => void navigate({ search: { via: 'gmail' } })}>
            Connect Gmail with Google sign-in instead
          </Button>
        )}
      </div>
      <p className="text-meta text-secondary">
        Not on Gmail? Outlook, iCloud, Fastmail and Proton can forward too: add a rule that forwards job emails to your
        address. Applied to jobs before today?{' '}
        <Link to="/import" className="text-accent-text underline underline-offset-2">
          Bring them in
        </Link>{' '}
        any time.
      </p>
    </div>
  )
}

function Finish({ label }: { label: string }) {
  const navigate = useNavigate()
  const router = useRouter()
  const finish = useServerFn(finishOnboarding)
  return (
    <Button
      className="cb-btn cb-btn--primary w-full"
      onClick={async () => {
        await finish()
        await router.invalidate()
        await navigate({ to: '/' })
      }}
    >
      {label}
    </Button>
  )
}

function GmailApiFlow() {
  const { viewer } = useRouteContext({ from: '__root__' })
  const { error } = Route.useSearch()
  const mailbox = viewer.mailbox
  const step = gmailStep(mailbox)
  return (
    <div className="mx-auto max-w-xl space-y-8">
      <Brand />
      <div>
        <p className="text-small text-secondary">Step {step} of 3</p>
        <h1 className="text-page-title mt-1">{GMAIL_STEP_TITLES[step - 1]}</h1>
      </div>
      {error && (
        <p role="alert" className="cb-alert">
          {GMAIL_ERRORS.get(error) ?? GMAIL_ERRORS.get('failed')}
        </p>
      )}
      {step === 1 && <ConnectGmail configured={viewer.googleConfigured} reconnect={!!mailbox} />}
      {step === 2 && mailbox && <PickStartDate address={mailbox.address} />}
      {step === 3 && mailbox && <Syncing initial={mailbox} />}
    </div>
  )
}
